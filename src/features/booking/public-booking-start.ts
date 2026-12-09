import { getBrevoConfig } from "../booking-email/brevo";
import { getPublicContacts } from "../public-site/contacts";
import { getWorkingDates } from "./availability";
import { bookingQueryDatabase } from "./database";
import { getPublicBarbers, getPublicServices } from "./public-catalog";

import {
  bookingStartData,
  type BookingStartSelection,
} from "./booking-start-data";

export async function loadPublicBookingStart(selection: BookingStartSelection) {
  if (!process.env.DATABASE_URL) return null;

  const [services, barbers, { addressLabel }] = await Promise.all([
    getPublicServices(),
    getPublicBarbers(),
    getPublicContacts(),
  ]);
  return bookingStartData({
    services,
    barbers,
    selection,
    addressLabel,
    confirmationEmailEnabled: Boolean(getBrevoConfig()),
    loadWorkingDates: (ids, timeZone, range) =>
      getWorkingDates(bookingQueryDatabase(), ids, timeZone, range),
  });
}
