import { describe, expect, it, vi } from "vitest";
import {
  applyWorkerCachePolicy,
  publicPagesCacheTag,
} from "./worker-cache.mjs";

const origin = "https://cabinet74.example";

function policy(path: string, init?: RequestInit, responseInit?: ResponseInit) {
  const request = new Request(origin + path, init);
  const response = new Response(null, {
    headers: {
      "Content-Type": "text/html",
      "Cache-Control": "private, no-store",
    },
    ...responseInit,
  });
  return applyWorkerCachePolicy(request, response, Date.now());
}

describe("public page edge cache", () => {
  it("caches public HTML at the edge while preserving browser cache controls", () => {
    const { headers } = policy("/services/12");
    expect(headers.get("Cloudflare-CDN-Cache-Control")).toBe(
      "public, s-maxage=60",
    );
    expect(headers.get("Cache-Control")).toBe("private, no-store");
    expect(headers.get("Cache-Tag")).toBe(publicPagesCacheTag);
    expect(headers.get("Vary")).toContain("RSC");
    expect(headers.get("Vary")).toContain("Cookie");
  });

  it.each([
    ["/admin", undefined],
    ["/review/private-link", undefined],
    ["/api/booking/slots", undefined],
    ["/booking?barberId=1", undefined],
    ["/", { method: "POST" }],
    ["/", { headers: { RSC: "1" } }],
    ["/", { headers: { Cookie: "staff=session" } }],
    ["/", { headers: { Authorization: "Bearer session" } }],
  ] as const)("keeps %s out of the edge cache (%j)", (path, init) => {
    expect(policy(path, init).headers.get("Cloudflare-CDN-Cache-Control")).toBe(
      "no-store",
    );
  });

  it("keeps errors, cookie-setting responses and non-HTML out of the cache", () => {
    for (const init of [
      { status: 404 },
      { headers: { "Content-Type": "application/json" } },
      {
        headers: { "Content-Type": "text/html", "Set-Cookie": "session=value" },
      },
    ] as ResponseInit[]) {
      expect(
        policy("/", undefined, init).headers.get(
          "Cloudflare-CDN-Cache-Control",
        ),
      ).toBe("no-store");
    }
  });

  it("does not cache a booking form rendered across the minute boundary", () => {
    const receivedAt = Date.parse("2026-12-07T21:59:58.000Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(receivedAt + 500);
    const request = new Request(origin + "/booking");
    const response = () =>
      new Response(null, { headers: { "Content-Type": "text/html" } });
    try {
      expect(
        applyWorkerCachePolicy(request, response(), receivedAt).headers.get(
          "Cloudflare-CDN-Cache-Control",
        ),
      ).toBe("public, s-maxage=1");

      clock.mockReturnValue(receivedAt + 2500);
      expect(
        applyWorkerCachePolicy(request, response(), receivedAt).headers.get(
          "Cloudflare-CDN-Cache-Control",
        ),
      ).toBe("no-store");
    } finally {
      clock.mockRestore();
    }
  });
});
