import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";
import type { Prisma } from "../../generated/booking/client";
import {
  googleBusyPeriods,
  linkedCalendar,
  type CalendarConfig,
} from "../calendar/google";
import type { BookingQuery } from "./neon-query";
import { BookingError } from "./http";
import { bookingId } from "./id";
import {
  findSlots,
  type Slot,
  type Exception,
  type WorkingPeriod,
  getBookingDay,
  getBookingDays,
  hasWorkingTime,
} from "./slots";

export { bookingId } from "./id";

export const availabilityInput = z.object({
  locationId: bookingId,
  serviceId: bookingId,
  barberId: bookingId.optional(),
  date: z.iso.date(),
});

export type AvailabilityInput = z.infer<typeof availabilityInput>;

export function localBookingDate(now: Date, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
}

export function bookingDateRange(now: Date, timeZone: string) {
  const minDate = localBookingDate(now, timeZone);
  return { minDate, maxDate: minDate.add({ months: 1 }) };
}

export async function getWorkingDates(
  db: Pick<Prisma.TransactionClient, "barber">,
  barberIds: number[],
  timeZone: string,
  { minDate, maxDate }: ReturnType<typeof bookingDateRange>,
) {
  const days = getBookingDays(minDate, maxDate, timeZone);
  const schedules = await db.barber.findMany({
    where: { id: { in: barberIds } },
    select: {
      id: true,
      workingHours: {
        select: { isoWeekday: true, startMinute: true, endMinute: true },
      },
      exceptions: {
        where: {
          startsAt: { lt: days[days.length - 1].day.endsAt },
          endsAt: { gt: days[0].day.startsAt },
        },
        select: { startsAt: true, endsAt: true, kind: true },
      },
    },
  });
  return new Map(
    schedules.map(({ id, workingHours, exceptions }) => [
      id,
      days.flatMap(({ date, day }) =>
        hasWorkingTime(
          day,
          workingHours.filter(
            ({ isoWeekday }) => isoWeekday === day.isoWeekday,
          ),
          exceptions,
        )
          ? [date]
          : [],
      ),
    ]),
  );
}

type AvailabilityCatalog = {
  timeZone: string;
  durationMinutes: number;
  priceMinor: number;
  currency: string;
};
type SchedulePeriod = { startsAt: string; endsAt: string };
type AvailabilityBarber = {
  id: number;
  name: string;
  disabled: boolean;
  durationMinutes: number | null;
  workingHours: WorkingPeriod[];
  exceptions: (SchedulePeriod & { kind: Exception["kind"] })[];
  appointments: SchedulePeriod[];
};

function toSlot(period: SchedulePeriod): Slot {
  return {
    startsAt: new Date(period.startsAt),
    endsAt: new Date(period.endsAt),
  };
}

