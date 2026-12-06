import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "../../generated/booking/client";
import {
  googleBusyPeriods,
  googleCalendarEnabled,
  linkedCalendar,
  managedEventPrefix,
  writeGoogleEvent,
  type CalendarPeriod,
} from "./google";

export async function barberBusyPeriods(barberId: number, day: CalendarPeriod) {
  const calendarId = linkedCalendar(barberId);
  return calendarId ? googleBusyPeriods(calendarId, day) : [];
}

type SyncedAppointment = {
  id: number;
  googleCalendarId: string | null;
  googleEventId: string | null;
};

export async function queueCalendarChange(
  tx: Prisma.TransactionClient,
  appointment: SyncedAppointment,
  booking: (CalendarPeriod & { barberId: number }) | null,
) {
  if (!googleCalendarEnabled()) return;
  const calendarId = booking ? linkedCalendar(booking.barberId) : undefined;
  const oldCalendar = appointment.googleCalendarId;
  const oldEvent = appointment.googleEventId;
  if (!oldEvent && !calendarId) return;
  const reuse = calendarId && oldCalendar === calendarId ? oldEvent : null;
  const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`
    SELECT CURRENT_TIMESTAMP(3) AS now
  `;

  async function queue(
    target: string,
    eventId: string,
    period: CalendarPeriod | null,
  ) {
    const change = {
      startsAt: period?.startsAt ?? null,
      endsAt: period?.endsAt ?? null,
      nextAttemptAt: now,
    };
    await tx.calendarChange.upsert({
      where: { eventId },
      update: change,
      create: {
        eventId,
        calendarId: target,
        appointmentId: appointment.id,
        ...change,
      },
    });
  }

  if (oldCalendar && oldEvent && !reuse)
    await queue(oldCalendar, oldEvent, null);
  const eventId = calendarId
    ? (reuse ?? managedEventPrefix() + randomUUID().replaceAll("-", ""))
    : null;
  if (calendarId && eventId && booking)
    await queue(calendarId, eventId, booking);
  if (oldCalendar !== (calendarId ?? null) || oldEvent !== eventId)
    await tx.appointment.update({
      where: { id: appointment.id },
      data: { googleCalendarId: calendarId ?? null, googleEventId: eventId },
    });
}

export async function deliverCalendarChanges(
  db: PrismaClient,
  appointmentId?: number,
) {
  let delivered = 0;
  let deferred = 0;
  const limit = appointmentId === undefined ? 5 : 2;
  if (!googleCalendarEnabled()) return { delivered, deferred };
  for (let index = 0; index < limit; index += 1) {
    const result = await db.$transaction(
      async (tx) => {
        const [job] = await tx.$queryRaw<
          {
            eventId: string;
            calendarId: string;
            appointmentId: number;
            startsAt: Date | null;
            endsAt: Date | null;
          }[]
        >`
        SELECT event_id AS "eventId", calendar_id AS "calendarId", appointment_id AS "appointmentId",
               starts_at AS "startsAt", ends_at AS "endsAt"
        FROM calendar_changes
        WHERE next_attempt_at <= CURRENT_TIMESTAMP(3)
        ${appointmentId === undefined ? Prisma.empty : Prisma.sql`AND appointment_id = ${appointmentId}`}
        ORDER BY next_attempt_at
        LIMIT 1 FOR UPDATE SKIP LOCKED
      `;
        if (!job) return;
        try {
          const { startsAt, endsAt } = job;
          await writeGoogleEvent(
            job.calendarId,
            job.eventId,
            startsAt && endsAt
              ? {
                  startsAt,
                  endsAt,
                  ...(await tx.appointment.findUniqueOrThrow({
                    where: { id: job.appointmentId },
                    select: {
                      client: { select: { name: true } },
                      service: { select: { name: true } },
                    },
                  })),
                }
              : null,
          );
        } catch {
          await tx.calendarChange.update({
            where: { eventId: job.eventId },
            data: { nextAttemptAt: new Date(Date.now() + 60_000) },
          });
          return "deferred";
        }
        await tx.calendarChange.delete({ where: { eventId: job.eventId } });
        return "delivered";
      },
      { timeout: 17_000 },
    );
    if (!result) break;
    if (result === "delivered") delivered++;
    else deferred++;
  }
  return { delivered, deferred };
}
