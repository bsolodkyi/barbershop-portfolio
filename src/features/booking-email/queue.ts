import {
  Prisma,
  type BookingEmail,
  type PrismaClient,
} from "../../generated/booking/client";
import { readPublicContacts } from "../public-site/contacts";
import { getBrevoConfig, sendBrevoEmail } from "./brevo";

const retryDelay = 60_000;
// Keep retries inside Brevo's idempotency window.
const retryWindow = 10 * 60_000;

export async function queueBookingEmails(
  tx: Prisma.TransactionClient,
  booking: {
    id: number;
    startsAt: Date;
    barberId: number;
    customerEmail?: string;
  },
) {
  if (!getBrevoConfig()) return;
  const barber = await tx.barber.findUniqueOrThrow({
    where: { id: booking.barberId },
    select: { email: true },
  });
  const recipients: BookingEmail["recipient"][] = [];
  if (booking.customerEmail) recipients.push("CUSTOMER");
  if (barber.email) recipients.push("BARBER");
  if (!recipients.length) return;

  await tx.bookingEmail.createMany({
    data: recipients.map((recipient) => ({
      appointmentId: booking.id,
      barberId: booking.barberId,
      startsAt: booking.startsAt,
      recipient,
    })),
  });
}

async function bookingEmailMessage(
  tx: Prisma.TransactionClient,
  job: BookingEmail,
  base: URL,
) {
  const appointment = await tx.appointment.findUnique({
    where: {
      id: job.appointmentId,
      status: "CONFIRMED",
      startsAt: job.startsAt,
      barberId: job.barberId,
    },
    select: {
      contactEmail: true,
      location: { select: { timeZone: true } },
      barber: { select: { email: true, name: true } },
      service: { select: { name: true } },
    },
  });
  if (!appointment) return;

  const { timeZone } = appointment.location;
  const when = new Intl.DateTimeFormat("uk-UA", {
    timeZone,
    dateStyle: "long",
    timeStyle: "short",
  }).format(job.startsAt);
  const service = appointment.service.name;
  if (job.recipient === "BARBER") {
    if (!appointment.barber.email) return;
    const time = new Intl.DateTimeFormat("uk-UA", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
    }).format(job.startsAt);
    return {
      email: appointment.barber.email,
      subject: `Новий запис · ${time} · ${service.replace(/\s+/g, " ").trim()}`,
      text: [
        "Новий запис у cabinet.74",
        `Коли: ${when}`,
        `Послуга: ${service}`,
      ].join("\n"),
      action: new URL(`/admin/login?appointment=${job.appointmentId}`, base),
    };
  }

  if (!appointment.contactEmail) return;
  const contacts = await readPublicContacts(tx);
  return {
    email: appointment.contactEmail,
    subject: "Запис підтверджено · cabinet.74",
    text: [
      "Твій запис у cabinet.74 підтверджено.",
      `Коли: ${when}`,
      `Послуга: ${service}`,
      `Майстер: ${appointment.barber.name}`,
      `Адреса: ${contacts.addressLabel}`,
      `Телефон закладу: ${contacts.phoneLabel}`,
    ].join("\n"),
  };
}

export async function deliverBookingEmails(
  db: PrismaClient,
  config: NonNullable<ReturnType<typeof getBrevoConfig>>,
  appointmentId?: number,
) {
  const counts = { accepted: 0, deferred: 0, failed: 0, skipped: 0 };
  const limit = appointmentId === undefined ? 5 : 2;
  for (let index = 0; index < limit; index += 1) {
    const result = await db.$transaction(
      async (tx) => {
        const [job] = await tx.$queryRaw<BookingEmail[]>`
        SELECT id, appointment_id AS "appointmentId", recipient, barber_id AS "barberId",
               starts_at AS "startsAt", created_at AS "createdAt", next_attempt_at AS "nextAttemptAt"
        FROM booking_emails
        WHERE next_attempt_at <= CURRENT_TIMESTAMP(3)
        ${appointmentId === undefined ? Prisma.empty : Prisma.sql`AND appointment_id = ${appointmentId}`}
        ORDER BY next_attempt_at, recipient
        LIMIT 1 FOR UPDATE SKIP LOCKED
      `;
        if (!job) return;

        const expiresAt = Math.min(
          job.createdAt.getTime() + retryWindow,
          job.startsAt.getTime(),
        );
        let outcome: keyof typeof counts = "failed";
        if (Date.now() < expiresAt) {
          const message = await bookingEmailMessage(tx, job, config.base);
          if (!message) {
            outcome = "skipped";
          } else {
            const sendResult = await sendBrevoEmail(config, job.id, message);
            if (sendResult === "retry" && Date.now() + retryDelay < expiresAt) {
              await tx.bookingEmail.update({
                where: { id: job.id },
                data: { nextAttemptAt: new Date(Date.now() + retryDelay) },
              });
              return "deferred" as const;
            }
            if (sendResult === "accepted") outcome = "accepted";
          }
        }
        await tx.bookingEmail.delete({ where: { id: job.id } });
        return outcome;
      },
      { timeout: 12_000 },
    );
    if (!result) break;
    counts[result]++;
  }
  if (counts.failed) console.warn("Booking email could not be sent.");
  return counts;
}
