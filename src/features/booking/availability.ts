import { Temporal } from "@js-temporal/polyfill";
import { z } from "zod";
import type { Prisma } from "../../generated/booking/client";
import { barberBusyPeriods } from "../calendar/sync";
import { BookingError } from "./http";
import { findSlots, getBookingDay, hasWorkingTime } from "./slots";

export const bookingId = z.preprocess(
  (value) =>
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value,
  z.int32().positive(),
);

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
  const days = Array.from(
    { length: minDate.until(maxDate).days + 1 },
    (_, i) => {
      const date = minDate.add({ days: i });
      return { date: date.toString(), day: getBookingDay(date, timeZone) };
    },
  );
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

export async function getAvailability(
  db: Prisma.TransactionClient,
  input: AvailabilityInput,
  now: Date,
  existing?: { id: number; barberId: number; durationMinutes: number },
) {
  const location = await db.location.findUnique({
    where: { id: input.locationId, active: true },
    select: { id: true, timeZone: true },
  });
  const service = await db.service.findUnique({
    where: { id: input.serviceId, ...(!existing && { active: true }) },
    select: {
      id: true,
      durationMinutes: true,
      priceMinor: true,
      currency: true,
    },
  });

  if (!location || !service) {
    throw new BookingError("NOT_FOUND", "Локація або послуга недоступна.", 404);
  }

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
  const overlapsDay = {
    startsAt: { lt: day.endsAt },
    endsAt: { gt: day.startsAt },
  };
  const barbers = await db.barber.findMany({
    where: {
      locationId: location.id,
      active: true,
      ...(input.barberId && { id: input.barberId }),
    },
    select: {
      id: true,
      name: true,
      disabledServices: {
        where: { serviceId: service.id },
        select: { serviceId: true },
      },
      serviceDurations: {
        where: { serviceId: service.id },
        select: { durationMinutes: true },
      },
      workingHours: {
        where: { isoWeekday: day.isoWeekday },
        select: { startMinute: true, endMinute: true },
      },
      exceptions: {
        where: overlapsDay,
        select: { startsAt: true, endsAt: true, kind: true },
      },
      appointments: {
        where: {
          ...overlapsDay,
          status: "CONFIRMED",
          ...(existing && { id: { not: existing.id } }),
        },
        select: { startsAt: true, endsAt: true },
      },
    },
    orderBy: { id: "asc" },
  });

  if (input.barberId && barbers.length === 0) {
    throw new BookingError(
      "NOT_FOUND",
      "Майстер недоступний у цій локації.",
      404,
    );
  }

  const eligible = barbers.filter(
    ({ id, disabledServices }) =>
      id === existing?.barberId || !disabledServices.length,
  );
  if (input.barberId && eligible.length === 0) {
    throw new BookingError(
      "SERVICE_UNAVAILABLE",
      "Ця послуга недоступна в обраного майстра.",
      404,
    );
  }

  const durationFor = (barber: (typeof barbers)[number]) =>
    existing?.durationMinutes ??
    barber.serviceDurations[0]?.durationMinutes ??
    service.durationMinutes;
  const byBarber = await Promise.all(
    eligible.map(async (barber) => {
      const durationMinutes = durationFor(barber);
      const busy = await barberBusyPeriods(barber.id, day).catch(() => {
        throw new BookingError(
          "CALENDAR_UNAVAILABLE",
          "Не вдалося перевірити календар майстра. Спробуй ще раз або обери іншого майстра.",
          503,
        );
      });
      return findSlots({
        day,
        durationMinutes,
        workingPeriods: barber.workingHours,
        exceptions: barber.exceptions,
        reservations: [...barber.appointments, ...busy],
        now,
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
