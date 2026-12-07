"use server";

import { purgePublicPages } from "../../../../features/public-site/purge-worker-cache";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "../../../../features/admin/access";
import type { FormResult } from "../../../../features/admin/form";
import { bookingDatabase } from "../../../../features/booking/database";
import { publicIndexingSettingsId } from "../../../../features/public-site/indexing";
import {
  publicPaths,
  type PublicPath,
} from "../../../../features/public-site/seo";

const fields = z.object({
  title: z
    .string()
    .trim()
    .max(100)
    .transform((value) => value || null),
  description: z
    .string()
    .trim()
    .max(250)
    .transform((value) => value || null),
});

export async function savePageSeo(
  path: PublicPath,
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  if (!publicPaths.includes(path)) return { error: "Сторінку не знайдено." };
  const parsed = fields.safeParse({
    title: form.get("title"),
    description: form.get("description"),
  });
  if (!parsed.success) return { error: "Перевірте довжину заголовка й опису." };
  const data = parsed.data;
  await bookingDatabase().publicPageSeo.upsert({
    where: { path },
    create: { path, ...data },
    update: data,
  });
  await purgePublicPages();
  revalidatePath(path);
  revalidatePath("/admin/seo");
  return { message: "SEO налаштування збережено." };
}

export async function saveIndexingPreference(
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const enabled = form.get("indexing") === "on";
  await bookingDatabase().publicIndexingSetting.upsert({
    where: { id: publicIndexingSettingsId },
    create: { id: publicIndexingSettingsId, enabled },
    update: { enabled },
  });
  await purgePublicPages();
  revalidatePath("/", "layout");
  revalidatePath("/robots.txt");
  revalidatePath("/sitemap.xml");
  return { message: "Налаштування індексації збережено." };
}
