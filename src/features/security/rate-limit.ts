import type { Prisma } from "../../generated/booking/client";
import { neonBookingQuery, type BookingQuery } from "../booking/neon-query";
import {
  fingerprint,
  limitRequestWith,
  takeRateLimitWith,
  type RateLimitScope,
} from "./request-rate-limit";

async function rateLimitDatabase(): Promise<BookingQuery> {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") return neonBookingQuery();
  const { bookingDatabase } = await import("../booking/database");
  return bookingDatabase();
}

export async function takeRateLimit(
  bucket: string,
  limit: number,
  seconds: number,
) {
  return takeRateLimitWith(await rateLimitDatabase(), bucket, limit, seconds);
}

export async function limitRequest(
  scope: RateLimitScope,
  headers: Pick<Headers, "get">,
) {
  const header =
    process.env.CABINET_CLOUDFLARE_WORKERS === "1"
      ? "cf-connecting-ip"
      : process.env.BOOKING_TRUSTED_IP_HEADER;
  return limitRequestWith(await rateLimitDatabase(), scope, headers, header);
}

function signInAccountBucket(email: string) {
  const secret = process.env.BOOKING_AUTH_SECRET;
  if (!secret) throw new Error("Staff authentication is unavailable.");
  return `staff-account:${fingerprint(`staff-email:${email.toLowerCase()}`, secret)}`;
}

export async function limitSignInAccount(email: string) {
  return takeRateLimit(signInAccountBucket(email), 8, 900);
}

export async function clearSignInAccountLimit(
  email: string,
  db?: Pick<Prisma.TransactionClient, "requestRateLimit">,
) {
  const bucket = signInAccountBucket(email);
  if (db) {
    await db.requestRateLimit.deleteMany({ where: { bucket } });
    return;
  }
  const connection = await rateLimitDatabase();
  await connection.$queryRaw`DELETE FROM request_rate_limits WHERE bucket = ${bucket} RETURNING bucket`;
}
