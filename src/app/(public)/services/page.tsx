import { connection } from "next/server";
import { ServiceMenu } from "../../../components/layout/service-menu";
import { getPublicServices } from "../../../features/booking/public-catalog";
import { configuredPublicMetadata } from "../../../features/public-site/page-seo";

export function generateMetadata() {
  return configuredPublicMetadata("/services");
}

export default async function ServicesPage() {
  if (process.env.CABINET_STATIC_CATALOG !== "1") await connection();
  const services = await getPublicServices();

  return (
    <main className="site-price-section">
      <div className="site-container site-section">
        <h1 className="site-heading">Послуги та ціни</h1>
        <ServiceMenu services={services} descriptions />
      </div>
    </main>
  );
}
