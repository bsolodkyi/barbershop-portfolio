import { BookingStartLink } from "./booking-start-link";
import {
  barberPhotoUrl,
  barberThumbnailWidths,
} from "../../features/booking/barber-photo";
import type { getPublicBarbers } from "../../features/booking/public-catalog";
import { HorizontalRail } from "./horizontal-rail";
import { PublicPhoto } from "./public-photo";

type Barbers = Awaited<ReturnType<typeof getPublicBarbers>>;

export function BarberCards({
  barbers,
  serviceIds,
  heading: Heading = "h2",
  rail = false,
}: {
  barbers: Barbers;
  serviceIds: number[];
  heading?: "h2" | "h3";
  rail?: boolean;
}) {
  if (barbers.length === 0) return <p>Зараз немає доступних майстрів.</p>;

  const cards = (
    <ul
      className={
        rail ? "barber-cards barber-cards--rail" : "site-cards barber-cards"
      }
      aria-label="Доступні майстри"
    >
      {barbers.map((barber) => {
        const photo = barber.photo;
        const excluded = new Set(
          barber.disabledServices.map(({ serviceId }) => serviceId),
        );
        const bookable = serviceIds.some((id) => !excluded.has(id));
        return (
          <li key={barber.id} className="site-card barber-card">
            <div className="barber-card__profile">
              {photo && (
                <PublicPhoto
                  key={photo.updatedAt.getTime()}
                  src={barberPhotoUrl(
                    barber.id,
                    photo.updatedAt,
                    false,
                    barberThumbnailWidths[0],
                  )}
                  sources={barberThumbnailWidths.map((width) => ({
                    src: barberPhotoUrl(
                      barber.id,
                      photo.updatedAt,
                      false,
                      width,
                    ),
                    width,
                  }))}
                  sizes="(max-width: 296px) 68px, (max-width: 487px) 23vw, 112px"
                  alt={`Фото майстра ${barber.name}`}
                  width={112}
                  height={140}
                  className="barber-card__photo"
                />
              )}
              <div className="barber-card__body">
                <Heading id={`barber-name-${barber.id}`}>{barber.name}</Heading>
                {barber.bio && <p className="site-muted">{barber.bio}</p>}
              </div>
            </div>
            {bookable ? (
              <BookingStartLink
                className="site-text-link barber-card__booking"
                href={`/booking?barberId=${barber.id}`}
                aria-describedby={`barber-name-${barber.id}`}
              >
                Записатися до майстра <span aria-hidden="true">→</span>
              </BookingStartLink>
            ) : (
              <p className="site-muted barber-card__unavailable">
                Онлайн-запис недоступний
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );

  return rail ? (
    <HorizontalRail
      label="Стрічка майстрів"
      previousLabel="Попередній майстер"
      nextLabel="Наступний майстер"
    >
      {cards}
    </HorizontalRail>
  ) : (
    cards
  );
}
