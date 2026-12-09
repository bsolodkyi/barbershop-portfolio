import { connection } from "next/server";
import { BookingForm } from "./booking-form";
import { BookingStart } from "./booking-start";
import { loadPublicBookingStart } from "../../../features/booking/public-booking-start";
import { configuredPublicMetadata } from "../../../features/public-site/page-seo";
import styles from "./booking-controls.module.css";

const staticPreview = process.env.CABINET_CLOUDFLARE_PREVIEW === "1";

export function generateMetadata() {
  return configuredPublicMetadata("/booking");
}

export default async function BookingPage({
  searchParams,
}: PageProps<"/booking">) {
  if (!staticPreview) await connection();
  const catalog = staticPreview
    ? null
    : await loadPublicBookingStart(await searchParams);

  return (
    <main className={`site-container ${styles.booking} min-w-0 space-y-6`}>
      <h1 className="site-heading">Онлайн-запис</h1>
      {staticPreview ? (
        <BookingStart />
      ) : catalog ? (
        <BookingForm
          key={`${catalog.serviceId}:${catalog.barberId}`}
          {...catalog}
        />
      ) : (
        <p>Наразі онлайн-запис недоступний.</p>
      )}
    </main>
  );
}
