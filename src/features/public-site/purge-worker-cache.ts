import { publicPagesCacheTag } from "./worker-cache.mjs";

type CacheContext = {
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
    await ctx.cache?.purge({ tags: [publicPagesCacheTag] });
  } catch {
    // The write has committed. The edge entry expires on its own if purge fails.
    console.warn("Could not purge the public page cache.");
  }
}
