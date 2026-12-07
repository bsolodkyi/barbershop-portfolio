import { bookingQueryDatabase } from "../booking/database";
import { galleryPhotoUrl } from "../../lib/photos";
import { getGalleryPhotos } from "./gallery";
import { getPublicIndexingConfig } from "./indexing";
import { publicMetadata, publicSiteConfig, type PublicPath } from "./seo";

export async function configuredPublicMetadata(path: PublicPath) {
  if (!process.env.DATABASE_URL) return publicMetadata(path);
  const { base } = publicSiteConfig();
  const [custom, photos, config] = await Promise.all([
    bookingQueryDatabase().publicPageSeo.findUnique({ where: { path } }),
    base ? getGalleryPhotos() : [],
    getPublicIndexingConfig(),
  ]);
  const photo = photos[0];
  return publicMetadata(
    path,
    custom,
    photo && {
      url: galleryPhotoUrl(photo.id),
      width: photo.width,
      height: photo.height,
      alt: photo.description || undefined,
    },
    config,
  );
}
