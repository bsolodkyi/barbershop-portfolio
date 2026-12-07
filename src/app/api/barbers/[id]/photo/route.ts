import { purgePublicPages } from "../../../../../features/public-site/purge-worker-cache";
import { isStaffRequestOrigin } from "../../../../../features/admin/auth";
import { decodePhoto } from "../../../../../lib/image-upload";
import { webpResponse } from "../../../../../lib/photos";
import {
  canManageBarberPhoto,
  getStaffAccess,
} from "../../../../../features/admin/access";
import { barberThumbnailWidths } from "../../../../../features/booking/barber-photo";
import { bookingId } from "../../../../../features/booking/id";
import { bookingDatabase } from "../../../../../features/booking/database";
import { getBarberPhoto } from "../../../../../features/booking/photo-reads";
import { getBarberThumbnail } from "../../../../../features/booking/photo-thumbnails";

export const runtime = "nodejs";

type Context = RouteContext<"/api/barbers/[id]/photo">;

async function getBarberId(context: Context) {
  return bookingId.safeParse((await context.params).id).data;
}

export async function GET(request: Request, context: Context) {
  const id = await getBarberId(context);
  if (!id || !process.env.DATABASE_URL)
    return new Response(null, { status: 404 });
  const { searchParams } = new URL(request.url);
  const preview = searchParams.get("preview") === "1";
  if (preview && !canManageBarberPhoto(await getStaffAccess(), id)) {
    return new Response(null, { status: 404 });
  }

  const rawWidth = searchParams.get("w");
  const width = barberThumbnailWidths.find(
    (value) => String(value) === rawWidth,
  );
  if (rawWidth !== null && (width === undefined || preview))
    return new Response(null, { status: 400 });
  const bytes = width
    ? await getBarberThumbnail(id, width)
    : (await getBarberPhoto(id, preview))?.bytes;
  if (!bytes) return new Response(null, { status: 404 });

  return webpResponse(bytes, {
    preview,
    maxAge: searchParams.has("v") ? 60 : 0,
  });
}

export async function PUT(request: Request, context: Context) {
  const id = await getBarberId(context);
  if (!id || !canManageBarberPhoto(await getStaffAccess(), id)) {
    return Response.json(
      { error: "Профіль майстра недоступний." },
      { status: 404 },
    );
  }
  if (!isStaffRequestOrigin(request)) {
    return new Response(null, { status: 403 });
  }
  const db = bookingDatabase();
  if (!(await db.barber.findUnique({ where: { id }, select: { id: true } }))) {
    return Response.json({ error: "Майстра не знайдено." }, { status: 404 });
  }
  const photo = await decodePhoto(request, { width: 800, height: 1000 });
  if (photo instanceof Response) return photo;
  const { bytes } = photo;

  await db.barberPhoto.upsert({
    where: { barberId: id },
    create: { barberId: id, bytes },
    update: { bytes },
  });
  await purgePublicPages();
  return new Response(null, { status: 204 });
}

export async function DELETE(request: Request, context: Context) {
  const id = await getBarberId(context);
  if (!id || !canManageBarberPhoto(await getStaffAccess(), id)) {
    return Response.json(
      { error: "Профіль майстра недоступний." },
      { status: 404 },
    );
  }
  if (!isStaffRequestOrigin(request)) {
    return new Response(null, { status: 403 });
  }
  await bookingDatabase().barberPhoto.deleteMany({ where: { barberId: id } });
  await purgePublicPages();
  return new Response(null, { status: 204 });
}
