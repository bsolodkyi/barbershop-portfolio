import { cache } from "react";
import { bookingQueryDatabase } from "../booking/database";
import { publicSiteConfig } from "./seo";

export const publicIndexingSettingsId = 1;

export async function getIndexingPreference() {
  if (!process.env.DATABASE_URL) return null;
  const setting = await bookingQueryDatabase().publicIndexingSetting.findUnique(
    {
      where: { id: publicIndexingSettingsId },
      select: { enabled: true },
    },
  );
  return setting?.enabled ?? null;
}

export const getPublicIndexingConfig = cache(async () => {
  const config = publicSiteConfig();
  if (!config.canIndex) return config;
  return publicSiteConfig(await getIndexingPreference());
});
