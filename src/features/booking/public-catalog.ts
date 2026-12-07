import { cachePublicData } from "../public-site/content-cache";
import { bookingQueryDatabase } from "./database";
import { formatDuration } from "./duration";

const publicBarber = { active: true, location: { active: true } };

export const getPublicServices = cachePublicData(async () => {
  if (!process.env.DATABASE_URL) return [];

  const db = bookingQueryDatabase();
  const [barberCount, services] = await Promise.all([
    db.barber.count({ where: publicBarber }),
    db.service.findMany({
      where: { active: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        durationMinutes: true,
        priceMinor: true,
        currency: true,
        barberDurations: {
          where: { barber: publicBarber },
          select: { durationMinutes: true, barberId: true },
        },
        excludedBarbers: {
          where: { barber: publicBarber },
          select: { barberId: true },
        },
      },
    }),
  ]);
  return services.flatMap(
    ({ barberDurations, excludedBarbers, ...service }) => {
      const eligibleCount = barberCount - excludedBarbers.length;
      if (barberCount && !eligibleCount) return [];
      const excluded = new Set(excludedBarbers.map(({ barberId }) => barberId));
      const minutes = barberDurations
        .filter(({ barberId }) => !excluded.has(barberId))
        .map(({ durationMinutes }) => durationMinutes);
      if (!minutes.length || minutes.length < eligibleCount)
        minutes.push(service.durationMinutes);
      return {
        ...service,
        durationLabel: formatDuration(
          Math.min(...minutes),
          Math.max(...minutes),
        ),
      };
    },
  );
});

export function serviceDetailsPath(service: {
  id: number;
  description: string | null;
}) {
  return service.description?.trim()
    ? (`/services/${service.id}` as const)
    : null;
}

export const getPublicBarbers = cachePublicData(async () => {
  if (!process.env.DATABASE_URL) return [];

  return bookingQueryDatabase().barber.findMany({
    where: publicBarber,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      bio: true,
      disabledServices: { select: { serviceId: true } },
      photo: { select: { updatedAt: true } },
      locationId: true,
      location: { select: { name: true, timeZone: true } },
    },
  });
});

export function formatServicePrice(priceMinor: number, currency: string) {
  const formatter = new Intl.NumberFormat("uk-UA", {
    style: "currency",
    currency,
    trailingZeroDisplay: "stripIfInteger",
  });
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(priceMinor / 10 ** digits);
}
