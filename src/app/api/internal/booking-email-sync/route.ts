import { createHash, timingSafeEqual } from "node:crypto";
import { getBrevoConfig } from "../../../../features/booking-email/brevo";
import { deliverBookingEmails } from "../../../../features/booking-email/queue";
import { bookingDatabase } from "../../../../features/booking/database";

export const maxDuration = 65;

function hash(value: string) {
  return createHash("sha256").update(value).digest();
}

export async function POST(request: Request) {
  const secret = process.env.BOOKING_EMAIL_SYNC_SECRET;
  if (
    !secret ||
    !timingSafeEqual(
      hash(request.headers.get("authorization") ?? ""),
      hash(`Bearer ${secret}`),
    )
  ) {
    return new Response(null, { status: 401 });
  }

  const config = getBrevoConfig();
  if (!config) return new Response(null, { status: 503 });
  const result = await deliverBookingEmails(bookingDatabase(), config);
  return Response.json(result, {
    status: result.deferred || result.failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
