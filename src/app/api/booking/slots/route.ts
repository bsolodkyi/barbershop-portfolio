import { publicSlots } from "../../../../features/booking/public-slots";
import { bookingQueryDatabase } from "../../../../features/booking/database";

import { limitRequest } from "../../../../features/security/rate-limit";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return publicSlots(request, bookingQueryDatabase, () =>
    limitRequest("booking-slots", request.headers),
  );
}
