"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "../../generated/booking/client";
import { localBookingDate } from "../booking/availability";
import { bookingDatabase } from "../booking/database";
import { BookingError } from "../booking/http";
import { coversAppointment, getBookingDay } from "../booking/slots";
import { purgePublicPages } from "../public-site/purge-worker-cache";
import { requireAdmin } from "./access";
import type { FormResult } from "./form";
import { normalizeTime, weekdayHoursKey, zonedDateTime } from "./schedule";

const time = z
  .string()
  .trim()
  .transform(normalizeTime)
  .pipe(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/))
  .transform((value) => {
    const [hour, minute] = value.split(":").map(Number);
    return hour * 60 + minute;
  });
const hoursInput = z
  .object({
    startMinute: time,
    endMinute: time,
  })
  .refine(({ startMinute, endMinute }) => startMinute < endMinute);
const local = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const exceptionInput = z.object({
  kind: z.enum(["OPEN", "BLOCK"]),
  start: local,
  end: local,
});

function invalid(message: string): never {
  throw new BookingError("INVALID_SCHEDULE", message, 409);
}

async function changeSchedule(
  barberId: number,
  change: (tx: Prisma.TransactionClient, timeZone: string) => Promise<void>,
): Promise<FormResult> {
  try {
    await bookingDatabase().$transaction(
      async (tx) => {
        const barber = await tx.barber.findUnique({
          where: { id: barberId },
          select: { location: { select: { timeZone: true } } },
        });
        if (!barber) return invalid("Майстра не знайдено.");
        const { timeZone } = barber.location;
        await change(tx, timeZone);
        const now = new Date();
        const [hours, exceptions, appointments] = await Promise.all([
          tx.workingHours.findMany({ where: { barberId } }),
          tx.scheduleException.findMany({
            where: { barberId, endsAt: { gt: now } },
          }),
          tx.appointment.findMany({
            where: { barberId, status: "CONFIRMED", endsAt: { gt: now } },
            select: { id: true, startsAt: true, endsAt: true },
          }),
        ]);
        for (const appointment of appointments) {
          const day = getBookingDay(
            localBookingDate(appointment.startsAt, timeZone),
            timeZone,
          );
          if (
            !coversAppointment(
              day,
              hours.filter((hour) => hour.isoWeekday === day.isoWeekday),
              exceptions,
              appointment,
            )
          ) {
            invalid(
              `Зміна зачіпає підтверджений запис №${appointment.id}. Спочатку перенеси або скасуй його.`,
            );
          }
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ["P2002", "P2034"].includes(error.code)
    ) {
      return {
        error:
          "Графік або записи щойно змінилися. Онови сторінку і повтори дію.",
      };
    }
    throw error;
  }
  await purgePublicPages();
  revalidatePath("/admin/schedule");
  return { message: "Графік збережено." };
}

export async function saveWeeklyDay(
  barberId: number,
  weekday: number,
  expected: string[],
  _: FormResult,
  form: FormData,
) {
  await requireAdmin();
  const copy = z
    .array(
      z
        .string()
        .regex(/^[1-7]$/)
        .transform(Number),
    )
    .max(6)
    .safeParse(form.getAll("copyTo"));
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7 || !copy.success)
    return { error: "Обери дні тижня для збереження." };
  const days = [...new Set([weekday, ...copy.data])];
  const starts = form.getAll("start");
  const ends = form.getAll("end");
  const input = z.array(hoursInput).safeParse(
    starts.map((startMinute, index) => ({
      startMinute,
      endMinute: ends[index],
    })),
  );
  if (!input.success || starts.length !== ends.length)
    return {
      error: "Введи робочий інтервал у форматі ГГ:ХХ, наприклад 10:00–18:00.",
    };
  const intervals = input.data.sort((a, b) => a.startMinute - b.startMinute);
  if (
    intervals.some(
      ({ startMinute }, i) => i > 0 && intervals[i - 1].endMinute > startMinute,
    )
  )
    return { error: "Робочі інтервали цього дня перетинаються." };
  if (!intervals.length && days.length > 1)
    return { error: "Додай години, які хочеш скопіювати." };

  return changeSchedule(barberId, async (tx) => {
    const where = { barberId, isoWeekday: { in: days } };
    const current = await tx.workingHours.findMany({
      where,
      orderBy: [{ startMinute: "asc" }, { endMinute: "asc" }],
    });
    if (days.some((day) => weekdayHoursKey(current, day) !== expected[day - 1]))
      invalid("Години цих днів щойно змінилися. Онови сторінку і повтори дію.");

    await tx.workingHours.deleteMany({ where });
    if (intervals.length)
      await tx.workingHours.createMany({
        data: days.flatMap((isoWeekday) =>
          intervals.map((interval) => ({ barberId, isoWeekday, ...interval })),
        ),
      });
  });
}

export async function changeException(
  barberId: number,
  id: number | null,
  _: FormResult,
  form: FormData,
) {
  await requireAdmin();
  if (id !== null && form.get("operation") === "remove") {
    return changeSchedule(barberId, async (tx) => {
      if (
        !(await tx.scheduleException.deleteMany({ where: { id, barberId } }))
          .count
      )
        invalid("Виняток не знайдено.");
    });
  }
  const input = exceptionInput.safeParse({
    kind: form.get("kind"),
    start: form.get("start"),
    end: form.get("end"),
  });
  if (!input.success)
    return { error: "Обери тип винятку та час початку й завершення." };
  return changeSchedule(barberId, async (tx, timeZone) => {
    let startsAt: Date, endsAt: Date;
    try {
      startsAt = zonedDateTime(input.data.start, timeZone);
      endsAt = zonedDateTime(input.data.end, timeZone);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return invalid(
        "Цей місцевий час відсутній або неоднозначний. Обери інший час.",
      );
    }
    if (startsAt >= endsAt || endsAt <= new Date())
      invalid("Час завершення має бути в майбутньому та пізніше початку.");
    const data = { startsAt, endsAt, kind: input.data.kind };
    if (id === null)
      await tx.scheduleException.create({ data: { barberId, ...data } });
    else if (
      !(
        await tx.scheduleException.updateMany({ where: { id, barberId }, data })
      ).count
    )
      invalid("Виняток не знайдено.");
  });
}
