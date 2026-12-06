import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "../../app/robots";
import { localBusinessJsonLd } from "./local-business";
import { buildPublicMetadata, publicMetadata, publicSiteConfig } from "./seo";

const base = new URL("https://cabinet.example.test");
const contacts = {
  addressLabel: "Харків, вул. Чернишевська, 74",
  mapUrl: "https://maps.example.test",
  phoneLabel: "0(73) 774 36 36",
  phoneUrl: "tel:+380737743636",
  hoursLabel: "Щодня з 09:30 до 20:30",
  instagramLabel: "@cabinet.74",
  instagramUrl: "https://www.instagram.com/cabinet.74/",
};

afterEach(() => vi.unstubAllEnvs());

describe("public site search metadata", () => {
  it("sets canonical and social URLs and applies only the provided override", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PUBLIC_SITE_URL", base.origin);
    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "true");
    const metadata = publicMetadata(
      "/services",
      { title: "Послуги в Харкові", description: null },
      { url: "/api/gallery/8", width: 800, height: 600 },
    );
    expect(metadata).toMatchObject({
      title: "Послуги в Харкові",
      description: expect.any(String),
      alternates: { canonical: `${base.origin}/services` },
      robots: { index: true, follow: true },
      openGraph: {
        title: "Послуги в Харкові",
        images: [{ url: new URL("/api/gallery/8", base) }],
      },
    });
  });

  it("keeps development and invalid canonical origins out of search results", () => {
    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "true");
    vi.stubEnv("PUBLIC_SITE_URL", base.origin);
    vi.stubEnv("NODE_ENV", "development");
    expect(publicSiteConfig().indexable).toBe(false);

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PUBLIC_SITE_URL", `${base.origin}/booking`);
    expect(publicSiteConfig()).toMatchObject({ base: null, indexable: false });
  });

  it("keeps the preview out of indexing and allows production crawlers to see noindex headers", async () => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PUBLIC_SITE_URL", base.origin);
    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "true");
    vi.stubEnv("CABINET_CLOUDFLARE_WORKERS", "1");
    vi.stubEnv("CABINET_CLOUDFLARE_PREVIEW", "1");
    expect(await robots()).toEqual({
      rules: { userAgent: "*", disallow: "/" },
    });
    expect(publicMetadata("/").robots).toEqual({ index: false, follow: false });

    vi.stubEnv("CABINET_CLOUDFLARE_PREVIEW", "0");
    expect(await robots()).toEqual({
      rules: { userAgent: "*", allow: "/" },
      sitemap: `${base.origin}/sitemap.xml`,
    });
    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "false");
    expect(await robots()).toEqual({ rules: { userAgent: "*", allow: "/" } });
    const metadata = buildPublicMetadata("/services/21", {
      title: "Стрижка у Харкові",
      description: "Опис послуги",
    });
    expect(metadata.alternates?.canonical).toBe(`${base.origin}/services/21`);
  });

  it("applies the saved indexing preference before the environment default", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PUBLIC_SITE_URL", base.origin);
    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "true");
    expect(publicSiteConfig(false).indexable).toBe(false);
    expect(
      publicMetadata("/", null, undefined, publicSiteConfig(false)).robots,
    ).toEqual({ index: false, follow: false });

    vi.stubEnv("PUBLIC_SITE_INDEXABLE", "false");
    expect(publicSiteConfig(true).indexable).toBe(true);
    vi.stubEnv("CABINET_CLOUDFLARE_PREVIEW", "1");
    expect(publicSiteConfig(true).indexable).toBe(false);
  });

  it("prevents contact copy from closing the JSON-LD script and omits unstructured hours", () => {
    const json = localBusinessJsonLd(
      base,
      {
        ...contacts,
        addressLabel: "Харків, вул. </script>",
        hoursLabel: "Різний графік у будні та вихідні",
      },
      8,
    );
    expect(json).not.toContain("<");
    const markup = JSON.parse(json);
    expect(markup).toMatchObject({
      "@type": "HairSalon",
      address: { addressLocality: "Харків", streetAddress: "вул. </script>" },
      telephone: "+380737743636",
      image: `${base.origin}/api/gallery/8`,
    });
    expect(markup).not.toHaveProperty("openingHoursSpecification");
    expect(JSON.parse(localBusinessJsonLd(base, contacts))).toMatchObject({
      openingHoursSpecification: { opens: "09:30", closes: "20:30" },
    });
  });
});
