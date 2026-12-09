import { connection } from "next/server";
import { ReviewCards } from "../../../components/layout/review-cards";
import { getPublicIndexingConfig } from "../../../features/public-site/indexing";
import { configuredPublicMetadata } from "../../../features/public-site/page-seo";
import { publicReviews } from "../../../features/reviews/public";

export async function generateMetadata() {
  const [metadata, { indexable }] = await Promise.all([
    configuredPublicMetadata("/reviews"),
    getPublicIndexingConfig(),
  ]);
  if (indexable && (await publicReviews()).length === 0) {
    metadata.robots = { index: false, follow: true };
  }
  return metadata;
}

export default async function ReviewsPage() {
  if (process.env.CABINET_STATIC_CATALOG !== "1") await connection();
  const reviews = await publicReviews();
  return (
    <main className="site-container site-section">
      <h1 className="site-heading">Відгуки клієнтів</h1>
      {reviews.length === 0 ? (
        <p>Опублікованих відгуків поки немає.</p>
      ) : (
        <ReviewCards reviews={reviews} />
      )}
    </main>
  );
}
