import { connection } from "next/server";
import { BookingStartLink } from "../../components/layout/booking-start-link";
import { PublicPageLink } from "../../components/layout/public-page-link";
import { BarberCards } from "../../components/layout/barber-cards";
import { HomeGallery } from "../../components/layout/home-gallery";
import { HorizontalRail } from "../../components/layout/horizontal-rail";
import { ReviewCards } from "../../components/layout/review-cards";
import { ServiceMenu } from "../../components/layout/service-menu";
import { ServiceMenuDisclosure } from "../../components/layout/service-menu-disclosure";
import {
  getPublicBarbers,
  getPublicServices,
} from "../../features/booking/public-catalog";
import { business } from "../../features/public-site/business";
import { getPublicContacts } from "../../features/public-site/contacts";
import { getGalleryPhotos } from "../../features/public-site/gallery";
import { localBusinessJsonLd } from "../../features/public-site/local-business";
import { configuredPublicMetadata } from "../../features/public-site/page-seo";
import { getPublicIndexingConfig } from "../../features/public-site/indexing";
import { getFeaturedReviews } from "../../features/reviews/public";

export function generateMetadata() {
  return configuredPublicMetadata("/");
}

const featuredNames = [
  "Стрижка",
  "Комплекс (стрижка + борода)",
  "Стрижка бороди",
  "Дитяча стрижка",
];

export default async function Home() {
  if (process.env.CABINET_STATIC_CATALOG !== "1") await connection();
  const [barbers, services, reviews, photos, contacts, indexing] =
    await Promise.all([
      getPublicBarbers(),
      getPublicServices(),
      getFeaturedReviews(),
      getGalleryPhotos(),
      getPublicContacts(),
      getPublicIndexingConfig(),
    ]);
  const featured = featuredNames.flatMap(
    (name) => services.find((service) => service.name === name) ?? [],
  );
  const orderedServices = [...new Set([...featured, ...services])];
  const previewCount = featuredNames.length;
  const { base, indexable } = indexing;
  return (
    <main>
      {base && indexable && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: localBusinessJsonLd(base, contacts, photos[0]?.id),
          }}
        />
      )}
      <section className="site-hero" aria-labelledby="site-title">
        {/* eslint-disable-next-line @next/next/no-img-element -- Responsive WebP assets are generated offline. */}
        <img
          className="site-hero__photo"
          src="/demo/barbershop-hero.webp"
          srcSet="/demo/barbershop-hero-640.webp 640w, /demo/barbershop-hero-1080.webp 1080w, /demo/barbershop-hero-1320.webp 1320w, /demo/barbershop-hero-1440.webp 1440w, /demo/barbershop-hero.webp 1774w"
          sizes="100vw"
          alt=""
          width={1774}
          height={887}
          loading="eager"
          fetchPriority="high"
        />
        <div className="site-container site-hero__content">
          <div>
            {/* eslint-disable-next-line @next/next/no-img-element -- This WebP emblem is already sized for the hero. */}
            <img
              className="site-hero__emblem"
              src="/brand/cabinet-74.webp"
              alt=""
              width={100}
              height={100}
            />
            <p className="site-kicker">Барбершоп · {business.city}</p>
            <h1 id="site-title" className="site-display">
              {business.name}
            </h1>
            <p className="site-hero__lead">Чоловічі та жіночі стрижки</p>
          </div>
          <div className="site-actions site-hero__actions">
            <BookingStartLink className="site-button">
              Записатися онлайн
            </BookingStartLink>
            <PublicPageLink
              className="site-hero__services site-text-link"
              href="#services"
            >
              Послуги та ціни
            </PublicPageLink>
          </div>
        </div>
      </section>

      <section
        id="services"
        className="site-price-section"
        aria-labelledby="home-services"
      >
        <div className="site-container site-section">
          <ServiceMenuDisclosure
            canExpand={orderedServices.length > previewCount}
          >
            <ServiceMenu
              services={orderedServices}
              previewCount={previewCount}
            />
          </ServiceMenuDisclosure>
        </div>
      </section>

      <div className="site-container">
        <section
          id="team"
          className="site-section site-team"
          aria-labelledby="home-team"
        >
          <h2 className="site-heading" id="home-team">
            Майстри
          </h2>
          <BarberCards
            barbers={barbers}
            serviceIds={services.map(({ id }) => id)}
            heading="h3"
            rail
          />
        </section>
        {photos.length > 0 && (
          <section
            id="gallery"
            className="site-section site-gallery"
            aria-labelledby="home-gallery"
          >
            <h2 className="site-heading" id="home-gallery">
              Галерея
            </h2>
            <HomeGallery photos={photos} />
          </section>
        )}
        <section className="site-section" aria-labelledby="home-reviews">
          <div className="site-section__heading">
            <h2 className="site-heading" id="home-reviews">
              Відгуки
            </h2>
            {reviews.length > 0 && (
              <PublicPageLink className="site-text-link" href="/reviews">
                Усі відгуки
              </PublicPageLink>
            )}
          </div>
          {reviews.length > 0 ? (
            <HorizontalRail
              label="Стрічка відгуків"
              previousLabel="Попередній відгук"
              nextLabel="Наступний відгук"
            >
              <ReviewCards reviews={reviews} rail />
            </HorizontalRail>
          ) : (
            <p className="site-muted">Опублікованих відгуків поки немає.</p>
          )}
        </section>
      </div>

      <section
        id="contacts"
        className="site-contact"
        aria-labelledby="home-contacts"
      >
        <div className="site-container site-contact__content">
          <div>
            <h2 className="site-heading" id="home-contacts">
              Контакти
            </h2>
            <address className="site-contact__details">
              <a className="site-text-link" href={contacts.mapUrl}>
                {contacts.addressLabel}
              </a>
              <a className="site-text-link" href={contacts.phoneUrl}>
                {contacts.phoneLabel}
              </a>
            </address>
            <p className="site-contact__hours">{contacts.hoursLabel}</p>
          </div>
          <div className="site-actions">
            <a
              className="site-button site-button--outline"
              href={contacts.instagramUrl}
            >
              Instagram {contacts.instagramLabel}
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
