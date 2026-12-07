import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { BookingQuery } from "../booking/neon-query";

const policies = {
  "booking-slots": { perAddress: 45, shared: 180, seconds: 60 },
  "booking-create": { perAddress: 8, shared: 60, seconds: 900 },
  "staff-sign-in": { perAddress: 20, shared: 100, seconds: 60 },
} as const;

export async function takeRateLimitWith(
  db: BookingQuery,
  bucket: string,
  limit: number,
  seconds: number,
): Promise<number | null> {
  const [result] = await db.$queryRaw<{ retryAfter: number }[]>`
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
  return result.retryAfter || null;
}

export function fingerprint(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export type RateLimitScope = keyof typeof policies;

export function limitRequestWith(
  db: BookingQuery,
  scope: RateLimitScope,
  headers: Pick<Headers, "get">,
  trustedIpHeader: string | undefined,
  secret = process.env.BOOKING_AUTH_SECRET,
) {
  const ip = trustedIpHeader ? headers.get(trustedIpHeader)?.trim() : undefined;
  const policy = policies[scope];

  if (secret && ip && isIP(ip)) {
    const key = fingerprint(`${scope}:ip:${ip}`, secret);
    return takeRateLimitWith(
      db,
      `${scope}:${key}`,
      policy.perAddress,
      policy.seconds,
    );
  }
  return takeRateLimitWith(
    db,
    `${scope}:shared`,
    policy.shared,
    policy.seconds,
  );
}
