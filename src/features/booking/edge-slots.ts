import type { CalendarConfig } from "../calendar/google";
import { limitRequestWith } from "../security/request-rate-limit";
import { bookingFailure } from "./http";
import { neonBookingQuery } from "./neon-query";
import { publicSlots } from "./public-slots";

export async function edgeSlots(
  request: Request,
  connectionString?: string,
  secret?: string,
  calendarConfig?: CalendarConfig,
) {
  try {
    const db = neonBookingQuery(connectionString);
    return await publicSlots(
      request,
      () => db,
      () =>
        limitRequestWith(
          db,
          "booking-slots",
          request.headers,
          "cf-connecting-ip",
          secret,
        ),
      calendarConfig,
    );
  } catch (error) {
    return bookingFailure(error);
  }
}
