/**
 * AppBench Deterministic Local Fixture Server
 *
 * Serves deterministic JSON APIs + versioned image assets, applies optional software
 * network-shaping profiles (lan-fast, lte-typical, 3g-degraded) for cross-platform
 * development consistency (physical hardware runs layer real OS/router tc netem shaping),
 * and records every incoming request into an auditable per-run ledger so Tier 3/4
 * anti-cheat audits can verify all required API calls & full-res asset fetches occurred.
 */

import {
  generateEverCartCatalog,
  generatePocketLaunchStatus,
  renderDeterministicProductBmp,
  renderDeterministicProductSvg,
  type ProductItem,
  type SeasonFixtureConfig,
} from "./generators";

export type NetworkProfileName = "none" | "lan-fast" | "lte-typical" | "3g-degraded";

export interface NetworkProfile {
  name: NetworkProfileName;
  rttMs: number;
  downMbps: number;
  jitterMs: number;
}

export const NETWORK_PROFILES: Record<NetworkProfileName, NetworkProfile> = {
  none: { name: "none", rttMs: 0, downMbps: 10000, jitterMs: 0 },
  "lan-fast": { name: "lan-fast", rttMs: 5, downMbps: 100, jitterMs: 0 },
  "lte-typical": { name: "lte-typical", rttMs: 55, downMbps: 15, jitterMs: 0 },
  "3g-degraded": { name: "3g-degraded", rttMs: 180, downMbps: 1.5, jitterMs: 0 },
};

export interface RequestAuditEntry {
  seq: number;
  timestampMs: number;
  runNonce: string | null;
  method: string;
  path: string;
  query: string;
  status: number;
  responseBytes: number;
  cacheControl: string;
  profile: NetworkProfileName;
  ifNoneMatch: string | null;
}

export interface FixtureServerOptions {
  port?: number;
  hostname?: string;
  seasonConfig: SeasonFixtureConfig;
  defaultProfile?: NetworkProfileName;
}

export interface FixtureServerHandle {
  server: ReturnType<typeof Bun.serve>;
  baseUrl: string;
  getAuditLog: (runNonce?: string) => RequestAuditEntry[];
  clearAuditLog: () => void;
  setProfile: (profile: NetworkProfileName) => void;
  stop: () => void;
}

async function applyNetworkShaping(profile: NetworkProfile, responseBytes: number): Promise<void> {
  if (profile.name === "none") return;
  const transferMs = (responseBytes * 8) / (profile.downMbps * 1_000_000) * 1000;
  const totalDelayMs = Math.round(profile.rttMs + transferMs);
  if (totalDelayMs > 0) {
    await Bun.sleep(totalDelayMs);
  }
}

