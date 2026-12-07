import { neon } from "@neondatabase/serverless";
import { bookingDatabase } from "./database";

function photoQuery() {
  const { DATABASE_URL } = process.env;
  if (!DATABASE_URL) throw new Error("DATABASE_URL is required for photos.");

  // Each media request uses its own HTTP query without Prisma's shared batcher.
  return neon(DATABASE_URL);
}

export async function readPhotoRows<T>(
  query: TemplateStringsArray,
  ...parameters: number[]
): Promise<T[]> {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
    return (await photoQuery()(query, ...parameters)) as T[];
  }
  return bookingDatabase().$queryRaw<T[]>(query, ...parameters);
}

export async function getGalleryPhotoBytes(id: number) {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
    const sql = photoQuery();
    const [photo] =
      await sql`SELECT bytes FROM gallery_photos WHERE id = ${id}`;
    return (photo?.bytes as Uint8Array | undefined) ?? null;
  }

  const photo = await bookingDatabase().galleryPhoto.findUnique({
    where: { id },
    select: { bytes: true },
  });
  return photo?.bytes ?? null;
}

export async function getBarberPhoto(id: number, preview: boolean) {
  if (process.env.CABINET_CLOUDFLARE_WORKERS === "1") {
    const sql = photoQuery();
    const [photo] = await sql`
      SELECT photo.bytes, photo.updated_at AS "updatedAt"
      FROM barber_photos photo
      JOIN barbers barber ON barber.id = photo.barber_id
      JOIN locations location ON location.id = barber.location_id
      WHERE photo.barber_id = ${id}
        AND (${preview} OR (barber.active AND location.active))
    `;
    return (
      (photo as { bytes: Uint8Array; updatedAt: Date } | undefined) ?? null
    );
  }

  const photo = await bookingDatabase().barberPhoto.findUnique({
    where: {
      barberId: id,
      ...(!preview && { barber: { active: true, location: { active: true } } }),
    },
    select: { bytes: true, updatedAt: true },
  });
  return photo;
}
