"use server";

import { purgePublicPages } from "../../../../features/public-site/purge-worker-cache";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "../../../../features/admin/access";
import type { FormResult } from "../../../../features/admin/form";
import { bookingContact } from "../../../../features/booking/contact";
import { bookingDatabase } from "../../../../features/booking/database";
import { publicContactsId } from "../../../../features/public-site/contacts";

const link = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }));
const contacts = z.object({
  addressLabel: z.string().trim().min(1).max(300),
  mapUrl: link,
  phoneLabel: z.string().trim().min(1).max(40),
  hoursLabel: z.string().trim().min(1).max(300),
  instagramLabel: z.string().trim().min(1).max(100),
  instagramUrl: link,
});
const fields = contacts.keyof().options;

export async function saveContacts(
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  await requireAdmin();
  const parsed = contacts.safeParse(
    Object.fromEntries(fields.map((field) => [field, form.get(field)])),
  );
  if (!parsed.success)
    return {
      error:
        "Заповніть усі поля. Посилання мають починатися з https:// або http://.",
    };

  const phone = bookingContact.shape.phone.safeParse(parsed.data.phoneLabel);
  if (!phone.success)
    return { error: "Перевірте номер телефону. Приклад: 0(73) 774 36 36." };

  const data = { ...parsed.data, phoneUrl: `tel:${phone.data}` };
  await bookingDatabase().publicContacts.upsert({
    where: { id: publicContactsId },
    create: { id: publicContactsId, ...data },
    update: data,
  });
  await purgePublicPages();
  revalidatePath("/", "layout");
  revalidatePath("/admin/contacts");
  return { message: "Контакти збережено." };
}
