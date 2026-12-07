import { PrismaNeon, PrismaNeonHttp } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../../generated/booking/client";

const globalBooking = globalThis as typeof globalThis & {
  bookingDatabase?: PrismaClient;
  bookingQueryDatabase?: PrismaClient;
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

// Standalone queries can use Neon HTTP. Interactive transactions keep the WebSocket adapter.
export function bookingQueryDatabase(): Prisma.TransactionClient {
  if (process.env.CABINET_CLOUDFLARE_WORKERS !== "1") return bookingDatabase();

  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error("DATABASE_URL is required for booking.");
  globalBooking.bookingQueryDatabase ??= new PrismaClient({
    adapter: new PrismaNeonHttp(DATABASE_URL, {}),
  });
  return globalBooking.bookingQueryDatabase;
}
