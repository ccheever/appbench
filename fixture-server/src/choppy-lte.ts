/**
 * Deterministic Smooth vs. Choppy-LTE E-Commerce Fixture Server (App 07).
 *
 * Serves 500 deterministic products, 40 high-res JPEGs, 48 small swatch JPEGs,
 * and 4 H.264 MP4 product videos (with HTTP Range support) under two repeatable
 * network profiles:
 *   - "smooth":     2 ms RTT, unthrottled, 0 stalls, 0 errors
 *   - "choppy-lte": 90..250 ms deterministic RTT, 2.4 Mbps chunked streaming (16 KiB chunks),
 *                   repeating 1.5 s "subway stall" blackout every 6.0 s (seconds 4.2..5.7),
 *                   and deterministic HTTP 503 on every 19th image request.
 */
import * as fs from "node:fs";
import * as path from "node:path";

export type ShopProfile = "smooth" | "choppy-lte";

export interface ShopProduct {
  id: string;
  index: number;
  brand: string;
  title: string;
  category: string;
  price: number;
  origPrice: number;
  rating: string;
  reviews: number;
  badge: string;
  heroImage: string;
  t1: string;
  t2: string;
  t3: string;
  hasVideo: boolean;
  videoUrl: string;
}

const BRANDS = [
  "Aether", "Nordic", "Kanso", "Veloce", "Solis", "Marrow", "Tactile", "Lumen",
  "Strata", "Cinder", "Atelier", "Kestrel",
];
const ADJS = [
  "Merino", "Anodized", "Selvedge", "Waxed", "Brushed", "Recycled", "Quilted",
  "Featherweight", "Thermal", "Modular", "Waterproof", "Hand-Stitched",
];
const NOUNS = [
  "Weekender Pack", "Running Jacket", "Desk Lamp", "Espresso Kettle", "Trail Boot",
  "Cashmere Crew", "Carbon Tripod", "Ceramic Mug Set", "Field Watch", "Travel Duffel",
  "Noise-Cancelling Headphones", "Titanium Bottle", "Linen Overshirt", "Chef Knife",
];
const CATS = ["Apparel", "Gear", "Home", "Audio", "Footwear", "Accessories"];
const BADGES = ["", "", "", "FLASH", "NEW", "TOP RATED", "LIMITED"];

function makeLcg(seed = 49975) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateShopCatalog(baseUrl: string, count = 500): ShopProduct[] {
  const next = makeLcg(49975);
  const out: ShopProduct[] = [];
  for (let i = 0; i < count; i++) {
    const brand = BRANDS[Math.floor(next() * BRANDS.length)]!;
    const adj = ADJS[Math.floor(next() * ADJS.length)]!;
    const noun = NOUNS[Math.floor(next() * NOUNS.length)]!;
    const category = CATS[Math.floor(next() * CATS.length)]!;
    const price = 24 + Math.floor(next() * 340);
    const disc = next() < 0.45 ? 15 + Math.floor(next() * 90) : 0;
    const rating = (4.1 + next() * 0.9).toFixed(1);
    const reviews = 18 + Math.floor(next() * 1400);
    const badge = BADGES[Math.floor(next() * BADGES.length)]!;
    const photoIdx = i % 40;
    const s1 = (i * 3) % 48;
    const s2 = (i * 3 + 1) % 48;
    const s3 = (i * 3 + 2) % 48;
    const hasVideo = i % 10 === 0;
    const clipIdx = (i / 10) % 4;
    const pad2 = (n: number) => String(Math.floor(n)).padStart(2, "0");
    out.push({
      id: `p${i}`,
      index: i,
      brand,
      title: `${adj} ${noun}`,
      category,
      price,
      origPrice: price + disc,
      rating,
      reviews,
      badge,
      heroImage: `${baseUrl}/shop-media/photo-${pad2(photoIdx)}.jpg?p=p${i}`,
      t1: `${baseUrl}/shop-media/small-${pad2(s1)}.jpg?p=p${i}-0`,
      t2: `${baseUrl}/shop-media/small-${pad2(s2)}.jpg?p=p${i}-1`,
      t3: `${baseUrl}/shop-media/small-${pad2(s3)}.jpg?p=p${i}-2`,
      hasVideo,
      videoUrl: hasVideo ? `${baseUrl}/shop-media/clip-${pad2(clipIdx)}.mp4?p=p${i}` : "",
    });
  }
  return out;
}

