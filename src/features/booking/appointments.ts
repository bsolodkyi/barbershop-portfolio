import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/booking/client";
import { queueCalendarChange } from "../calendar/sync";
import { queueBookingEmails } from "../booking-email/queue";
import { availabilityInput, getAvailability } from "./availability";
import { bookingContact, publicBookingContact } from "./contact";
import { BookingError } from "./http";

export const bookingTime = z.iso.datetime({ offset: true });
export const bookingInput = availabilityInput.extend({
  ...bookingContact.shape,
  startsAt: bookingTime,
});
export const publicBookingInput = bookingInput.extend(
  publicBookingContact.shape,
);

type BookingInput = z.infer<typeof bookingInput>;

function isConcurrentConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2034" || error.code === "P2002") return true;
  const adapter = error.meta?.driverAdapterError as
    { cause?: { originalCode?: string } } | undefined;
  const sqlState = adapter?.cause?.originalCode;
  return sqlState === "23P01" || sqlState === "40001";
}

function unavailableTime() {
  return new BookingError(
    "SLOT_UNAVAILABLE",
    "Цей час уже недоступний. Перевір інші години.",
    409,
  );
}

async function reserve<T>(
  db: PrismaClient,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 17_000,
      });
    } catch (error) {
      if (!isConcurrentConflict(error)) throw error;
    }
  }
  throw unavailableTime();
}

function requestedSlot<T extends { startsAt: Date }>(
  slots: T[],
  startsAt: string,
) {
  const start = new Date(startsAt).getTime();
  const slot = slots.find(
    (candidate) => candidate.startsAt.getTime() === start,
  );
  if (!slot) throw unavailableTime();
  return slot;
}

export async function createBooking(
  db: PrismaClient,
  input: BookingInput,
  clock = () => new Date(),
) {
  return reserve(db, async (tx) => {
    const { slots, service } = await getAvailability(
      tx,
      input,
      clock(),
      undefined,
      Date.parse(input.startsAt),
    );
    const slot = requestedSlot(slots, input.startsAt);
    const customer = await tx.client.upsert({
      where: { phone: input.phone },
      create: { phone: input.phone, name: input.name },
      update: {},
      select: { id: true },
    });

    const appointment = await tx.appointment.create({
      data: {
        locationId: input.locationId,
        serviceId: service.id,
        barberId: slot.barber.id,
        clientId: customer.id,
        contactEmail: input.email,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        priceMinor: service.priceMinor,
        currency: service.currency,
        durationMinutes: slot.durationMinutes,
      },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        status: true,
        durationMinutes: true,
      },
    });
    await queueCalendarChange(
      tx,
      { id: appointment.id, googleCalendarId: null, googleEventId: null },
      {
        barberId: slot.barber.id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      },
    );
    await queueBookingEmails(tx, {
      id: appointment.id,
      startsAt: appointment.startsAt,
      barberId: slot.barber.id,
      customerEmail: input.email,
    });
    return { ...appointment, barber: slot.barber };
  });
}

export async function rescheduleBooking(
  db: PrismaClient,
  id: number,
  input: Pick<BookingInput, "barberId" | "date" | "startsAt">,
  {
    ownerBarberId,
    clock = () => new Date(),
  }: { ownerBarberId?: number; clock?: () => Date } = {},
) {
  return reserve(db, async (tx) => {
    const where = { id, barberId: ownerBarberId };
    const appointment = await tx.appointment.findUnique({
      where,
      select: {
        id: true,
        locationId: true,
        serviceId: true,
        barberId: true,
        startsAt: true,
        durationMinutes: true,
        status: true,
        googleCalendarId: true,
        googleEventId: true,
      },
    });
    if (!appointment)
      throw new BookingError("NOT_FOUND", "Запис не знайдено.", 404);
    const now = clock();
    if (appointment.status !== "CONFIRMED" || appointment.startsAt <= now)
      throw new BookingError(
        "NOT_RESCHEDULABLE",
        "Можна перенести лише майбутній підтверджений запис.",
        409,
      );

    const { locationId, serviceId } = appointment;
    const { slots } = await getAvailability(
      tx,
      {
        ...input,
        locationId,
        serviceId,
        barberId: ownerBarberId ?? input.barberId,
      },
      now,
      appointment,
      Date.parse(input.startsAt),
    );
    const slot = requestedSlot(slots, input.startsAt);
    const moved = await tx.appointment.update({
      where,
      data: {
        barberId: slot.barber.id,
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
      },
      select: { id: true },
    });
    await queueCalendarChange(tx, appointment, {
      barberId: slot.barber.id,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
    });
    return moved;
  });
}
