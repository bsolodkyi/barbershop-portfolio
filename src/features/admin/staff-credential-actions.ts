"use server";

import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Prisma } from "../../generated/booking/client";
import { bookingDatabase } from "../booking/database";
import { clearSignInAccountLimit, takeRateLimit } from "../security/rate-limit";
import { requireAdmin, requireStaff } from "./access";
import type { FormResult } from "./form";
import {
  newStaffPassword,
  newStaffPasswordError,
  staffEmail,
  staffPasswordMaxLength,
} from "./staff-credentials";

const credentialProvider = "credential";

function refreshBarberAccess(barberId: number) {
  revalidatePath("/admin/barbers");
  revalidatePath(`/admin/barbers/${barberId}/access`);
}

export async function saveBarberAccess(
  barberId: number,
  expectedEmail: string,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  const actor = await requireAdmin();
  const password = newStaffPassword.safeParse(form.get("password"));
  if (!password.success) return { error: newStaffPasswordError };

  try {
    const passwordHash = await hashPassword(password.data);
    const result = await bookingDatabase().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM barbers WHERE id = ${barberId} FOR UPDATE`;
      const barber = await tx.barber.findUnique({
        where: { id: barberId },
        select: {
          name: true,
          email: true,
          staffUser: { select: { id: true, email: true } },
        },
      });
      if (!barber) return { error: "Майстра не знайдено." };
      if (barber.staffUser?.id === actor.userId) {
        return {
          error: "Власний пароль можна змінити в розділі «Мій пароль».",
        };
      }

      const email = staffEmail.safeParse(
        barber.email ?? barber.staffUser?.email,
      );
      if (!email.success) {
        return { error: "Спочатку збережи дійсну пошту в профілі майстра." };
      }
      if (email.data !== expectedEmail) {
        return { error: "Пошта в профілі змінилася. Онови сторінку доступу." };
      }
      const duplicate = await tx.user.findFirst({
        where: {
          email: { equals: email.data, mode: "insensitive" },
          ...(barber.staffUser && { id: { not: barber.staffUser.id } }),
        },
        select: { id: true },
      });
      if (duplicate) return { error: "З цією поштою вже є обліковий запис." };

      const userId = barber.staffUser?.id ?? randomUUID();
      if (barber.staffUser) {
        await tx.user.update({
          where: { id: userId },
          data: {
            email: email.data,
            accessEnabled: true,
            credentialVersion: { increment: 1 },
          },
        });
      } else {
        await tx.user.create({
          data: {
            id: userId,
            name: barber.name,
            email: email.data,
            role: "ADMIN",
            barberId,
          },
        });
      }

      // Better Auth identifies password credentials by provider and by their owning user.
      const account = await tx.account.findFirst({
        where: { userId, providerId: credentialProvider },
        select: { id: true },
      });
      if (account) {
        await tx.account.update({
          where: { id: account.id },
          data: { password: passwordHash },
        });
      } else {
        await tx.account.create({
          data: {
            id: randomUUID(),
            accountId: userId,
            providerId: credentialProvider,
            userId,
            password: passwordHash,
          },
        });
      }
      await tx.session.deleteMany({ where: { userId } });
      await clearSignInAccountLimit(email.data, tx);
      return null;
    });
    if (result) return result;
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        error: "Цю пошту або профіль уже використано для облікового запису.",
      };
    }
    console.error("Staff credential update unavailable.");
    return { error: "Не вдалося зберегти доступ. Спробуй ще раз." };
  }
  refreshBarberAccess(barberId);
  redirect(`/admin/barbers/${barberId}/access?access=saved`);
}

export async function revokeBarberAccess(
  barberId: number,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  const actor = await requireAdmin();
  if (form.get("confirm") !== "on")
    return { error: "Підтвердь вимкнення доступу." };
  try {
    const result = await bookingDatabase().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM barbers WHERE id = ${barberId} FOR UPDATE`;
      const account = await tx.user.findUnique({
        where: { barberId },
        select: { id: true },
      });
      if (!account) return { error: "Акаунт майстра ще не створено." };
      if (account.id === actor.userId)
        return { error: "Власний доступ вимикає інший адміністратор." };
      await tx.user.update({
        where: { id: account.id },
        data: { accessEnabled: false, credentialVersion: { increment: 1 } },
      });
      await tx.session.deleteMany({ where: { userId: account.id } });
      return null;
    });
    if (result) return result;
  } catch {
    console.error("Staff credential revocation unavailable.");
    return { error: "Не вдалося вимкнути доступ. Спробуй ще раз." };
  }
  refreshBarberAccess(barberId);
  redirect(`/admin/barbers/${barberId}/access?access=revoked`);
}

export async function changeOwnStaffPassword(
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  const { userId } = await requireStaff();
  const current = z
    .string()
    .min(1)
    .max(staffPasswordMaxLength)
    .safeParse(form.get("currentPassword"));
  const password = newStaffPassword.safeParse(form.get("password"));
  if (!current.success) return { error: "Введи поточний пароль." };
  if (!password.success) return { error: newStaffPasswordError };
  if (password.data !== form.get("confirmation"))
    return { error: "Підтвердження пароля не збігається." };

  try {
    if ((await takeRateLimit(`staff-password:${userId}`, 8, 900)) !== null) {
      return { error: "Забагато спроб зміни пароля. Спробуй трохи пізніше." };
    }
    const saved = await bookingDatabase().$transaction(async (tx) => {
      const [staff] = await tx.$queryRaw<{ email: string }[]>`
        SELECT email FROM staff_users WHERE id = ${userId} AND access_enabled FOR UPDATE
      `;
      if (!staff) return false;
      const account = await tx.account.findFirst({
        where: { userId, providerId: credentialProvider },
        select: { id: true, password: true },
      });
      if (
        !account?.password ||
        !(await verifyPassword({
          hash: account.password,
          password: current.data,
        }))
      )
        return false;
      await tx.account.update({
        where: { id: account.id },
        data: { password: await hashPassword(password.data) },
      });
      await tx.user.update({
        where: { id: userId },
        data: { credentialVersion: { increment: 1 } },
      });
      await tx.session.deleteMany({ where: { userId } });
      await clearSignInAccountLimit(staff.email, tx);
      return true;
    });
    if (!saved) return { error: "Перевір поточний пароль." };
  } catch {
    console.error("Staff password change unavailable.");
    return { error: "Не вдалося змінити пароль. Спробуй ще раз." };
  }
  redirect("/admin/login?password=changed");
}
