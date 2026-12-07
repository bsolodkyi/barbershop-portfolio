import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import {
  formatServicePrice,
  getPublicBarbers,
  getPublicServices,
  serviceDetailsPath,
} from "../../../../features/booking/public-catalog";
import { business } from "../../../../features/public-site/business";
import { getPublicIndexingConfig } from "../../../../features/public-site/indexing";
import { buildPublicMetadata } from "../../../../features/public-site/seo";

export const dynamic = "force-dynamic";
type Props = PageProps<"/services/[id]">;

const serviceDetails = cache(async (id: string) => {
  const services = await getPublicServices();
  const service = services.find((service) => String(service.id) === id);
  const path = service && serviceDetailsPath(service);
  if (!service || !path || !service.description) notFound();
  return { service, path, description: service.description.trim() };
});

export async function generateMetadata({ params }: Props) {
  const [{ service, path, description }, config] = await Promise.all([
    serviceDetails((await params).id),
    getPublicIndexingConfig(),
  ]);
  return buildPublicMetadata(
    path,
    {
      title: `${service.name} у Харкові | ${business.name}`,
      description,
    },
    undefined,
    config,
  );
}

export default async function ServiceDetailsPage({ params }: Props) {
  const [{ service, description }, barbers] = await Promise.all([
    serviceDetails((await params).id),
    getPublicBarbers(),
  ]);
  const availableBarbers = barbers.filter(
    (barber) =>
      !barber.disabledServices.some(
        ({ serviceId }) => serviceId === service.id,
      ),
  );
  const bookingUrl = `/booking?serviceId=${service.id}`;

  return (
    <main className="site-price-section">
      <div className="site-container site-section">
        <Link
          prefetch={false}
          className="site-text-link inline-flex min-h-11 items-center"
          href="/services"
        >
          Усі послуги та ціни
        </Link>
        <h1 className="site-heading wrap-anywhere">{service.name}</h1>
        <p className="site-muted whitespace-pre-line wrap-anywhere">
          {description}
        </p>
        <dl className="grid grid-cols-2 gap-6">
          <div>
            <dt className="site-muted">Вартість</dt>
            <dd>{formatServicePrice(service.priceMinor, service.currency)}</dd>
          </div>
          <div>
            <dt className="site-muted">Тривалість</dt>
            <dd>{service.durationLabel}</dd>
          </div>
        </dl>
        {availableBarbers.length > 0 && (
          <>
            <Link prefetch={false} className="site-button" href={bookingUrl}>
              Записатися на послугу
            </Link>
            <section className="grid min-w-0 gap-1">
              <h2 className="text-xl">Майстри</h2>
              <ul className="flex flex-wrap gap-x-4">
                {availableBarbers.map(({ id, name }) => (
                  <li key={id}>
                    <Link
                      prefetch={false}
                      className="site-text-link inline-flex min-h-11 items-center wrap-anywhere"
                      href={`${bookingUrl}&barberId=${id}`}
                    >
                      {name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
