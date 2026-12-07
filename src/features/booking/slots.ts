import { Temporal } from "@js-temporal/polyfill";

const minute = 60_000;
const slotStep = 15 * minute;

type Interval = { start: number; end: number };
type LocalSegment = Interval & { offset: number };

export type BookingDay = {
  isoWeekday: number;
  startsAt: Date;
  endsAt: Date;
  localMidnight: number;
  segments: LocalSegment[];
};

export type Slot = { startsAt: Date; endsAt: Date };
export type WorkingPeriod = { startMinute: number; endMinute: number };
export type Exception = Slot & { kind: "OPEN" | "BLOCK" };

export function getBookingDay(
  date: Temporal.PlainDate,
  timeZone: string,
): BookingDay {
  return buildBookingDay(
    date,
    date.toZonedDateTime(timeZone),
    date.add({ days: 1 }).toZonedDateTime(timeZone),
    date.toZonedDateTime("UTC").epochMilliseconds,
    nextTimeZoneTransition,
  );
}

function nextTimeZoneTransition(from: Temporal.ZonedDateTime) {
  return from.getTimeZoneTransition("next");
}

export function getBookingDays(
  first: Temporal.PlainDate,
  last: Temporal.PlainDate,
  timeZone: string,
) {
  // Consecutive days usually share the same next offset transition.
  let next: Temporal.ZonedDateTime | null | undefined;
  function transitionAfter(from: Temporal.ZonedDateTime) {
    if (
      next === undefined ||
      (next && next.epochMilliseconds <= from.epochMilliseconds)
    ) {
      next = nextTimeZoneTransition(from);
    }
    return next;
  }

  const firstMidnight = first.toZonedDateTime("UTC").epochMilliseconds;
  let date = first;
  let start = date.toZonedDateTime(timeZone);
  return Array.from({ length: first.until(last).days + 1 }, (_, index) => {
    const nextDate = date.add({ days: 1 });
    const end = nextDate.toZonedDateTime(timeZone);
    const result = {
      date: date.toString(),
      day: buildBookingDay(
        date,
        start,
        end,
        firstMidnight + index * 24 * 60 * minute,
        transitionAfter,
      ),
    };
    date = nextDate;
    start = end;
    return result;
  });
}

function buildBookingDay(
  date: Temporal.PlainDate,
  start: Temporal.ZonedDateTime,
  end: Temporal.ZonedDateTime,
  localMidnight: number,
  transitionAfter: typeof nextTimeZoneTransition,
): BookingDay {
  const segments: LocalSegment[] = [];

  let cursor = start;
  while (cursor.epochMilliseconds < end.epochMilliseconds) {
    const transition = transitionAfter(cursor);
    const next =
      transition && transition.epochMilliseconds < end.epochMilliseconds
        ? transition
        : end;
    segments.push({
      start: cursor.epochMilliseconds,
      end: next.epochMilliseconds,
      offset: cursor.offsetNanoseconds / 1_000_000,
    });
    cursor = next;
  }

  return {
    isoWeekday: date.dayOfWeek,
    startsAt: new Date(start.epochMilliseconds),
    endsAt: new Date(end.epochMilliseconds),
    localMidnight,
    segments,
  };
}

function timestamps(slot: Slot): Interval {
  return { start: slot.startsAt.getTime(), end: slot.endsAt.getTime() };
}

function intersection(first: Interval, second: Interval): Interval | undefined {
  const start = Math.max(first.start, second.start);
  const end = Math.min(first.end, second.end);
  return start < end ? { start, end } : undefined;
}

function mergeAvailability(intervals: Interval[]): Interval[] {
  const merged: Interval[] = [];
  for (const interval of intervals.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

function scheduleIntervals(
  day: BookingDay,
  workingPeriods: WorkingPeriod[],
  exceptions: Exception[],
) {
  const range = timestamps(day);
  const opens: Interval[] = [];
  const blocked: Interval[] = [];

  // Intersect each wall-clock period with the actual offset on either side of
  // a transition. Missing local times never appear and repeated times stay distinct.
  for (const segment of day.segments) {
    for (const period of workingPeriods) {
      const base = day.localMidnight - segment.offset;
      const available = intersection(segment, {
        start: base + period.startMinute * minute,
        end: base + period.endMinute * minute,
      });
      if (available) opens.push(available);
    }
  }

  for (const exception of exceptions) {
    const interval = intersection(range, timestamps(exception));
    if (!interval) continue;
    if (exception.kind === "OPEN") opens.push(interval);
    else blocked.push(interval);
  }

  return { availability: mergeAvailability(opens), blocked };
}

export function hasWorkingTime(
  day: BookingDay,
  workingPeriods: WorkingPeriod[],
  exceptions: Exception[],
) {
  const { availability, blocked } = scheduleIntervals(
    day,
    workingPeriods,
    exceptions,
  );
  const closures = mergeAvailability(blocked);
  return availability.some(
    ({ start, end }) =>
      !closures.some((closure) => closure.start <= start && end <= closure.end),
  );
}

function fitsSchedule(
  start: number,
  end: number,
  availability: Interval[],
  blocked: Interval[],
) {
  return (
    availability.some(
      (interval) => interval.start <= start && end <= interval.end,
    ) &&
    !blocked.some((interval) => interval.start < end && start < interval.end)
  );
}

export function coversAppointment(
  day: BookingDay,
  workingPeriods: WorkingPeriod[],
  exceptions: Exception[],
  appointment: Slot,
) {
  const { availability, blocked } = scheduleIntervals(
    day,
    workingPeriods,
    exceptions,
  );
  const { start, end } = timestamps(appointment);
  return fitsSchedule(start, end, availability, blocked);
}

export function findSlots({
  day,
  durationMinutes,
  workingPeriods,
  exceptions,
  reservations,
  now,
  requestedStart,
}: {
  day: BookingDay;
  durationMinutes: number;
  workingPeriods: WorkingPeriod[];
  exceptions: Exception[];
  reservations: Slot[];
  now: Date;
  requestedStart?: number;
}): Slot[] {
  const { availability, blocked } = scheduleIntervals(
    day,
    workingPeriods,
    exceptions,
  );
  const blockers = mergeAvailability([
    ...blocked,
    ...reservations.map(timestamps),
  ]);
  const duration = durationMinutes * minute;
  const earliest = Math.max(now.getTime() + 1, requestedStart ?? -Infinity);
  const slots: Slot[] = [];
  let blockIndex = 0;
  for (const segment of day.segments) {
    const base = day.localMidnight - segment.offset;
    for (const open of availability) {
      const lower = Math.max(segment.start, open.start, earliest);
      const upper = Math.min(
        segment.end - 1,
        open.end - duration,
        requestedStart ?? Infinity,
      );
      const first = base + Math.ceil((lower - base) / slotStep) * slotStep;
      for (let start = first; start <= upper; start += slotStep) {
        while (
          blockIndex < blockers.length &&
          blockers[blockIndex].end <= start
        ) {
          blockIndex++;
        }
        const end = start + duration;
        if (
          blockIndex === blockers.length ||
          end <= blockers[blockIndex].start
        ) {
          slots.push({ startsAt: new Date(start), endsAt: new Date(end) });
        }
      }
    }
  }
  return slots;
}
