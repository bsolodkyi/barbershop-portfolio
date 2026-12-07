import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { bookingDatabase } from "../booking/database";
import { business } from "../public-site/business";
import { getAdminAuthConfig } from "./auth-config";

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
  const config = getAdminAuthConfig();
  if (!config) return null;
  auth ??= createAdminAuth(config.baseURL, config.secret);
  return auth;
}

export function isStaffRequestOrigin(request: Request) {
  const base = process.env.BOOKING_AUTH_URL;
  return !!base && request.headers.get("origin") === new URL(base).origin;
}
