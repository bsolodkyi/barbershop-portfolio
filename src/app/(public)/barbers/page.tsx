import { connection } from "next/server";
import { BarberCards } from "../../../components/layout/barber-cards";
import {
  getPublicBarbers,
  getPublicServices,
} from "../../../features/booking/public-catalog";
import { configuredPublicMetadata } from "../../../features/public-site/page-seo";

export function generateMetadata() {
  return configuredPublicMetadata("/barbers");
}

export default async function BarbersPage() {
  if (process.env.CABINET_STATIC_CATALOG !== "1") await connection();
  const [barbers, services] = await Promise.all([
    getPublicBarbers(),
    getPublicServices(),
  ]);

  return (
    <main className="site-container site-section">
      <h1 className="site-heading">Майстри</h1>
      <BarberCards
        barbers={barbers}
        serviceIds={services.map(({ id }) => id)}
      />
    </main>
  );
}
