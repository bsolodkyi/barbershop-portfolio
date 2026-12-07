import { Temporal } from "@js-temporal/polyfill";
import { describe, expect, it } from "vitest";
import { findSlots, getBookingDay, getBookingDays, type Slot } from "./slots";

const timeZone = "Europe/Kyiv";
const inputDay = (date: string) =>
  getBookingDay(Temporal.PlainDate.from(date), timeZone);
const times = (slots: Slot[]) =>
  slots.map(({ startsAt }) => startsAt.toISOString().slice(11, 16));

describe("booking availability", () => {
  it.each([
    ["2026-03-15", "2026-04-15", "Europe/Kyiv"],
    ["2026-10-15", "2026-11-15", "Europe/Kyiv"],
    ["2026-12-07", "2027-01-07", "UTC"],
    ["2011-12-15", "2012-01-15", "Pacific/Apia"],
  ])(
    "builds consecutive days from %s through %s in %s",
    (first, last, zone) => {
      const start = Temporal.PlainDate.from(first);
      const end = Temporal.PlainDate.from(last);
      const days = getBookingDays(start, end, zone);

      expect(days.map(({ date }) => date)).toEqual(
        Array.from({ length: start.until(end).days + 1 }, (_, i) =>
          start.add({ days: i }).toString(),
        ),
      );
      for (const { date, day } of days) {
        expect(day).toEqual(getBookingDay(Temporal.PlainDate.from(date), zone));
      }
    },
  );

  it("honors local shifts, past time, breaks and half-open booking bounds", () => {
    const day = inputDay("2026-11-23");
    const slots = findSlots({
      day,
      durationMinutes: 30,
      workingPeriods: [
        { startMinute: 600, endMinute: 660 },
        { startMinute: 720, endMinute: 780 },
      ],
      now: new Date("2026-11-23T08:00:00Z"),
      exceptions: [],
      reservations: [
        {
          startsAt: new Date("2026-11-23T10:30:00Z"),
          endsAt: new Date("2026-11-23T10:45:00Z"),
        },
      ],
    });

    expect(day.isoWeekday).toBe(1);
    expect(times(slots)).toEqual(["08:15", "08:30", "10:00"]);
    expect(slots.at(-1)?.endsAt.toISOString()).toBe("2026-11-23T10:30:00.000Z");
  });

  it("can open a day off and gives blocked exceptions precedence", () => {
    const config = {
      day: inputDay("2026-11-29"),
      durationMinutes: 15,
      workingPeriods: [],
      now: new Date("2026-11-28T09:00:00Z"),
      reservations: [],
    };
    expect(findSlots({ ...config, exceptions: [] })).toEqual([]);
    expect(
      times(
        findSlots({
          ...config,
          exceptions: [
            {
              kind: "OPEN",
              startsAt: new Date("2026-11-29T08:00:00Z"),
              endsAt: new Date("2026-11-29T09:00:00Z"),
            },
            {
              kind: "BLOCK",
              startsAt: new Date("2026-11-29T08:15:00Z"),
              endsAt: new Date("2026-11-29T08:45:00Z"),
            },
          ],
        }),
      ),
    ).toEqual(["08:00", "08:45"]);
  });

  it("checks a requested start using the same grid, breaks and overlap rules as discovery", () => {
    const config = {
      day: inputDay("2026-11-23"),
      durationMinutes: 30,
      workingPeriods: [{ startMinute: 601, endMinute: 690 }],
      now: new Date("2026-11-23T08:00:00Z"),
      exceptions: [],
      reservations: [
        {
          startsAt: new Date("2026-11-23T08:45:00Z"),
          endsAt: new Date("2026-11-23T09:00:00Z"),
        },
      ],
    };
    const slots = findSlots(config);
    expect(times(slots)).toEqual(["08:15", "09:00"]);
    for (const time of ["08:00", "08:15", "08:16", "08:30", "09:00", "09:15"]) {
      const requestedStart = Date.parse(`2026-11-23T${time}:00Z`);
      expect(findSlots({ ...config, requestedStart })).toEqual(
        slots.filter(({ startsAt }) => startsAt.getTime() === requestedStart),
      );
    }
  });

  it("does not offer a working period that disappears at the spring transition", () => {
    const day = inputDay("2026-03-29");
    expect(day.endsAt.getTime() - day.startsAt.getTime()).toBe(
      23 * 60 * 60_000,
    );
    expect(
      findSlots({
        day,
        durationMinutes: 15,
        workingPeriods: [{ startMinute: 195, endMinute: 225 }],
        now: new Date("2026-03-28T12:00:00Z"),
        exceptions: [],
        reservations: [],
      }),
    ).toEqual([]);
  });

  it("offers both occurrences of repeated times at the autumn transition", () => {
    const day = inputDay("2026-10-25");
    expect(day.endsAt.getTime() - day.startsAt.getTime()).toBe(
      25 * 60 * 60_000,
    );
    expect(
      times(
        findSlots({
          day,
          durationMinutes: 30,
          workingPeriods: [{ startMinute: 180, endMinute: 240 }],
          now: new Date("2026-10-24T12:00:00Z"),
          exceptions: [],
          reservations: [],
        }),
      ),
    ).toEqual(["00:00", "00:15", "00:30", "00:45", "01:00", "01:15", "01:30"]);
  });
});
