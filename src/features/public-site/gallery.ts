import { bookingQueryDatabase } from "../booking/database";
import { cachePublicData } from "./content-cache";

export const getGalleryPhotos = cachePublicData(async () => {
  if (!process.env.DATABASE_URL) return [];
  return bookingQueryDatabase().galleryPhoto.findMany({
    orderBy: { id: "asc" },
    select: { id: true, description: true, width: true, height: true },
  });
});

export type GalleryPhoto = Awaited<ReturnType<typeof getGalleryPhotos>>[number];
