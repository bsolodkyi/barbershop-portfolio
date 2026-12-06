import { after } from "next/server";
import { bookingDatabase } from "../booking/database";
import { googleCalendarEnabled } from "./google";
import { deliverCalendarChanges } from "./sync";

export function scheduleCalendarDelivery(appointmentId: number) {
  if (!googleCalendarEnabled()) return;
  after(async () => {
    try {
      await deliverCalendarChanges(bookingDatabase(), appointmentId);
    } catch {
      console.error(
        "Calendar delivery could not run. Pending changes will be retried.",
      );
    }
  });
}
