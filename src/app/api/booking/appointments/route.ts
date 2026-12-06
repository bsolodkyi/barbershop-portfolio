import {
  createBooking,
  publicBookingInput,
} from "../../../../features/booking/appointments";
import { bookingDatabase } from "../../../../features/booking/database";
import { scheduleBookingEmails } from "../../../../features/booking-email/delivery";
import { scheduleCalendarDelivery } from "../../../../features/calendar/delivery";
import {
  BookingError,
  bookingFailure,
  bookingJson,
  bookingRateLimited,
} from "../../../../features/booking/http";
import { limitRequest } from "../../../../features/security/rate-limit";

export async function POST(request: Request) {
  try {
    const retryAfter = await limitRequest("booking-create", request.headers);
    if (retryAfter !== null) return bookingRateLimited(retryAfter);

    const input = publicBookingInput.safeParse(
      await request.json().catch(() => null),
    );
    if (!input.success) {
      throw new BookingError(
        "INVALID_BOOKING",
        "Перевір контактні дані та обраний час.",
        400,
      );
    }
    const appointment = await createBooking(bookingDatabase(), input.data);
    scheduleBookingEmails(appointment.id);
    scheduleCalendarDelivery(appointment.id);
    return bookingJson(appointment, 201);
  } catch (error) {
    return bookingFailure(error);
  }
}
