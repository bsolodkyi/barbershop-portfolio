import { neon } from "@neondatabase/serverless";

export function neonBookingQuery(connectionString = process.env.DATABASE_URL) {
  if (!connectionString)
    throw new Error("DATABASE_URL is required for booking.");
  const query = neon(connectionString);
  return {
    $queryRaw: async <T>(
      strings: TemplateStringsArray,
      ...parameters: unknown[]
    ) => (await query(strings, ...parameters)) as T,
  };
}

export type BookingQuery = ReturnType<typeof neonBookingQuery>;
