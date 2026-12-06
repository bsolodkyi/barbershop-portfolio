"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  bookingInput,
  bookingTime,
  createBooking,
  rescheduleBooking,
} from "../booking/appointments";
import { bookingId } from "../booking/availability";
import { bookingDatabase } from "../booking/database";
import { BookingError } from "../booking/http";
import { scheduleBookingEmails } from "../booking-email/delivery";
import { scheduleCalendarDelivery } from "../calendar/delivery";
import { queueCalendarChange } from "../calendar/sync";
import { appointmentScope, requireAdmin, requireStaff } from "./access";
import { finalStatuses } from "./appointments";
import type { FormResult } from "./form";

type Selection = {
  locationId: number;
  serviceId: number;
  barberId?: number;
  date: string;
};

function showAppointment(id: number): never {
  revalidatePath("/admin");
  revalidatePath("/admin/overview");
  revalidatePath(`/admin/appointments/${id}`);
  redirect(`/admin/appointments/${id}`);
}

export async function addAppointment(
  selection: Selection,
  _: FormResult,
  form: FormData,
) {
  await requireAdmin();
  const input = bookingInput.safeParse({
    ...selection,
    startsAt: form.get("slot"),
    name: form.get("name"),
    phone: form.get("phone"),
  });
  if (!input.success)
    return { error: "Перевір обраний час, ім’я та номер телефону." };

  let appointment;
  try {
    appointment = await createBooking(bookingDatabase(), input.data);
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    console.error("Staff appointment creation unavailable.");
    return { error: "Не вдалося створити запис. Спробуй ще раз." };
  }
  scheduleBookingEmails(appointment.id);
  scheduleCalendarDelivery(appointment.id);
  showAppointment(appointment.id);
}

const moveInput = z.object({
  date: z.iso.date(),
  barberId: bookingId.optional(),
  startsAt: bookingTime,
});

export async function moveAppointment(
  id: number,
  selection: Pick<Selection, "date" | "barberId">,
  _: FormResult,
  form: FormData,
) {
  const access = await requireStaff();
  const input = moveInput.safeParse({
    ...selection,
    startsAt: form.get("slot"),
  });
  if (!input.success) return { error: "Обери вільний час." };
  try {
    await rescheduleBooking(bookingDatabase(), id, input.data, {
      ownerBarberId: access.role === "BARBER" ? access.barberId : undefined,
    });
  } catch (error) {
    if (error instanceof BookingError) return { error: error.message };
    throw error;
  }
  scheduleCalendarDelivery(id);
  showAppointment(id);
}

const nextStatus = z.enum(finalStatuses);

export async function changeAppointmentStatus(
  id: number,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  const access = await requireStaff();
  const status = nextStatus.safeParse(form.get("status"));
  if (!status.success) return { error: "Обери новий статус." };
  const now = new Date();
  const updated = await bookingDatabase().$transaction(async (tx) => {
    const [appointment] = await tx.appointment.updateManyAndReturn({
      where: {
        id,
        ...appointmentScope(access),
        status: "CONFIRMED",
        ...(status.data !== "CANCELLED" && { endsAt: { lte: now } }),
      },
      data: { status: status.data },
      select: { id: true, googleCalendarId: true, googleEventId: true },
    });
    if (appointment && status.data === "CANCELLED")
      await queueCalendarChange(tx, appointment, null);
    return appointment;
  });
  if (!updated)
    return {
      error:
        "Цей перехід уже недоступний. Онови картку й перевір час та статус запису.",
    };
  if (status.data === "CANCELLED") scheduleCalendarDelivery(id);
  revalidatePath("/admin");
  revalidatePath("/admin/overview");
  revalidatePath(`/admin/appointments/${id}`);
  return { message: "Статус збережено." };
}
