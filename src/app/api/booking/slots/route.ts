import {
  availabilityInput,
  getAvailability,
} from "../../../../features/booking/availability";
import { bookingQueryDatabase } from "../../../../features/booking/database";
import {
  bookingFailure,
  bookingJson,
  bookingRateLimited,
  BookingError,
} from "../../../../features/booking/http";
import { limitRequest } from "../../../../features/security/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const retryAfter = await limitRequest("booking-slots", request.headers);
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
      await getAvailability(bookingQueryDatabase(), input.data, new Date()),
    );
  } catch (error) {
    return bookingFailure(error);
  }
}
