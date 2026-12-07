import { availabilityInput, getAvailability } from "./availability";
import type { CalendarConfig } from "../calendar/google";
import type { BookingQuery } from "./neon-query";
import {
  bookingFailure,
  bookingJson,
  bookingRateLimited,
  BookingError,
} from "./http";

export async function publicSlots(
  request: Request,
  availabilityDatabase: () => BookingQuery,
  limit: () => Promise<number | null>,
  calendarConfig?: CalendarConfig,
) {
  try {
    const retryAfter = await limit();
    if (retryAfter !== null) return bookingRateLimited(retryAfter);

    const query = new URL(request.url).searchParams;
    const input = availabilityInput.safeParse({
      locationId: query.get("locationId"),
      serviceId: query.get("serviceId"),
      barberId: query.get("barberId") ?? undefined,
      date: query.get("date"),
    });
    if (!input.success) {
      throw new BookingError(
        "INVALID_QUERY",
        "Перевір послугу, локацію, майстра та дату.",
        400,
      );
    }

    return bookingJson(
      await getAvailability(
        availabilityDatabase(),
        input.data,
        new Date(),
        undefined,
        undefined,
        calendarConfig,
      ),
    );
  } catch (error) {
    return bookingFailure(error);
  }
}
