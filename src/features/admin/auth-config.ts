export function getAdminAuthConfig() {
  const { BOOKING_AUTH_URL, BOOKING_AUTH_SECRET, DATABASE_URL } = process.env;
  if (!BOOKING_AUTH_URL || !BOOKING_AUTH_SECRET || !DATABASE_URL) return null;
  return { baseURL: BOOKING_AUTH_URL, secret: BOOKING_AUTH_SECRET };
}
