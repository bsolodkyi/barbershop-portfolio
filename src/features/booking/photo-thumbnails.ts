import { bookingQueryDatabase } from "./database";
import type { BarberThumbnailWidth } from "./barber-photo";
import {
  getBarberPhoto,
  getGalleryPhotoBytes,
  readPhotoRows,
} from "./photo-reads";
import type { GalleryThumbnailWidth } from "../../lib/photos";

const thumbnailQuality = 68;

async function resizeThumbnail(
  bytes: Uint8Array,
  width: GalleryThumbnailWidth | BarberThumbnailWidth,
) {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { IMAGES } = getCloudflareContext().env;
    if (!IMAGES) throw new Error("Image processing is unavailable.");
    const image = await IMAGES.input(new Blob([new Uint8Array(bytes)]).stream())
      .transform({ width, fit: "scale-down", anim: false })
      .output({ format: "image/webp", quality: thumbnailQuality });
    const response = image.response();
    if (!response.ok) throw new Error("Image transform failed.");
    return new Uint8Array(await response.arrayBuffer());
  }

  const { default: sharp } = await import("sharp");
  return sharp(bytes)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: thumbnailQuality })
    .toBuffer();
}

export async function getGalleryThumbnail(
  id: number,
  width: GalleryThumbnailWidth,
) {
  const [saved] = await readPhotoRows<{ bytes: Uint8Array }>`
    SELECT bytes FROM gallery_photo_thumbnails WHERE photo_id = ${id} AND width = ${width}
  `;
  if (saved) return saved.bytes;

  const original = await getGalleryPhotoBytes(id);
  if (!original) return null;

  let thumbnail: Uint8Array;
  try {
    thumbnail = await resizeThumbnail(original, width);
  } catch {
    // A temporary transform failure should leave the gallery usable.
    return original;
  }

  await bookingQueryDatabase().$executeRaw`
    INSERT INTO gallery_photo_thumbnails (photo_id, width, bytes)
    SELECT id, ${width}::integer, ${thumbnail} FROM gallery_photos WHERE id = ${id} FOR KEY SHARE
    ON CONFLICT (photo_id, width) DO NOTHING
  `;
  return thumbnail;
}

export async function getBarberThumbnail(
  id: number,
  width: BarberThumbnailWidth,
) {
  const [saved] = await readPhotoRows<{ bytes: Uint8Array }>`
    SELECT thumb.bytes
    FROM barber_photo_thumbnails thumb
    JOIN barber_photos photo USING (barber_id)
    JOIN barbers barber ON barber.id = photo.barber_id
    JOIN locations location ON location.id = barber.location_id
    WHERE thumb.barber_id = ${id} AND thumb.width = ${width}
      AND thumb.source_at = photo.updated_at AND barber.active AND location.active
  `;
  if (saved) return saved.bytes;

  const source = await getBarberPhoto(id, false);
  if (!source) return null;
  let thumbnail: Uint8Array;
  try {
    thumbnail = await resizeThumbnail(source.bytes, width);
  } catch {
    return source.bytes;
  }

  await bookingQueryDatabase().$executeRaw`
    INSERT INTO barber_photo_thumbnails (barber_id, width, source_at, bytes)
    SELECT barber_id, ${width}::integer, updated_at, ${thumbnail} FROM barber_photos
    WHERE barber_id = ${id} AND updated_at = ${source.updatedAt} FOR KEY SHARE
    ON CONFLICT (barber_id, width) DO UPDATE SET source_at = EXCLUDED.source_at, bytes = EXCLUDED.bytes
    WHERE barber_photo_thumbnails.source_at < EXCLUDED.source_at
  `;
  return thumbnail;
}
