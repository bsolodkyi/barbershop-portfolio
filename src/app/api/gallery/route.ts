import { purgePublicPages } from "../../../features/public-site/purge-worker-cache";
import { isStaffRequestOrigin } from "../../../features/admin/auth";
import { revalidatePath } from "next/cache";
import { getStaffAccess } from "../../../features/admin/access";
import { bookingDatabase } from "../../../features/booking/database";
import { decodePhoto } from "../../../lib/image-upload";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if ((await getStaffAccess())?.role !== "ADMIN") {
    return Response.json(
      { error: "Керування галереєю доступне адміністратору." },
      { status: 403 },
    );
  }
  if (!isStaffRequestOrigin(request)) {
    return new Response(null, { status: 403 });
  }
  const photo = await decodePhoto(request, { width: 1600, height: 1200 });
  if (photo instanceof Response) return photo;
  const created = await bookingDatabase().galleryPhoto.create({
    data: photo,
    select: { id: true },
  });
  await purgePublicPages();
  revalidatePath("/");
  return Response.json(created, { status: 201 });
}
