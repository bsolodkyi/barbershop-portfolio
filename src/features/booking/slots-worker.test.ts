import { describe, expect, it, vi } from "vitest";

const edgeSlots = vi.hoisted(() => vi.fn());
vi.mock("./edge-slots.ts", () => ({ edgeSlots }));

import slotsWorker from "../../../slots-worker.mjs";

describe("slots Worker", () => {
  it("passes trusted configuration to the availability handler", async () => {
    edgeSlots.mockResolvedValue(new Response('{"slots":[]}', { status: 200 }));
    const response = await slotsWorker.fetch(
      new Request("https://slots.internal/", {
        method: "POST",
        body: JSON.stringify({
          url: "https://example.test/api/booking/slots?date=2026-12-10",
          ip: "192.0.2.5",
          databaseUrl: "postgresql://example.test/demo",
          secret: "test-secret",
          calendar: { GOOGLE_CALENDAR_IDS: '{"1":"calendar"}' },
        }),
      }),
    );
    expect(response.status).toBe(200);
    const [request, databaseUrl, secret, calendar] = edgeSlots.mock.calls[0];
    expect(request.url).toContain("/api/booking/slots?");
    expect(request.headers.get("cf-connecting-ip")).toBe("192.0.2.5");
    expect(databaseUrl).toBe("postgresql://example.test/demo");
    expect(secret).toBe("test-secret");
    expect(calendar.GOOGLE_CALENDAR_IDS).toBe('{"1":"calendar"}');
  });

  it("rejects direct GET requests", async () => {
    const response = await slotsWorker.fetch(
      new Request("https://slots.internal/"),
    );
    expect(response.status).toBe(405);
  });
});
