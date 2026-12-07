export const publicPagesCacheTag = "cabinet74-public-pages";

export const publicPagePaths = [
  "/",
  "/services",
  "/barbers",
  "/reviews",
  "/booking",
];
const publicPages = new Set(publicPagePaths);
const bypassHeaders = [
  "Cookie",
  "Authorization",
  "RSC",
  "Next-Action",
  "Next-Router-State-Tree",
  "Next-Router-Prefetch",
  "Next-Router-Segment-Prefetch",
  "Next-Url",
];

/** @param {Request} request @param {Response} response @param {number} receivedAt */
export function applyWorkerCachePolicy(request, response, receivedAt) {
  const { pathname, search } = new URL(request.url);
  const headers = new Headers(response.headers);
  const isPublicPage =
    publicPages.has(pathname) || /^\/services\/[1-9]\d{0,9}$/.test(pathname);
  // The booking calendar's first date changes at the location's midnight.
  // Expiring at the next minute boundary also covers month and date rollovers.
  const ttl =
    pathname === "/booking"
      ? Math.floor(
          ((Math.floor(receivedAt / 60_000) + 1) * 60_000 - Date.now()) / 1_000,
        )
      : 300;

  if (
    request.method === "GET" &&
    isPublicPage &&
    !search &&
    ttl > 0 &&
    !bypassHeaders.some((name) => request.headers.has(name)) &&
    response.status === 200 &&
    !headers.has("Set-Cookie") &&
    headers.get("Content-Type")?.startsWith("text/html")
  ) {
    headers.set(
      "Cloudflare-CDN-Cache-Control",
      pathname === "/booking"
        ? `public, s-maxage=${ttl}`
        : `public, max-age=${ttl}, stale-while-revalidate=60, stale-if-error=0`,
    );
    headers.set("Cache-Tag", publicPagesCacheTag);
    headers.append("Vary", ["Host", ...bypassHeaders].join(", "));
  } else {
    // Workers Cache otherwise applies heuristic freshness to responses without cache headers.
    headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
