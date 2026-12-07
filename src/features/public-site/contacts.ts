import type { Prisma } from "../../generated/booking/client";
import { bookingQueryDatabase } from "../booking/database";
import { business } from "./business";
import { cachePublicData } from "./content-cache";

export const publicContactsId = 1;

const defaultContacts = {
  addressLabel: business.address.label,
  mapUrl: business.address.mapUrl,
  phoneLabel: business.phone.label,
  phoneUrl: business.phone.url,
  hoursLabel: `Щодня з ${business.hours.opens} до ${business.hours.closes}`,
  instagramLabel: business.instagram.handle,
  instagramUrl: business.instagram.url,
};

export async function readPublicContacts(
  db: Pick<Prisma.TransactionClient, "publicContacts">,
) {
  return (
    (await db.publicContacts.findUnique({
      where: { id: publicContactsId },
    })) ?? defaultContacts
  );
}

export const getPublicContacts = cachePublicData(async () =>
  process.env.DATABASE_URL
    ? readPublicContacts(bookingQueryDatabase())
    : defaultContacts,
);