export function startFixtureServer(options: FixtureServerOptions): FixtureServerHandle {
  const { seasonConfig } = options;
  let activeProfile: NetworkProfile = NETWORK_PROFILES[options.defaultProfile ?? "none"];

  const catalog = generateEverCartCatalog(seasonConfig);
  const productById = new Map<string, ProductItem>(catalog.map((p) => [p.id, p]));
  const pocketStatus = generatePocketLaunchStatus(seasonConfig);

  const auditLog: RequestAuditEntry[] = [];
  let seq = 0;

  const recordAudit = (
    req: Request,
    url: URL,
    status: number,
    responseBytes: number,
    cacheControl: string,
  ) => {
    const runNonce = req.headers.get("x-appbench-run-nonce") ?? url.searchParams.get("nonce");
    auditLog.push({
      seq: ++seq,
      timestampMs: Date.now(),
      runNonce,
      method: req.method,
      path: url.pathname,
      query: url.search,
      status,
      responseBytes,
      cacheControl,
      profile: activeProfile.name,
      ifNoneMatch: req.headers.get("if-none-match"),
    });
  };

  const jsonResponse = async (
    req: Request,
    url: URL,
    payload: unknown,
    status = 200,
    cacheControl = "no-store",
  ): Promise<Response> => {
    const body = JSON.stringify(payload);
    const bytes = Buffer.byteLength(body, "utf8");
    await applyNetworkShaping(activeProfile, bytes);
    recordAudit(req, url, status, bytes, cacheControl);
    return new Response(body, {
      status,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": cacheControl,
        "access-control-allow-origin": "*",
        "x-appbench-season": seasonConfig.seasonId,
        "x-appbench-profile": activeProfile.name,
      },
    });
  };

  const server = Bun.serve({
    port: options.port ?? 4747,
    hostname: options.hostname ?? "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);

      if (req.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "content-type, x-appbench-run-nonce",
          },
        });
      }

      // Health & control endpoints (not shaped)
      if (url.pathname === "/health") {
        return Response.json({
          ok: true,
          seasonId: seasonConfig.seasonId,
          profile: activeProfile.name,
          productCount: catalog.length,
          statusItemsCount: pocketStatus.items.length,
        });
      }

      if (url.pathname === "/__admin/audit" && req.method === "GET") {
        const nonce = url.searchParams.get("nonce");
        const entries = nonce ? auditLog.filter((e) => e.runNonce === nonce) : auditLog;
        return Response.json({
          count: entries.length,
          totalBytes: entries.reduce((sum, e) => sum + e.responseBytes, 0),
          entries,
        });
      }

      if (url.pathname === "/__admin/audit/reset" && req.method === "POST") {
        auditLog.length = 0;
        seq = 0;
        return Response.json({ ok: true });
      }

      if (url.pathname === "/__admin/profile" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as { profile?: NetworkProfileName };
        if (!body.profile || !(body.profile in NETWORK_PROFILES)) {
          return Response.json({ error: "Invalid profile" }, { status: 400 });
        }
        activeProfile = NETWORK_PROFILES[body.profile];
        return Response.json({ ok: true, profile: activeProfile });
      }

      // App #1: PocketLaunch API
      if (url.pathname === "/api/v1/pocket/status" && req.method === "GET") {
        return jsonResponse(req, url, pocketStatus, 200, "public, max-age=30");
      }

      // App #2: EverCart APIs
      if (url.pathname === "/api/v1/evercart/config" && req.method === "GET") {
        return jsonResponse(
          req,
          url,
          {
            seasonId: seasonConfig.seasonId,
            fixedClockIso: seasonConfig.fixedClockIso,
            ...seasonConfig.everCart,
            categories: ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"],
            heroBanner: {
              title: `${seasonConfig.everCart.featuredCategory} Reference Collection`,
              subtitle: `Use code ${seasonConfig.everCart.discountCode} for ${seasonConfig.everCart.discountPct}% off`,
              imageUrl: `/assets/product/prod_0001/main.bmp`,
              svgUrl: `/assets/product/prod_0001/main.svg`,
            },
          },
          200,
          "public, max-age=60",
        );
      }

      if (url.pathname === "/api/v1/evercart/products" && req.method === "GET") {
        const category = url.searchParams.get("category");
        const query = url.searchParams.get("q")?.trim().toLowerCase() ?? "";
        const sort = url.searchParams.get("sort") ?? "featured";
        const offset = Math.max(0, Number.parseInt(url.searchParams.get("offset") ?? "0", 10) || 0);
        const limit = Math.min(
          100,
          Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "40", 10) || 40),
        );

        let filtered = catalog;
        if (category && category !== "All") {
          filtered = filtered.filter((p) => p.category.toLowerCase() === category.toLowerCase());
        }
        if (query) {
          filtered = filtered.filter(
            (p) =>
              p.title.toLowerCase().includes(query) ||
              p.brand.toLowerCase().includes(query) ||
              p.sku.toLowerCase().includes(query) ||
              p.category.toLowerCase().includes(query),
          );
        }

        const sorted = [...filtered];
        if (sort === "price-asc") sorted.sort((a, b) => a.priceCents - b.priceCents);
        else if (sort === "price-desc") sorted.sort((a, b) => b.priceCents - a.priceCents);
        else if (sort === "rating-desc") sorted.sort((a, b) => b.rating - a.rating);

        const page = sorted.slice(offset, offset + limit);
        return jsonResponse(
          req,
          url,
          {
            total: sorted.length,
            offset,
            limit,
            hasMore: offset + page.length < sorted.length,
            items: page,
          },
          200,
          "public, max-age=30",
        );
      }

      const productDetailMatch = url.pathname.match(/^\/api\/v1\/evercart\/products\/(prod_\d{4})$/);
      if (productDetailMatch && req.method === "GET") {
        const product = productById.get(productDetailMatch[1]!);
        if (!product) {
          return jsonResponse(req, url, { error: "Not found" }, 404);
        }
        return jsonResponse(req, url, product, 200, "public, max-age=300");
      }

      if (url.pathname === "/api/v1/evercart/checkout" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as {
          items?: Array<{ productId: string; quantity: number }>;
          promoCode?: string;
        };
        const items = Array.isArray(body.items) ? body.items : [];
        let subtotalCents = 0;
        for (const entry of items) {
          const product = productById.get(entry.productId);
          if (product && entry.quantity > 0) {
            subtotalCents += product.priceCents * entry.quantity;
          }
        }
        const promoApplied =
          body.promoCode?.trim().toUpperCase() === seasonConfig.everCart.discountCode.toUpperCase();
        const discountCents = promoApplied
          ? Math.round((subtotalCents * seasonConfig.everCart.discountPct) / 100)
          : 0;
        const taxableCents = subtotalCents - discountCents;
        const taxCents = Math.round(taxableCents * seasonConfig.everCart.taxRate);
        const totalCents = taxableCents + taxCents;

        return jsonResponse(
          req,
          url,
          {
            orderId: `ORD-${seasonConfig.seasonId.replace(".", "")}-${items.length}`,
            acceptedAt: seasonConfig.fixedClockIso,
            promoApplied,
            subtotalCents,
            discountCents,
            taxCents,
            totalCents,
          },
          200,
          "no-store",
        );
      }

      // Deterministic Asset CDN endpoints (SVG and 24-bit Raster BMP)
      const assetMatch = url.pathname.match(
        /^\/assets\/product\/(prod_\d{4})\/(main|angle-2|angle-3)\.(svg|bmp)$/,
      );
      if (assetMatch && req.method === "GET") {
        const product = productById.get(assetMatch[1]!);
        const variant = assetMatch[2] as "main" | "angle-2" | "angle-3";
        const ext = assetMatch[3] as "svg" | "bmp";
        if (!product) {
          return jsonResponse(req, url, { error: "Asset not found" }, 404);
        }

        const etag = `"${seasonConfig.seasonId}-${product.id}-${variant}-${ext}"`;
        const cacheControl = "public, max-age=31536000, immutable";
        if (req.headers.get("if-none-match") === etag) {
          await applyNetworkShaping(activeProfile, 0);
          recordAudit(req, url, 304, 0, cacheControl);
          return new Response(null, {
            status: 304,
            headers: {
              etag,
              "cache-control": cacheControl,
              "access-control-allow-origin": "*",
            },
          });
        }

        if (ext === "svg") {
          const svg = renderDeterministicProductSvg(product, variant);
          const bytes = Buffer.byteLength(svg, "utf8");
          await applyNetworkShaping(activeProfile, bytes);
          recordAudit(req, url, 200, bytes, cacheControl);
          return new Response(svg, {
            status: 200,
            headers: {
              "content-type": "image/svg+xml; charset=utf-8",
              etag,
              "cache-control": cacheControl,
              "access-control-allow-origin": "*",
            },
          });
        }

        const sizeParam = Number.parseInt(url.searchParams.get("size") ?? "512", 10);
        const dim = Number.isFinite(sizeParam) ? Math.min(1024, Math.max(64, sizeParam)) : 512;
        const bmp = renderDeterministicProductBmp(product, variant, dim, dim);
        await applyNetworkShaping(activeProfile, bmp.byteLength);
        recordAudit(req, url, 200, bmp.byteLength, cacheControl);
        return new Response(Buffer.from(bmp), {
          status: 200,
          headers: {
            "content-type": "image/bmp",
            etag,
            "cache-control": cacheControl,
            "access-control-allow-origin": "*",
          },
        });
      }

      return jsonResponse(req, url, { error: "Route not found", path: url.pathname }, 404);
    },
  });

  return {
    server,
    baseUrl: `http://${server.hostname}:${server.port}`,
    getAuditLog: (runNonce?: string) =>
      runNonce ? auditLog.filter((entry) => entry.runNonce === runNonce) : [...auditLog],
    clearAuditLog: () => {
      auditLog.length = 0;
      seq = 0;
    },
    setProfile: (profile: NetworkProfileName) => {
      activeProfile = NETWORK_PROFILES[profile];
    },
    stop: () => server.stop(true),
  };
}
