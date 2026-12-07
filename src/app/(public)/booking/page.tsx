import {
  bookingDateRange,
  getWorkingDates,
} from "../../../features/booking/availability";
import { bookingQueryDatabase } from "../../../features/booking/database";
import {
  getPublicBarbers,
  getPublicServices,
} from "../../../features/booking/public-catalog";
import { BookingForm } from "./booking-form";
import { configuredPublicMetadata } from "../../../features/public-site/page-seo";
import { getPublicContacts } from "../../../features/public-site/contacts";
import { getBrevoConfig } from "../../../features/booking-email/brevo";
import styles from "./booking-controls.module.css";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return configuredPublicMetadata("/booking");
}

async function loadCatalog(selection: {
  serviceId?: string | string[];
  barberId?: string | string[];
}) {
  if (!process.env.DATABASE_URL) return null;

  const [services, barbers] = await Promise.all([
    getPublicServices(),
    getPublicBarbers(),
  ]);
  if (services.length === 0) return null;

  const bookableBarbers = barbers
    .map(({ disabledServices, ...barber }) => {
      const excluded = new Set(
        disabledServices.map(({ serviceId }) => serviceId),
      );
      return {
        ...barber,
        services: services
          .filter(({ id }) => !excluded.has(id))
          .map(({ id, name }) => ({ id, name })),
      };
    })
    .filter(({ services }) => services.length > 0);
  const offersRequested = ({ services }: (typeof bookableBarbers)[number]) =>
    services.some(({ id }) => String(id) === selection.serviceId);
  const barber =
    bookableBarbers.find(({ id }) => String(id) === selection.barberId) ??
    bookableBarbers.find(offersRequested) ??
    bookableBarbers[0];
  if (!barber) return null;

  const { location, locationId } = barber;
  const localBarbers = bookableBarbers
    .filter((candidate) => candidate.locationId === locationId)
    .map(({ id, name, services }) => ({ id, name, services }));
  const range = bookingDateRange(new Date(), location.timeZone);
  const workingDates = await getWorkingDates(
    bookingQueryDatabase(),
    localBarbers.map(({ id }) => id),
    location.timeZone,
    range,
  );
  return {
    location: {
      ...location,
      id: locationId,
      barbers: localBarbers.map((barber) => ({
        ...barber,
        workingDates: workingDates.get(barber.id) ?? [],
      })),
    },
    serviceId:
      barber.services.find(({ id }) => String(id) === selection.serviceId)
        ?.id ?? barber.services[0].id,
    barberId: barber.id,
    minDate: range.minDate.toString(),
    maxDate: range.maxDate.toString(),
  };
}

export default async function BookingPage({
  searchParams,
}: PageProps<"/booking">) {
  const [catalog, { addressLabel }] = await Promise.all([
    searchParams.then(loadCatalog),
    getPublicContacts(),
  ]);

  return (
    <main className={`site-container ${styles.booking} min-w-0 space-y-6`}>
      <h1 className="site-heading">Онлайн-запис</h1>
      {catalog ? (
        <BookingForm
          key={`${catalog.serviceId}:${catalog.barberId}`}
          confirmationEmailEnabled={Boolean(getBrevoConfig())}
          addressLabel={addressLabel}
          {...catalog}
        />
      ) : (
        <p>Наразі онлайн-запис недоступний.</p>
      )}
    </main>
  );
}
