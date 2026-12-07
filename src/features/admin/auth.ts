import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { bookingDatabase } from "../booking/database";
import { business } from "../public-site/business";

function createAdminAuth(baseURL: string, secret: string) {
  return betterAuth({
    appName: business.name,
    baseURL,
    secret,
    logger: { disabled: true },
    database: prismaAdapter(bookingDatabase(), { provider: "postgresql" }),
    emailAndPassword: { enabled: true, disableSignUp: true },
    user: {
      additionalFields: {
        role: {
          type: ["ADMIN", "BARBER"],
          defaultValue: "BARBER",
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    advanced: {
      cookiePrefix: "barbershop",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      useSecureCookies: new URL(baseURL).protocol === "https:",
    },
    plugins: [nextCookies()],
  });
}

let auth: ReturnType<typeof createAdminAuth> | undefined;

export function adminAuth() {
  const { BOOKING_AUTH_URL, BOOKING_AUTH_SECRET, DATABASE_URL } = process.env;
  if (!BOOKING_AUTH_URL || !BOOKING_AUTH_SECRET || !DATABASE_URL) return null;
  auth ??= createAdminAuth(BOOKING_AUTH_URL, BOOKING_AUTH_SECRET);
  return auth;
}

export function isStaffRequestOrigin(request: Request) {
  const base = process.env.BOOKING_AUTH_URL;
  return !!base && request.headers.get("origin") === new URL(base).origin;
}
