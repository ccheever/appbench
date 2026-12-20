import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { startFixtureServer } from "./server";
import { generateEverCartCatalog, type SeasonFixtureConfig } from "./generators";

async function loadSeasonConfig(): Promise<SeasonFixtureConfig> {
  const raw = await Bun.file(resolve(import.meta.dir, "../../seasons/v2026.Q4.json")).json();
  return {
    seasonId: raw.seasonId,
    catalogSeed: raw.rotatedParameters.catalogSeed,
    fixedClockIso: raw.rotatedParameters.fixedClockIso,
    everCart: raw.rotatedParameters.everCart,
    pocketLaunch: raw.rotatedParameters.pocketLaunch,
  };
}

describe("fixture-server determinism and request audit", () => {
  test("EverCart catalog generation is 100% deterministic across calls", async () => {
    const cfg = await loadSeasonConfig();
    const first = generateEverCartCatalog(cfg);
    const second = generateEverCartCatalog(cfg);
    expect(first.length).toBe(500);
    expect(first).toEqual(second);
    expect(first[0]?.id).toBe("prod_0001");
    expect(first[499]?.id).toBe("prod_0500");
  });

  test("serves PocketLaunch, EverCart, BMP/SVG assets, ETag 304, and audits per run nonce", async () => {
    const cfg = await loadSeasonConfig();
    const handle = startFixtureServer({ port: 0, seasonConfig: cfg, defaultProfile: "none" });
    try {
      const nonce = "test-run-nonce-001";
      const headers = { "x-appbench-run-nonce": nonce };

      const statusRes = await fetch(`${handle.baseUrl}/api/v1/pocket/status`, { headers });
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { items: unknown[] };
      expect(statusJson.items.length).toBe(cfg.pocketLaunch.statusItemsCount);

      const pageRes = await fetch(
        `${handle.baseUrl}/api/v1/evercart/products?category=Audio&limit=20&offset=0`,
        { headers },
      );
      expect(pageRes.status).toBe(200);
      const pageJson = (await pageRes.json()) as { items: Array<{ category: string }> };
      expect(pageJson.items.length).toBe(20);
      expect(pageJson.items.every((p) => p.category === "Audio")).toBe(true);

      const bmpRes = await fetch(`${handle.baseUrl}/assets/product/prod_0001/main.bmp?size=128`, {
        headers,
      });
      expect(bmpRes.status).toBe(200);
      expect(bmpRes.headers.get("content-type")).toBe("image/bmp");
      const etag = bmpRes.headers.get("etag");
      expect(etag).toBeTruthy();
      const bmpBytes = new Uint8Array(await bmpRes.arrayBuffer());
      expect(bmpBytes[0]).toBe(0x42); // 'B'
      expect(bmpBytes[1]).toBe(0x4d); // 'M'

      const notModRes = await fetch(`${handle.baseUrl}/assets/product/prod_0001/main.bmp?size=128`, {
        headers: { ...headers, "if-none-match": etag! },
      });
      expect(notModRes.status).toBe(304);

      const checkoutRes = await fetch(`${handle.baseUrl}/api/v1/evercart/checkout`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          items: [{ productId: "prod_0001", quantity: 2 }],
          promoCode: cfg.everCart.discountCode,
        }),
      });
      expect(checkoutRes.status).toBe(200);
      const checkoutJson = (await checkoutRes.json()) as { promoApplied: boolean; totalCents: number };
      expect(checkoutJson.promoApplied).toBe(true);
      expect(checkoutJson.totalCents).toBeGreaterThan(0);

      const audit = handle.getAuditLog(nonce);
      expect(audit.length).toBe(5);
      expect(audit.map((a) => a.path)).toEqual([
        "/api/v1/pocket/status",
        "/api/v1/evercart/products",
        "/assets/product/prod_0001/main.bmp",
        "/assets/product/prod_0001/main.bmp",
        "/api/v1/evercart/checkout",
      ]);
    } finally {
      handle.stop();
    }
  });
});
