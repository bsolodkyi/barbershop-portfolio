import { notFound, redirect } from "next/navigation";
import { headers } from "next/headers";
import { cache } from "react";
import type { Prisma } from "../../generated/booking/client";
import { bookingDatabase, bookingQueryDatabase } from "../booking/database";

type StaffAccess =
  | { role: "ADMIN"; userId: string }
  | { role: "BARBER"; userId: string; barberId: number };

export async function staffAccessForUser(
  userId: string,
  expectedVersion?: number,
): Promise<StaffAccess | null> {
  const user = await bookingQueryDatabase().user.findUnique({
    where: {
      id: userId,
      accessEnabled: true,
      credentialVersion: expectedVersion,
    },
    select: { role: true, barber: { select: { id: true, active: true } } },
  });
  if (user?.role === "ADMIN") return { role: user.role, userId };
  return user?.barber?.active
    ? { role: "BARBER", userId, barberId: user.barber.id }
    : null;
}

export const getStaffAccess = cache(async () => {
  const requestHeaders = await headers();
  if (!requestHeaders.has("cookie")) return null;

  const { adminAuth } = await import("./auth");
  const session = await adminAuth()?.api.getSession({
    headers: requestHeaders,
  });
  return session ? staffAccessForUser(session.user.id) : null;
});

export async function requireStaff() {
  const access = await getStaffAccess();
  if (!access) redirect("/admin/login");
  return access;
}

export async function requireAdmin() {
  const access = await requireStaff();
  if (access.role !== "ADMIN") notFound();
  return access;
}

export function appointmentScope(
  access: StaffAccess,
): Prisma.AppointmentWhereInput {
  return access.role === "BARBER" ? { barberId: access.barberId } : {};
}

export function staffLocations(access: StaffAccess) {
  return bookingDatabase().location.findMany({
    where:
      access.role === "BARBER"
        ? { barbers: { some: { id: access.barberId } } }
        : {},
    orderBy: [{ active: "desc" }, { name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, timeZone: true },
  });
}

export function canManageBarberPhoto(
  access: StaffAccess | null,
  barberId: number,
) {
  return (
    access?.role === "ADMIN" ||
    (access?.role === "BARBER" && access.barberId === barberId)
  );
}
