"use server";

import { purgePublicPages } from "../../../../features/public-site/purge-worker-cache";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "../../../../features/admin/access";
import type { FormResult } from "../../../../features/admin/form";
import { bookingDatabase } from "../../../../features/booking/database";

export async function saveGalleryDescription(
  id: number,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const description = z
    .string()
    .trim()
    .max(200)
    .safeParse(form.get("description"));
  if (!description.success)
    return { error: "Опис має містити не більше 200 символів." };

  const saved = await bookingDatabase().galleryPhoto.updateMany({
    where: { id },
    data: { description: description.data },
  });
  if (!saved.count) return { error: "Фото вже видалено." };
  await purgePublicPages();
  revalidatePath("/");
  revalidatePath("/admin/gallery");
  return { message: "Опис збережено." };
}
