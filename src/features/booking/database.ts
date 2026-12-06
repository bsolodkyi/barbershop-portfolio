import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../generated/booking/client";

const globalBooking = globalThis as typeof globalThis & {
  bookingDatabase?: PrismaClient;
};

export function bookingDatabase(): PrismaClient {
  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error("DATABASE_URL is required for booking.");

  globalBooking.bookingDatabase ??= new PrismaClient({
    adapter:
      process.env.CABINET_CLOUDFLARE_WORKERS === "1"
        ? new PrismaNeon({ connectionString: DATABASE_URL, maxUses: 1 })
        : new PrismaPg({ connectionString: DATABASE_URL }),
  });
  return globalBooking.bookingDatabase;
}
