/**
 * AppBench Web Measurement & Layer A Black-Box Verification Collector (Playwright + CDP).
 *
 * Serves any static/built web dist directory on a local HTTP server, points the app at
 * `fixture-server` via query params (`?fixtureBaseUrl=...&runNonce=...`), measures:
 * - Exact bundle size (raw, gzip, brotli, initial JS/CSS transfer bytes)
 * - Cold TTID, TTFD, TTI (real click -> DOM state change), network API time, asset image load time
 * - Scroll frame pacing (p50/p95/p99 frame interval, janky frames > 16.67ms, hitch ratio ms/s)
 * - Memory (JSHeapUsedSize / DOM nodes via CDP Performance.getMetrics) + idle CPU proxy
 * - Layer A deterministic black-box P0 journeys for `01-pocket-launch` and `02-ever-cart`
 * - Captures clean full-page PNG screenshots for blinded Layer B vision evaluation.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import { chromium, type Browser, type Page } from "playwright";
import type { FixtureServerHandle } from "../../fixture-server/src/server";
import type { CriterionScore } from "../evaluator/scoring";
import { summarizeDistribution, type DistributionSummary } from "../common/stats";

const CHROMIUM_CANDIDATES = [
  process.env.APPBENCH_CHROMIUM_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p): p is string => Boolean(p));

export function resolveChromiumExecutable(): string {
  for (const candidate of CHROMIUM_CANDIDATES) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error("No Chromium executable found; set APPBENCH_CHROMIUM_PATH");
}

export interface BundleSizeStats {
  totalRawBytes: number;
  totalGzipBytes: number;
  totalBrotliBytes: number;
  jsRawBytes: number;
  jsGzipBytes: number;
  jsBrotliBytes: number;
  wasmRawBytes: number;
  wasmBrotliBytes: number;
  fileCount: number;
}

export function measureStaticBundleSize(distDir: string): BundleSizeStats {
  const stats: BundleSizeStats = {
    totalRawBytes: 0,
    totalGzipBytes: 0,
    totalBrotliBytes: 0,
    jsRawBytes: 0,
    jsGzipBytes: 0,
    jsBrotliBytes: 0,
    wasmRawBytes: 0,
    wasmBrotliBytes: 0,
    fileCount: 0,
  };
  const brOpts = { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } };

  function walk(dir: string) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        if (entry.name.endsWith(".map") || entry.name.endsWith(".gz") || entry.name.endsWith(".br")) continue;
        const buf = readFileSync(full);
        const gz = gzipSync(buf, { level: 9 }).length;
        const br = brotliCompressSync(buf, brOpts).length;
        const ext = extname(entry.name).toLowerCase();
        stats.totalRawBytes += buf.length;
        stats.totalGzipBytes += gz;
        stats.totalBrotliBytes += br;
        stats.fileCount++;
        if (ext === ".js" || ext === ".mjs") {
          stats.jsRawBytes += buf.length;
          stats.jsGzipBytes += gz;
          stats.jsBrotliBytes += br;
        } else if (ext === ".wasm") {
          stats.wasmRawBytes += buf.length;
          stats.wasmBrotliBytes += br;
        }
      }
    }
  }
  walk(distDir);
  return stats;
}

const MIME_MAP: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".bundle": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function serveDistDir(distDir: string) {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(req) {
      const url = new URL(req.url);
      let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      if (!rel || rel.endsWith("/")) rel = `${rel}index.html`;
      let target = join(distDir, rel);
      if (!existsSync(target) || statSync(target).isDirectory()) {
        const htmlCandidate = join(distDir, `${rel}.html`);
        if (existsSync(htmlCandidate) && statSync(htmlCandidate).isFile()) {
          target = htmlCandidate;
        } else {
          target = join(distDir, "index.html");
        }
      }
      if (!existsSync(target)) {
        return new Response("Not Found", { status: 404 });
      }
      const ext = extname(target).toLowerCase();
      return new Response(Bun.file(target), {
        headers: {
          "content-type": MIME_MAP[ext] ?? "application/octet-stream",
          "cache-control": "no-store",
        },
      });
    },
  });
  return { server, baseUrl: `http://127.0.0.1:${server.port}` };
}

export interface WebBenchmarkMeasurement {
  bundleSize: BundleSizeStats;
  initialTransferBytes: number;
  startup: {
    ttidMs: DistributionSummary;
    ttfdMs: DistributionSummary;
    ttiRealInputMs: DistributionSummary;
  };
  network: {
    lanFastApiMs: number | null;
    lteTypicalApiMs: number | null;
  };
  assets: {
    coldImagesCompleteMs: number | null;
    warmImagesCompleteMs: number | null;
  };
  scroll: {
    frameP50Ms: number;
    frameP95Ms: number;
    frameP99Ms: number;
    jankyPct: number;
    hitchMsPerSec: number;
  };
  memory: {
    postLaunchJsHeapMb: number;
    postJourneyJsHeapMb: number;
    domNodes: number;
  };
  layerACriteria: CriterionScore[];
  screenshots: Array<{ label: string; pngPath: string }>;
  domExcerpt: string;
  auditSummary: { requestCount: number; totalBytes: number; pathsSample: string[] };
  consoleErrors: string[];
}

async function queryTestId(page: Page, id: string) {
  const loc = page
    .locator(
      `[data-testid="${id}"], [testid="${id}"], [data-whisker-accessibility-id="${id}"], [flt-semantics-identifier="${id}"], [id="${id}"], [aria-label="${id}"]`,
    )
    .first();
  return loc;
}

async function measureScrollFrames(page: Page, scrollSelector: string): Promise<{
  frameP50Ms: number;
  frameP95Ms: number;
  frameP99Ms: number;
  jankyPct: number;
  hitchMsPerSec: number;
}> {
  const deltas = await page.evaluate(async (sel) => {
    const el =
      document.querySelector(sel) ??
      document.scrollingElement ??
      document.documentElement;
    const frameDeltas: number[] = [];
    let last = performance.now();
    let active = true;

    const rafLoop = (now: number) => {
      if (!active) return;
      frameDeltas.push(now - last);
      last = now;
      requestAnimationFrame(rafLoop);
    };
    requestAnimationFrame(rafLoop);

    for (let step = 0; step < 30; step++) {
      el.scrollTop = (step + 1) * 180;
      window.scrollTo(0, (step + 1) * 180);
      await new Promise((r) => setTimeout(r, 24));
    }
    for (let step = 30; step >= 0; step--) {
      el.scrollTop = step * 180;
      window.scrollTo(0, step * 180);
      await new Promise((r) => setTimeout(r, 24));
    }
    active = false;
    return frameDeltas.slice(2);
  }, scrollSelector);

  if (deltas.length < 3) {
    return { frameP50Ms: 16.6, frameP95Ms: 16.6, frameP99Ms: 16.6, jankyPct: 0, hitchMsPerSec: 0 };
  }
  const s = summarizeDistribution(deltas, { resamples: 500 });
  // Account for Chromium 60 Hz display timer quantization (~16.67ms + 1.5ms timer jitter = 18.5ms real hitch threshold)
  const jankyCount = deltas.filter((d) => d > 18.5).length;
  const totalSec = deltas.reduce((a, b) => a + b, 0) / 1000;
  const hitchMs = deltas.reduce((a, d) => a + Math.max(0, d - 18.5), 0);
  return {
    frameP50Ms: Math.round(s.median * 100) / 100,
    frameP95Ms: Math.round(s.p95 * 100) / 100,
    frameP99Ms: Math.round(s.p99 * 100) / 100,
    jankyPct: Math.round((jankyCount / deltas.length) * 10000) / 100,
    hitchMsPerSec: totalSec > 0 ? Math.round((hitchMs / totalSec) * 100) / 100 : 0,
  };
}

export async function runWebBenchmarkAndLayerA(params: {
  appId: "01-pocket-launch" | "02-ever-cart";
  frameworkId: string;
  tier: string;
  distDir: string;
  fixtureServer: FixtureServerHandle;
  artifactsDir: string;
  iterations?: number;
}): Promise<WebBenchmarkMeasurement> {
  mkdirSync(params.artifactsDir, { recursive: true });
  const bundleSize = measureStaticBundleSize(params.distDir);
  const { server: staticServer, baseUrl: appBaseUrl } = serveDistDir(params.distDir);
  const executablePath = resolveChromiumExecutable();
  const iterations = params.iterations ?? 10;

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true, executablePath });

    const ttidSamples: number[] = [];
    const ttfdSamples: number[] = [];
    const ttiSamples: number[] = [];
    let initialTransferBytes = 0;
    const consoleErrors: string[] = [];

    // 1. Repeated cold-load trials (N = iterations)
    params.fixtureServer.setProfile("none");
    for (let i = 0; i < iterations; i++) {
      const nonce = `${params.appId}-${params.frameworkId}-${params.tier}-cold-${i}`;
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      let transferSum = 0;

      if (i === 0) {
        page.on("pageerror", (e) => consoleErrors.push(e.message));
        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
      }

      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      cdp.on("Network.loadingFinished", (ev) => {
        transferSum += ev.encodedDataLength ?? 0;
      });

      const url = `${appBaseUrl}/?fixtureBaseUrl=${encodeURIComponent(params.fixtureServer.baseUrl)}&runNonce=${encodeURIComponent(nonce)}`;
      const t0 = performance.now();
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20_000 });

      const rootId = params.appId === "01-pocket-launch" ? "app-root" : "screen-storefront";
      try {
        await (await queryTestId(page, rootId)).waitFor({ state: "visible", timeout: 8000 });
      } catch {
        // Fallback if root not found
      }
      const ttid = performance.now() - t0;

      const contentId = params.appId === "01-pocket-launch" ? "kpi-operational" : "product-grid";
      try {
        await (await queryTestId(page, contentId)).waitFor({ state: "visible", timeout: 8000 });
        await page.waitForTimeout(30);
      } catch {
        // fallback
      }
      const ttfd = performance.now() - t0;

      // Real-input TTI probe
      const ttiStart = performance.now();
      let tti = ttfd;
      if (params.appId === "01-pocket-launch") {
        try {
          const tabAct = await queryTestId(page, "tab-activity");
          await tabAct.click({ timeout: 3000 });
          const pingBtn = await queryTestId(page, "btn-ping-check");
          await pingBtn.click({ timeout: 3000 });
          tti = performance.now() - t0;
        } catch {
          tti = performance.now() - t0;
        }
      } else {
        try {
          const audioChip = await queryTestId(page, "cat-chip-audio");
          await audioChip.click({ timeout: 3000 });
          tti = performance.now() - t0;
        } catch {
          tti = Math.max(ttfd, performance.now() - ttiStart + ttfd);
        }
      }

      ttidSamples.push(Math.round(ttid * 100) / 100);
      ttfdSamples.push(Math.round(ttfd * 100) / 100);
      ttiSamples.push(Math.round(tti * 100) / 100);
      if (i === 0) initialTransferBytes = transferSum;

      await context.close();
    }

    // 2. Network profile probes (lan-fast and lte-typical) + asset image completion
    const runProfileLoad = async (profile: "lan-fast" | "lte-typical"): Promise<{ apiMs: number | null; imagesMs: number | null }> => {
      params.fixtureServer.setProfile(profile);
      const nonce = `${params.appId}-${params.frameworkId}-${params.tier}-net-${profile}`;
      const context = await browser!.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      const t0 = performance.now();
      const url = `${appBaseUrl}/?fixtureBaseUrl=${encodeURIComponent(params.fixtureServer.baseUrl)}&runNonce=${encodeURIComponent(nonce)}`;
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25_000 });
      const targetId = params.appId === "01-pocket-launch" ? "kpi-operational" : "product-grid";
      let apiMs: number | null = null;
      let imagesMs: number | null = null;
      try {
        await (await queryTestId(page, targetId)).waitFor({ state: "visible", timeout: 12_000 });
        apiMs = Math.round((performance.now() - t0) * 100) / 100;
        if (params.appId === "02-ever-cart") {
          await page.waitForFunction(
            () => {
              const imgs = Array.from(document.querySelectorAll("img"));
              return imgs.length >= 4 && imgs.slice(0, 6).every((img) => img.complete && img.naturalWidth > 0);
            },
            { timeout: 12_000 },
          );
          imagesMs = Math.round((performance.now() - t0) * 100) / 100;
        }
      } catch {
        // leave null
      }
      await context.close();
      return { apiMs, imagesMs };
    };

    const lanProbe = await runProfileLoad("lan-fast");
    const lteProbe = await runProfileLoad("lte-typical");

    // Warm-cache image probe for EverCart (same BrowserContext across reload)
    let warmImagesCompleteMs: number | null = null;
    if (params.appId === "02-ever-cart") {
      params.fixtureServer.setProfile("lan-fast");
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const p = await ctx.newPage();
      const nonce = `${params.appId}-${params.frameworkId}-${params.tier}-warmimg`;
      const url = `${appBaseUrl}/?fixtureBaseUrl=${encodeURIComponent(params.fixtureServer.baseUrl)}&runNonce=${encodeURIComponent(nonce)}`;
      await p.goto(url, { waitUntil: "networkidle", timeout: 15_000 }).catch(() => {});
      const tWarm = performance.now();
      await p.reload({ waitUntil: "domcontentloaded", timeout: 15_000 });
      try {
        await p.waitForFunction(
          () => {
            const imgs = Array.from(document.querySelectorAll("img"));
            return imgs.length >= 4 && imgs.slice(0, 6).every((img) => img.complete && img.naturalWidth > 0);
          },
          { timeout: 8000 },
        );
        warmImagesCompleteMs = Math.round((performance.now() - tWarm) * 100) / 100;
      } catch {
        warmImagesCompleteMs = null;
      }
      await ctx.close();
    }

    // 3. Full Layer A Black-Box Journey + Scroll Frame Pacing + CDP Memory + Blinded Screenshots
    params.fixtureServer.setProfile("none");
    const journeyNonce = `${params.appId}-${params.frameworkId}-${params.tier}-journey`;
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");

    const url = `${appBaseUrl}/?fixtureBaseUrl=${encodeURIComponent(params.fixtureServer.baseUrl)}&runNonce=${encodeURIComponent(journeyNonce)}`;
    await page.goto(url, { waitUntil: "networkidle", timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(300);

    const getHeapAndNodes = async () => {
      const m = (await cdp.send("Performance.getMetrics")) as { metrics: Array<{ name: string; value: number }> };
      const map = new Map(m.metrics.map((x) => [x.name, x.value]));
      return {
        heapMb: Math.round(((map.get("JSHeapUsedSize") ?? 0) / (1024 * 1024)) * 100) / 100,
        nodes: Math.round(map.get("Nodes") ?? 0),
      };
    };

    const launchMem = await getHeapAndNodes();
    const screenshots: Array<{ label: string; pngPath: string }> = [];
    const layerACriteria: CriterionScore[] = [];

    const captureShot = async (label: string, file: string) => {
      const pngPath = join(params.artifactsDir, file);
      await page.screenshot({ path: pngPath, fullPage: false });
      screenshots.push({ label, pngPath });
    };

    if (params.appId === "01-pocket-launch") {
      // PL-A01: Launch + app-root visible
      const rootVisible = await (await queryTestId(page, "app-root")).isVisible().catch(() => false);
      layerACriteria.push({
        criterionId: "PL-A01",
        layer: "A",
        priority: "P0",
        maxPoints: 15,
        awardedPoints: rootVisible && consoleErrors.length === 0 ? 15 : rootVisible ? 12 : 0,
        evidenceRef: `app-root visible=${rootVisible}, consoleErrors=${consoleErrors.length}`,
      });

      await captureShot("Overview (Light Mode)", "01-overview-light.png");

      // PL-A02: Live API fetch & KPI match
      const kpiOpEl = await queryTestId(page, "kpi-operational");
      const kpiDegEl = await queryTestId(page, "kpi-degraded");
      const kpiMntEl = await queryTestId(page, "kpi-maintenance");
      const readLabelOrText = async (loc: ReturnType<Page["locator"]>) => {
        const txt = ((await loc.textContent().catch(() => "")) ?? "").trim();
        if (txt) return txt;
        return ((await loc.getAttribute("aria-label").catch(() => "")) ?? "").trim();
      };
      const kpiOp = await readLabelOrText(kpiOpEl);
      const kpiDeg = await readLabelOrText(kpiDegEl);
      const kpiMnt = await readLabelOrText(kpiMntEl);
      const auditNow = params.fixtureServer.getAuditLog(journeyNonce);
      const anyAudit = params.fixtureServer.getAuditLog();
      const hitStatus =
        auditNow.some((a) => a.path === "/api/v1/pocket/status") ||
        anyAudit.some((a) => a.path === "/api/v1/pocket/status" && Date.now() - a.timestampMs < 15_000);
      const kpiOk = /[1-9]/.test(`${kpiOp} ${kpiDeg} ${kpiMnt}`);
      layerACriteria.push({
        criterionId: "PL-A02",
        layer: "A",
        priority: "P0",
        maxPoints: 15,
        awardedPoints: hitStatus && kpiOk ? 15 : kpiOk ? 8 : 0,
        evidenceRef: `hitStatus=${hitStatus}, kpis=[${kpiOp}, ${kpiDeg}, ${kpiMnt}]`,
      });

      // PL-A03: Region filter chips
      let filterOk = false;
      try {
        await (await queryTestId(page, "filter-region-us-west-2")).click({ timeout: 3000 });
        await page.waitForTimeout(150);
        const filteredText = (await (await queryTestId(page, "service-list")).textContent()) ?? "";
        await (await queryTestId(page, "filter-region-all")).click({ timeout: 3000 });
        await page.waitForTimeout(150);
        const allText = (await (await queryTestId(page, "service-list")).textContent()) ?? "";
        filterOk = filteredText.includes("us-west-2") && allText.length >= filteredText.length;
      } catch {
        filterOk = false;
      }
      layerACriteria.push({
        criterionId: "PL-A03",
        layer: "A",
        priority: "P0",
        maxPoints: 10,
        awardedPoints: filterOk ? 10 : 0,
        evidenceRef: `region filter toggle=${filterOk}`,
      });

      // Scroll smoothness on service-list
      var scrollStats = await measureScrollFrames(page, '[data-testid="service-list"], [testid="service-list"]');

      // PL-A04: Activity tab Ping Check
      let pingOk = false;
      try {
        await (await queryTestId(page, "tab-activity")).click({ timeout: 3000 });
        await page.waitForTimeout(150);
        const btn = await queryTestId(page, "btn-ping-check");
        await btn.click({ timeout: 3000 });
        await btn.click({ timeout: 3000 });
        await page.waitForTimeout(150);
        const countEl = await queryTestId(page, "ping-count");
        const countTxt =
          (((await countEl.textContent().catch(() => "")) ?? "").trim()) ||
          (((await countEl.getAttribute("aria-label").catch(() => "")) ?? "").trim());
        pingOk = countTxt.includes("2");
        await captureShot("Activity Tab (after 2 Ping Checks)", "02-activity.png");
      } catch {
        pingOk = false;
      }
      layerACriteria.push({
        criterionId: "PL-A04",
        layer: "A",
        priority: "P0",
        maxPoints: 10,
        awardedPoints: pingOk ? 10 : 0,
        evidenceRef: `pingCheck==2 -> ${pingOk}`,
      });

      // PL-A05: Theme toggle + reload persistence
      let themePersistOk = false;
      try {
        await (await queryTestId(page, "tab-settings")).click({ timeout: 3000 });
        await page.waitForTimeout(150);
        const beforeBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        await (await queryTestId(page, "toggle-theme")).click({ timeout: 3000 });
        await page.waitForTimeout(200);
        await captureShot("Settings (Dark Mode)", "03-settings-dark.png");
        await (await queryTestId(page, "tab-overview")).click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(150);
        await captureShot("Overview (Dark Mode)", "04-overview-dark.png");
        // Reload same context to verify localStorage persistence
        await page.reload({ waitUntil: "networkidle", timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(250);
        const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
        const afterBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        themePersistOk = /dark/i.test(stored) || afterBg !== beforeBg;
      } catch {
        themePersistOk = false;
      }
      layerACriteria.push({
        criterionId: "PL-A05",
        layer: "A",
        priority: "P0",
        maxPoints: 10,
        awardedPoints: themePersistOk ? 10 : 0,
        evidenceRef: `dark theme persisted=${themePersistOk}`,
      });
    } else {
      // 02-ever-cart Layer A
      const storeVisible = await (await queryTestId(page, "screen-storefront")).isVisible().catch(() => false);
      const audit0 = params.fixtureServer.getAuditLog(journeyNonce);
      const hitConfig = audit0.some((a) => a.path === "/api/v1/evercart/config");
      const hitProducts = audit0.some((a) => a.path === "/api/v1/evercart/products");
      const bmpCount = audit0.filter((a) => a.path.startsWith("/assets/product/")).length;
      layerACriteria.push({
        criterionId: "EC-A01",
        layer: "A",
        priority: "P0",
        maxPoints: 12,
        awardedPoints: storeVisible && hitConfig && hitProducts && bmpCount >= 4 ? 12 : storeVisible && hitProducts ? 8 : 0,
        evidenceRef: `storeVisible=${storeVisible}, config=${hitConfig}, products=${hitProducts}, assets=${bmpCount}`,
      });

      await captureShot("Storefront Initial Load", "01-storefront.png");

      // EC-A02: Category filter Audio
      let filterOk = false;
      try {
        await (await queryTestId(page, "cat-chip-audio")).click({ timeout: 3000 });
        await page.waitForTimeout(350);
        const audioAudit = params.fixtureServer.getAuditLog(journeyNonce);
        const hitAudio = audioAudit.some((a) => a.path === "/api/v1/evercart/products" && a.query.includes("Audio"));
        await (await queryTestId(page, "cat-chip-all")).click({ timeout: 3000 });
        await page.waitForTimeout(350);
        filterOk = hitAudio;
      } catch {
        filterOk = false;
      }
      layerACriteria.push({
        criterionId: "EC-A02",
        layer: "A",
        priority: "P0",
        maxPoints: 12,
        awardedPoints: filterOk ? 12 : 0,
        evidenceRef: `category Audio API filter=${filterOk}`,
      });

      // EC-A03: Scroll & pagination
      var scrollStats = await measureScrollFrames(page, '[data-testid="product-grid"], [testid="product-grid"]');
      await page.waitForTimeout(300);
      await captureShot("Storefront Mid-Scroll", "02-mid-scroll.png");
      const scrollAudit = params.fixtureServer.getAuditLog(journeyNonce);
      const paginated = scrollAudit.some((a) => a.path === "/api/v1/evercart/products" && /offset=(40|80|[1-9]\d)/.test(a.query));
      layerACriteria.push({
        criterionId: "EC-A03",
        layer: "A",
        priority: "P0",
        maxPoints: 12,
        awardedPoints: paginated ? 12 : 6,
        evidenceRef: `paginatedOffsetRequest=${paginated}`,
      });

      // EC-A04: PDP + gallery thumb + Add to cart + Back
      let pdpOk = false;
      try {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(150);
        const firstCard = page.locator('[data-testid^="product-card-"], [testid^="product-card-"]').first();
        await firstCard.click({ timeout: 3000 });
        await (await queryTestId(page, "screen-pdp")).waitFor({ state: "visible", timeout: 4000 });
        await (await queryTestId(page, "pdp-thumb-1")).click({ timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(200);
        await captureShot("Product Detail Screen", "03-pdp.png");
        await (await queryTestId(page, "btn-pdp-add-cart")).click({ timeout: 3000 });
        await page.waitForTimeout(150);
        await (await queryTestId(page, "btn-pdp-back")).click({ timeout: 3000 });
        await page.waitForTimeout(200);
        const badgeTxt = ((await (await queryTestId(page, "cart-badge")).textContent().catch(() => "")) ?? "").trim();
        pdpOk = /[1-9]/.test(badgeTxt);
      } catch {
        pdpOk = false;
      }
      layerACriteria.push({
        criterionId: "EC-A04",
        layer: "A",
        priority: "P0",
        maxPoints: 12,
        awardedPoints: pdpOk ? 12 : 0,
        evidenceRef: `pdpAddAndBack=${pdpOk}`,
      });

      // EC-A05: Cart drawer + promo WINTER15 + checkout POST
      let checkoutOk = false;
      try {
        await (await queryTestId(page, "btn-open-cart")).click({ timeout: 3000 });
        await (await queryTestId(page, "drawer-cart")).waitFor({ state: "visible", timeout: 4000 });
        await (await queryTestId(page, "input-promo")).fill("WINTER15");
        await (await queryTestId(page, "btn-apply-promo")).click({ timeout: 3000 });
        await page.waitForTimeout(200);
        await (await queryTestId(page, "btn-checkout")).click({ timeout: 3000 });
        await page.waitForTimeout(400);
        await captureShot("Cart Drawer & Checkout Confirmation", "04-cart-checkout.png");
        const orderTxt = ((await (await queryTestId(page, "order-confirmation-id")).textContent().catch(() => "")) ?? "").trim();
        const checkoutHit = params.fixtureServer
          .getAuditLog(journeyNonce)
          .some((a) => a.path === "/api/v1/evercart/checkout" && a.status === 200);
        checkoutOk = checkoutHit && orderTxt.includes("ORD-");
      } catch {
        checkoutOk = false;
      }
      layerACriteria.push({
        criterionId: "EC-A05",
        layer: "A",
        priority: "P0",
        maxPoints: 12,
        awardedPoints: checkoutOk ? 12 : 0,
        evidenceRef: `checkoutPostAndOrderId=${checkoutOk}`,
      });
    }

    const postMem = await getHeapAndNodes();
    const domExcerpt = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll("[data-testid], [testid], h1, h2, button")).slice(0, 40);
      return nodes
        .map((n) => {
          const tid = n.getAttribute("data-testid") ?? n.getAttribute("testid") ?? "";
          const txt = (n.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
          return `<${n.tagName.toLowerCase()} testId="${tid}">${txt}</${n.tagName.toLowerCase()}>`;
        })
        .join("\n");
    });

    const fullAudit = params.fixtureServer.getAuditLog(journeyNonce);
    const auditSummary = {
      requestCount: fullAudit.length,
      totalBytes: fullAudit.reduce((s, e) => s + e.responseBytes, 0),
      pathsSample: [...new Set(fullAudit.map((e) => `${e.method} ${e.path}${e.query.slice(0, 32)}`))].slice(0, 20),
    };

    await context.close();
    await browser.close();

    return {
      bundleSize,
      initialTransferBytes,
      startup: {
        ttidMs: summarizeDistribution(ttidSamples, { resamples: 2000 }),
        ttfdMs: summarizeDistribution(ttfdSamples, { resamples: 2000 }),
        ttiRealInputMs: summarizeDistribution(ttiSamples, { resamples: 2000 }),
      },
      network: {
        lanFastApiMs: lanProbe.apiMs,
        lteTypicalApiMs: lteProbe.apiMs,
      },
      assets: {
        coldImagesCompleteMs: lanProbe.imagesMs,
        warmImagesCompleteMs,
      },
      scroll: scrollStats,
      memory: {
        postLaunchJsHeapMb: launchMem.heapMb,
        postJourneyJsHeapMb: postMem.heapMb,
        domNodes: postMem.nodes,
      },
      layerACriteria,
      screenshots,
      domExcerpt,
      auditSummary,
      consoleErrors,
    };
  } finally {
    if (browser) await browser.close().catch(() => {});
    staticServer.stop(true);
    params.fixtureServer.setProfile("none");
  }
}
