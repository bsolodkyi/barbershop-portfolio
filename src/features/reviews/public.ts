import { bookingQueryDatabase } from "../booking/database";
import { cachePublicData } from "../public-site/content-cache";

const visible = { status: "APPROVED" } as const;

async function readPublicReviews(limit?: number) {
  if (!process.env.DATABASE_URL) return [];
  return bookingQueryDatabase().review.findMany({
    where: visible,
    take: limit,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      displayName: true,
      rating: true,
      body: true,
      appointment: { select: { service: { select: { name: true } } } },
    },
  });
}

export const publicReviews = cachePublicData(readPublicReviews);
export const getFeaturedReviews = cachePublicData(() => readPublicReviews(10));

export async function hasPublicReviews() {
  if (!process.env.DATABASE_URL) return false;
  return Boolean(
    await bookingQueryDatabase().review.findFirst({
      where: visible,
      select: { id: true },
    }),
  );
}
