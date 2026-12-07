"use server";

import { purgePublicPages } from "../public-site/purge-worker-cache";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { bookingId } from "../booking/availability";
import { bookingDatabase } from "../booking/database";
import { requireAdmin } from "./access";
import type { FormResult } from "./form";
import { staffEmail } from "./staff-credentials";

const name = z.string().trim().min(2).max(100);
const description = z
  .string()
  .trim()
  .max(1500)
  .transform((text) => text || null);
const duration = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.int().min(1).max(1440));
const price = z
  .string()
  .trim()
  .regex(/^\d{1,8}(?:[.,]\d{1,2})?$/)
  .transform((text) => {
    const [whole, fraction = ""] = text.split(/[.,]/);
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  })
  .pipe(z.int32().nonnegative());

export async function saveService(
  id: number | null,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const input = z
    .object({ name, description, durationMinutes: duration, priceMinor: price })
    .safeParse({
      name: form.get("name"),
      description: form.get("description"),
      durationMinutes: form.get("duration"),
      priceMinor: form.get("price"),
    });
  if (!input.success)
    return {
      error: "Перевір назву, опис, тривалість і ціну з точністю до копійок.",
    };
  const data = { ...input.data, active: form.has("active") };
  const db = bookingDatabase();
  if (id === null)
    await db.service.create({ data: { ...data, currency: "UAH" } });
  else if (!(await db.service.updateMany({ where: { id }, data })).count)
    return { error: "Послугу не знайдено." };
  await purgePublicPages();
  revalidatePath("/admin/services");
  return { message: "Послугу збережено." };
}

export async function saveBarber(
  id: number | null,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const email = z
    .preprocess(
      (value) => (typeof value === "string" && !value.trim() ? null : value),
      staffEmail.nullable(),
    )
    .safeParse(form.get("email"));
  if (!email.success)
    return { error: "Введи дійсну електронну адресу майстра." };
  const input = z
    .object({ name, bio: description })
    .safeParse({ name: form.get("name"), bio: form.get("bio") });
  if (!input.success) return { error: "Перевір ім’я та опис майстра." };
  const data = {
    ...input.data,
    email: email.data,
    active: form.has("active"),
  };
  const db = bookingDatabase();
  if (id === null) {
    const locationId = bookingId.safeParse(form.get("locationId"));
    if (
      !locationId.success ||
      !(await db.location.findUnique({
        where: { id: locationId.data, active: true },
        select: { id: true },
      }))
    )
      return { error: "Обери активну локацію." };
    await db.barber.create({ data: { ...data, locationId: locationId.data } });
  } else if (!(await db.barber.updateMany({ where: { id }, data })).count) {
    return { error: "Майстра не знайдено." };
  }
  await purgePublicPages();
  revalidatePath("/admin/barbers");
  revalidatePath("/barbers");
  revalidatePath("/");
  return { message: "Майстра збережено." };
}

export async function saveBarberDuration(
  barberId: number,
  serviceId: number,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const value = form.get("duration");
  const minutes = value === "" ? null : duration.safeParse(value);
  if (minutes && !minutes.success)
    return {
      error: "Введи тривалість від 1 до 1440 хвилин або залиш поле порожнім.",
    };

  const db = bookingDatabase();
  const pair = { barberId, serviceId };
  if (minutes === null) {
    await db.barberServiceDuration.deleteMany({ where: pair });
  } else {
    await db.barberServiceDuration.upsert({
      where: { barberId_serviceId: pair },
      create: { ...pair, durationMinutes: minutes.data },
      update: { durationMinutes: minutes.data },
    });
  }
  await purgePublicPages();
  revalidatePath(`/admin/barbers/${barberId}/durations`);
  revalidatePath("/");
  revalidatePath("/services");
  revalidatePath("/booking");
  return {
    message:
      minutes === null
        ? "Відновлено базову тривалість."
        : "Тривалість збережено.",
  };
}

export async function saveBarberServiceAvailability(
  barberId: number,
  serviceId: number,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const db = bookingDatabase();
  const pair = { barberId, serviceId };
  if (form.has("offered")) {
    await db.barberServiceExclusion.deleteMany({ where: pair });
  } else {
    await db.barberServiceExclusion.createMany({
      data: pair,
      skipDuplicates: true,
    });
  }
  await purgePublicPages();
  revalidatePath(`/admin/barbers/${barberId}/durations`);
  revalidatePath("/admin/appointments/new");
  revalidatePath("/");
  revalidatePath("/barbers");
  revalidatePath("/services");
  revalidatePath("/booking");
  return { message: "Доступність послуги збережено." };
}
