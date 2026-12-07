"use server";

import { purgePublicPages } from "../public-site/purge-worker-cache";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ReviewStatus } from "../../generated/booking/client";
import { requireAdmin } from "../admin/access";
import type { FormResult } from "../admin/form";
import { bookingDatabase } from "../booking/database";

const decision = z.enum(["APPROVED", "REJECTED"]);

export async function moderateReview(
  id: number,
  previous: ReviewStatus,
  _: FormResult,
  form: FormData,
) {
  await requireAdmin();
  const status = decision.safeParse(form.get("status"));
  if (!status.success || status.data === previous)
    return { error: "Обери доступну дію." };
  const { count } = await bookingDatabase().review.updateMany({
    where: { id, status: previous },
    data: { status: status.data },
  });
  if (!count) return { error: "Статус відгуку змінився. Онови сторінку." };
  await purgePublicPages();
  revalidatePath("/admin/reviews");
  revalidatePath("/");
  revalidatePath("/reviews");
  return { message: "Рішення збережено." };
}
