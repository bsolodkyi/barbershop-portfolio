import { publicPagePaths, publicPagesCacheTag } from "./worker-cache.mjs";

type CacheContext = {
  waitUntil: (task: Promise<void>) => void;
  exports?: { default?: { fetch: (request: Request) => Promise<Response> } };
  cache?: { purge: (input: { tags: string[] }) => Promise<unknown> };
};

export async function purgePublicPages() {
  if (process.env.CABINET_CLOUDFLARE_WORKERS !== "1") return;

  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { ctx } = getCloudflareContext<
      Record<string, unknown>,
      CacheContext
    >();
    if (!ctx.cache) return;
    await ctx.cache.purge({ tags: [publicPagesCacheTag] });

    const worker = ctx.exports?.default;
    const authUrl = process.env.BOOKING_AUTH_URL;
    if (worker && authUrl) {
      ctx.waitUntil(
        Promise.allSettled(
          publicPagePaths.map(async (path) => {
            const request = new Request(new URL(path, authUrl), {
              headers: { Accept: "text/html" },
            });
            const response = await worker.fetch(request);
            // Worker-side caching completes when Cloudflare receives the full body.
            await response.arrayBuffer();
          }),
        ).then(() => {}),
      );
    }
  } catch {
    // The write has committed. The edge entry expires on its own if purge fails.
    console.warn("Could not purge the public page cache.");
  }
}