export interface ShopServerMetrics {
  profile: ShopProfile;
  totalRequests: number;
  completedRequests: number;
  cancelledByClient: number;
  error503Count: number;
  videoRangeRequests: number;
  bytesSent: number;
  bytesWastedOnCancelled: number;
  uniqueUrls: number;
  duplicateUrls: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
}

export function startShopChoppyServer(opts: {
  port?: number;
  hostname?: string;
  publicBaseUrl?: string;
  mediaDir: string;
  videoDir: string;
  initialProfile?: ShopProfile;
}) {
  const port = opts.port ?? 8787;
  const hostname = opts.hostname ?? "0.0.0.0";
  const publicBaseUrl = opts.publicBaseUrl ?? `http://127.0.0.1:${port}`;
  let profile: ShopProfile = opts.initialProfile ?? "smooth";
  let runStartMs = Date.now();
  let reqSeq = 0;

  // Preload media buffers into memory so disk I/O never adds noise
  const fileCache = new Map<string, Uint8Array>();
  for (const dir of [opts.mediaDir, opts.videoDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const fn of fs.readdirSync(dir)) {
      if (fn.endsWith(".jpg") || fn.endsWith(".mp4")) {
        fileCache.set(fn, new Uint8Array(fs.readFileSync(path.join(dir, fn))));
      }
    }
  }

  let catalog = generateShopCatalog(publicBaseUrl, 500);
  let catalogJson = JSON.stringify({ rows: catalog });

  // Metrics
  let totalRequests = 0;
  let completedRequests = 0;
  let cancelledByClient = 0;
  let error503Count = 0;
  let videoRangeRequests = 0;
  let bytesSent = 0;
  let bytesWastedOnCancelled = 0;
  const seenUrls = new Set<string>();
  let duplicateUrls = 0;
  const latencies: number[] = [];

  function resetMetrics() {
    runStartMs = Date.now();
    reqSeq = 0;
    totalRequests = 0;
    completedRequests = 0;
    cancelledByClient = 0;
    error503Count = 0;
    videoRangeRequests = 0;
    bytesSent = 0;
    bytesWastedOnCancelled = 0;
    seenUrls.clear();
    duplicateUrls = 0;
    latencies.length = 0;
  }

  function getMetrics(): ShopServerMetrics {
    const sorted = [...latencies].sort((a, b) => a - b);
    const pct = (p: number) =>
      sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!) : 0;
    return {
      profile,
      totalRequests,
      completedRequests,
      cancelledByClient,
      error503Count,
      videoRangeRequests,
      bytesSent,
      bytesWastedOnCancelled,
      uniqueUrls: seenUrls.size,
      duplicateUrls,
      p50LatencyMs: pct(0.5),
      p95LatencyMs: pct(0.95),
    };
  }

  // Deterministic blackout check: every 6000 ms, [4200, 5700) ms is a 1.5 s subway stall
  async function waitForSubwayWindow(signal: AbortSignal): Promise<void> {
    if (profile !== "choppy-lte") return;
    const elapsed = (Date.now() - runStartMs) % 6000;
    if (elapsed >= 4200 && elapsed < 5700) {
      const waitMs = 5700 - elapsed;
      await sleepAbortable(waitMs, signal);
    }
  }

  function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
    if (ms <= 0 || signal.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(t);
        resolve();
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
  }

  const server = Bun.serve({
    port,
    hostname,
    async fetch(req) {
      const url = new URL(req.url);

      // Control endpoints (no shaping, not counted in media metrics)
      if (url.pathname === "/__control/reset") {
        resetMetrics();
        return Response.json({ ok: true, profile });
      }
      if (url.pathname === "/__control/profile") {
        const p = url.searchParams.get("profile") as ShopProfile | null;
        if (p === "smooth" || p === "choppy-lte") {
          profile = p;
          resetMetrics();
          return Response.json({ ok: true, profile });
        }
        return Response.json({ error: "invalid profile" }, { status: 400 });
      }
      if (url.pathname === "/__control/metrics") {
        return Response.json(getMetrics());
      }
      if (url.pathname === "/health") {
        return Response.json({ ok: true, profile, cachedFiles: fileCache.size });
      }

      // Catalog JSON
      if (url.pathname === "/api/shop/catalog") {
        const baseOverride = url.searchParams.get("base");
        if (baseOverride) {
          return new Response(JSON.stringify({ rows: generateShopCatalog(baseOverride, 500) }), {
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          });
        }
        return new Response(catalogJson, {
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }

      // Chunked catalog for Exact3 (5 chunks of 100)
      if (url.pathname.startsWith("/api/shop/chunk/")) {
        const idx = Number(url.pathname.split("/").pop() ?? "0");
        const slice = catalog.slice(idx * 100, (idx + 1) * 100);
        return Response.json({ rows: slice });
      }

      // Media files (/shop-media/<file>)
      if (url.pathname.startsWith("/shop-media/")) {
        const fname = url.pathname.slice("/shop-media/".length);
        const raw = fileCache.get(fname);
        if (!raw) return new Response("Not found", { status: 404 });

        const seq = ++reqSeq;
        totalRequests++;
        const fullKey = url.pathname + url.search;
        if (seenUrls.has(fullKey)) duplicateUrls++;
        else seenUrls.add(fullKey);

        const isVideo = fname.endsWith(".mp4");
        const rangeHdr = req.headers.get("range");
        if (isVideo && rangeHdr) videoRangeRequests++;

        const t0 = Date.now();
        const signal = req.signal;

        // Deterministic RTT
        const rttMs = profile === "smooth" ? 2 : 90 + ((seq * 73) % 160);
        await sleepAbortable(rttMs, signal);
        if (signal.aborted) {
          cancelledByClient++;
          return new Response(null, { status: 499 });
        }

        // Deterministic transient 503 on every 19th image request under choppy-lte
        if (profile === "choppy-lte" && !isVideo && seq % 19 === 0) {
          error503Count++;
          latencies.push(Date.now() - t0);
          return new Response("Simulated LTE 503", { status: 503, headers: { "retry-after": "1" } });
        }

        // Slice for HTTP Range (required by AVPlayer for MP4)
        let start = 0;
        let end = raw.byteLength - 1;
        let status = 200;
        if (rangeHdr && rangeHdr.startsWith("bytes=")) {
          const [a, b] = rangeHdr.slice(6).split("-");
          start = a ? parseInt(a, 10) : 0;
          end = b ? parseInt(b, 10) : raw.byteLength - 1;
          if (Number.isNaN(start) || start < 0) start = 0;
          if (Number.isNaN(end) || end >= raw.byteLength) end = raw.byteLength - 1;
          status = 206;
        }
        const slice = raw.subarray(start, end + 1);

        const headers: Record<string, string> = {
          "content-type": isVideo ? "video/mp4" : "image/jpeg",
          "content-length": String(slice.byteLength),
          "accept-ranges": "bytes",
          "cache-control": "public, max-age=3600",
        };
        if (status === 206) {
          headers["content-range"] = `bytes ${start}-${end}/${raw.byteLength}`;
        }

        if (profile === "smooth") {
          bytesSent += slice.byteLength;
          completedRequests++;
          latencies.push(Date.now() - t0);
          return new Response(new Uint8Array(slice), { status, headers });
        }

        // Choppy-LTE: stream in 16 KiB chunks at 2.4 Mbps (~300 KB/s => ~55 ms per chunk) + subway stalls
        const CHUNK = 16384;
        const MS_PER_CHUNK = 54;
        let sentForThisReq = 0;
        let finished = false;
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              for (let off = 0; off < slice.byteLength; off += CHUNK) {
                if (signal.aborted) break;
                await waitForSubwayWindow(signal);
                if (signal.aborted) break;
                const chunk = slice.subarray(off, Math.min(slice.byteLength, off + CHUNK));
                controller.enqueue(chunk);
                sentForThisReq += chunk.byteLength;
                bytesSent += chunk.byteLength;
                if (off + CHUNK < slice.byteLength) {
                  await sleepAbortable(MS_PER_CHUNK, signal);
                }
              }
              if (signal.aborted) {
                cancelledByClient++;
                bytesWastedOnCancelled += sentForThisReq;
                try { controller.close(); } catch {}
              } else {
                finished = true;
                completedRequests++;
                latencies.push(Date.now() - t0);
                controller.close();
              }
            } catch {
              if (!finished) {
                cancelledByClient++;
                bytesWastedOnCancelled += sentForThisReq;
              }
            }
          },
          cancel() {
            if (!finished) {
              cancelledByClient++;
              bytesWastedOnCancelled += sentForThisReq;
            }
          },
        });

        return new Response(stream, { status, headers });
      }

      return new Response("Not found", { status: 404 });
    },
  });

  return {
    server,
    port,
    getMetrics,
    resetMetrics,
    setProfile: (p: ShopProfile) => { profile = p; resetMetrics(); },
    stop: () => server.stop(true),
  };
}
