import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { neon } from "@neondatabase/serverless";
import { Prisma } from "../../generated/booking/client";
import { bookingDatabase } from "../booking/database";

const policies = {
  "booking-slots": { perAddress: 45, shared: 180, seconds: 60 },
  "booking-create": { perAddress: 8, shared: 60, seconds: 900 },
  "staff-sign-in": { perAddress: 20, shared: 100, seconds: 60 },
} as const;

export async function takeRateLimit(
  bucket: string,
  limit: number,
  seconds: number,
): Promise<number | null> {
  const query = Prisma.sql`
    WITH expired AS (
      DELETE FROM request_rate_limits
      WHERE ("bucket", "expires_at") IN (
        SELECT "bucket", "expires_at"
        FROM request_rate_limits
        WHERE "expires_at" < CURRENT_TIMESTAMP
        ORDER BY "expires_at"
        LIMIT 32
        FOR UPDATE SKIP LOCKED
      )
    ),
    window_end AS (
      SELECT to_timestamp(
        (floor(extract(epoch FROM CURRENT_TIMESTAMP) / ${seconds}) + 1) * ${seconds}
      ) AS "expires_at"
    ),
    accepted AS (
      INSERT INTO request_rate_limits ("bucket", "expires_at", "attempts")
      SELECT ${bucket}, "expires_at", 1 FROM window_end
      ON CONFLICT ("bucket", "expires_at")
      DO UPDATE SET "attempts" = request_rate_limits."attempts" + 1
      WHERE request_rate_limits."attempts" < ${limit}
      RETURNING 1
    )
    SELECT CASE WHEN EXISTS (SELECT 1 FROM accepted) THEN 0 ELSE
      ceil(extract(epoch FROM ("expires_at" - CURRENT_TIMESTAMP)))::int
    END AS "retryAfter"
    FROM window_end
  `;
  const [result] = await runRateLimitQuery(query);
  return result.retryAfter || null;
}

async function runRateLimitQuery(query: Prisma.Sql) {
  if (process.env.CABINET_CLOUDFLARE_WORKERS !== "1") {
    return bookingDatabase().$queryRaw<{ retryAfter: number }[]>(query);
  }

  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL)
    throw new Error("DATABASE_URL is required for rate limiting.");
  // The single SQL statement updates and checks the counter atomically.
  return (await neon(DATABASE_URL).query(query.text, query.values)) as {
    retryAfter: number;
  }[];
}

function fingerprint(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export async function limitRequest(
  scope: keyof typeof policies,
  headers: Pick<Headers, "get">,
) {
  const { BOOKING_TRUSTED_IP_HEADER, BOOKING_AUTH_SECRET } = process.env;
  const header =
    process.env.CABINET_CLOUDFLARE_WORKERS === "1"
      ? "cf-connecting-ip"
      : BOOKING_TRUSTED_IP_HEADER;
  const ip = header ? headers.get(header)?.trim() : undefined;
  const policy = policies[scope];

  if (BOOKING_AUTH_SECRET && ip && isIP(ip)) {
    const key = fingerprint(`${scope}:ip:${ip}`, BOOKING_AUTH_SECRET);
    return takeRateLimit(`${scope}:${key}`, policy.perAddress, policy.seconds);
  }
  return takeRateLimit(`${scope}:shared`, policy.shared, policy.seconds);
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
  db: Pick<Prisma.TransactionClient, "requestRateLimit"> = bookingDatabase(),
) {
  await db.requestRateLimit.deleteMany({
    where: { bucket: signInAccountBucket(email) },
  });
}
