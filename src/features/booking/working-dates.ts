import { Temporal } from "@js-temporal/polyfill";
import {
  getBookingDays,
  hasWorkingTime,
  type Exception,
  type WorkingPeriod,
} from "./slots";

export function localBookingDate(now: Date, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(now.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
}

export function bookingDateRange(now: Date, timeZone: string) {
  const minDate = localBookingDate(now, timeZone);
  return { minDate, maxDate: minDate.add({ months: 1 }) };
}

type WorkingSchedule = {
  id: number;
  workingHours: (WorkingPeriod & { isoWeekday: number })[];
  exceptions: Exception[];
};

export async function readWorkingDates(
  timeZone: string,
  { minDate, maxDate }: ReturnType<typeof bookingDateRange>,
  readSchedules: (startsAt: Date, endsAt: Date) => Promise<WorkingSchedule[]>,
) {
  const days = getBookingDays(minDate, maxDate, timeZone);
  const schedules = await readSchedules(
    days[0].day.startsAt,
    days[days.length - 1].day.endsAt,
  );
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
