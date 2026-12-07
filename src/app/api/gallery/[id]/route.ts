import { purgePublicPages } from "../../../../features/public-site/purge-worker-cache";
import { isStaffRequestOrigin } from "../../../../features/admin/auth";
import { revalidatePath } from "next/cache";
import { getStaffAccess } from "../../../../features/admin/access";
import { bookingId } from "../../../../features/booking/availability";
import { bookingDatabase } from "../../../../features/booking/database";
import { getGalleryPhotoBytes } from "../../../../features/booking/photo-reads";
import { webpResponse } from "../../../../lib/photos";

type Context = RouteContext<"/api/gallery/[id]">;

export async function GET(_request: Request, { params }: Context) {
  const id = bookingId.safeParse((await params).id);
  if (!id.success || !process.env.DATABASE_URL)
    return new Response(null, { status: 404 });
  const bytes = await getGalleryPhotoBytes(id.data);
  return bytes
    ? webpResponse(bytes, { maxAge: 60 })
    : new Response(null, { status: 404 });
}

export async function DELETE(request: Request, { params }: Context) {
  if ((await getStaffAccess())?.role !== "ADMIN") {
    return Response.json(
      { error: "Керування галереєю доступне адміністратору." },
      { status: 403 },
    );
  }
  if (!isStaffRequestOrigin(request)) {
    return new Response(null, { status: 403 });
  }
  const id = bookingId.safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404 });
  await bookingDatabase().galleryPhoto.deleteMany({ where: { id: id.data } });
  await purgePublicPages();
  revalidatePath("/");
  return new Response(null, { status: 204 });
}