export async function getAvailability(
  db: BookingQuery,
  input: AvailabilityInput,
  now: Date,
  existing?: { id: number; barberId: number; durationMinutes: number },
  requestedStart?: number,
  calendarConfig?: CalendarConfig,
) {
  const [catalog] = await db.$queryRaw<AvailabilityCatalog[]>`
    SELECT l.time_zone AS "timeZone", s.duration_minutes AS "durationMinutes",
           s.price_minor AS "priceMinor", s.currency
    FROM locations l
    CROSS JOIN services s
    WHERE l.id = ${input.locationId} AND l.active
      AND s.id = ${input.serviceId} AND (s.active OR ${Boolean(existing)})
  `;

  if (!catalog) {
    throw new BookingError("NOT_FOUND", "Локація або послуга недоступна.", 404);
  }

  const { timeZone, ...pricing } = catalog;
  const location = { id: input.locationId, timeZone };
  const service = { id: input.serviceId, ...pricing };
  const date = Temporal.PlainDate.from(input.date);
  const { minDate, maxDate } = bookingDateRange(now, location.timeZone);
  if (
    Temporal.PlainDate.compare(date, minDate) < 0 ||
    Temporal.PlainDate.compare(date, maxDate) > 0
  ) {
    throw new BookingError(
      "DATE_OUT_OF_RANGE",
      "Обери дату від сьогодні до одного місяця вперед.",
      400,
    );
  }

  const day = getBookingDay(date, location.timeZone);
  const barbers = await db.$queryRaw<AvailabilityBarber[]>`
    SELECT b.id, b.name, (excluded.barber_id IS NOT NULL) AS disabled,
           duration.duration_minutes AS "durationMinutes",
           to_jsonb(ARRAY(
             SELECT jsonb_build_object('startMinute', w.start_minute, 'endMinute', w.end_minute)
             FROM working_hours w
             WHERE w.barber_id = b.id AND w.iso_weekday = ${day.isoWeekday}
           )) AS "workingHours",
           to_jsonb(ARRAY(
             SELECT jsonb_build_object('startsAt', e.starts_at, 'endsAt', e.ends_at, 'kind', e.kind)
             FROM schedule_exceptions e
             WHERE e.barber_id = b.id AND e.starts_at < ${day.endsAt} AND e.ends_at > ${day.startsAt}
           )) AS exceptions,
           to_jsonb(ARRAY(
             SELECT jsonb_build_object('startsAt', a.starts_at, 'endsAt', a.ends_at)
             FROM appointments a
             WHERE a.barber_id = b.id AND a.status = 'CONFIRMED'
               AND a.starts_at < ${day.endsAt} AND a.ends_at > ${day.startsAt}
               AND a.id IS DISTINCT FROM ${existing?.id ?? null}::integer
           )) AS appointments
    FROM barbers b
    LEFT JOIN barber_service_exclusions excluded
      ON excluded.barber_id = b.id AND excluded.service_id = ${input.serviceId}
    LEFT JOIN barber_service_durations duration
      ON duration.barber_id = b.id AND duration.service_id = ${input.serviceId}
    WHERE b.location_id = ${location.id} AND b.active
      AND (${input.barberId ?? null}::integer IS NULL OR b.id = ${input.barberId ?? null}::integer)
    ORDER BY b.id
  `;

  if (input.barberId && barbers.length === 0) {
    throw new BookingError(
      "NOT_FOUND",
      "Майстер недоступний у цій локації.",
      404,
    );
  }

  const eligible = barbers.filter(
    ({ id, disabled }) => id === existing?.barberId || !disabled,
  );
  if (input.barberId && eligible.length === 0) {
    throw new BookingError(
      "SERVICE_UNAVAILABLE",
      "Ця послуга недоступна в обраного майстра.",
      404,
    );
  }

  const durationFor = (barber: AvailabilityBarber) =>
    existing?.durationMinutes ??
    barber.durationMinutes ??
    service.durationMinutes;
  const byBarber = await Promise.all(
    eligible.map(async (barber) => {
      const durationMinutes = durationFor(barber);
      let busy: Slot[] = [];
      try {
        const calendarId = linkedCalendar(barber.id, calendarConfig);
        if (calendarId)
          busy = await googleBusyPeriods(calendarId, day, calendarConfig);
      } catch {
        throw new BookingError(
          "CALENDAR_UNAVAILABLE",
          "Не вдалося перевірити календар майстра. Спробуй ще раз або обери іншого майстра.",
          503,
        );
      }
      return findSlots({
        day,
        durationMinutes,
        workingPeriods: barber.workingHours,
        exceptions: barber.exceptions.map((period) => ({
          ...toSlot(period),
          kind: period.kind,
        })),
        reservations: [...barber.appointments.map(toSlot), ...busy],
        now,
        requestedStart,
      }).map((slot) => ({
        ...slot,
        durationMinutes,
        barber: { id: barber.id, name: barber.name },
      }));
    }),
  );
  const slots = byBarber
    .flat()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  return {
    location,
    service: {
      ...service,
      durationMinutes:
        input.barberId && eligible[0]
          ? durationFor(eligible[0])
          : service.durationMinutes,
    },
    slots,
  };
}
