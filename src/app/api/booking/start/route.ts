import { bookingStartSelection } from "../../../../features/booking/booking-start-data";
import { loadPublicBookingStart } from "../../../../features/booking/public-booking-start";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    const catalog = await loadPublicBookingStart(
      bookingStartSelection(request),
    );
    return Response.json(catalog, { headers });
  } catch {
    return Response.json(null, { status: 503, headers });
  }
}
