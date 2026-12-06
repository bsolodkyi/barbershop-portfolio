import { after } from "next/server";
import { bookingDatabase } from "../booking/database";
import { getBrevoConfig } from "./brevo";
import { deliverBookingEmails } from "./queue";

export function scheduleBookingEmails(appointmentId: number) {
  const config = getBrevoConfig();
  if (!config) return;
  after(async () => {
    try {
      await deliverBookingEmails(bookingDatabase(), config, appointmentId);
    } catch {
      console.error("Booking email delivery could not run.");
    }
  });
}
