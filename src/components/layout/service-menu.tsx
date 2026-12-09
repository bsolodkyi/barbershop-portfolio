import { BookingStartLink } from "./booking-start-link";
import { PublicPageLink } from "./public-page-link";
import {
  formatServicePrice,
  serviceDetailsPath,
  type getPublicServices,
} from "../../features/booking/public-catalog";

type Services = Awaited<ReturnType<typeof getPublicServices>>;

export function ServiceMenu({
  services,
  descriptions = false,
  previewCount = services.length,
}: {
  services: Services;
  descriptions?: boolean;
  previewCount?: number;
}) {
  if (!services.length) return <p>Зараз немає доступних послуг.</p>;

  return (
    <ul className="service-menu" aria-label="Доступні послуги">
      {services.map((service, index) => {
        const details = descriptions && serviceDetailsPath(service);
        const entry = (
          <>
            <span className="service-menu__copy">
              <span className="service-menu__name">{service.name}</span>
              <span className="service-menu__duration">
                {service.durationLabel}
              </span>
              {descriptions && service.description && (
                <span className="service-menu__description">
                  {service.description}
                </span>
              )}
            </span>
            <span className="service-menu__price">
              {formatServicePrice(service.priceMinor, service.currency)}
            </span>
          </>
        );
        return (
          <li
            key={service.id}
            className={
              index >= previewCount ? "service-menu__extra" : undefined
            }
          >
            {details ? (
              <PublicPageLink className="service-menu__entry" href={details}>
                {entry}
              </PublicPageLink>
            ) : (
              <BookingStartLink
                className="service-menu__entry"
                href={`/booking?serviceId=${service.id}`}
              >
                {entry}
              </BookingStartLink>
            )}
          </li>
        );
      })}
    </ul>
  );
}
