import { existsSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { resolveChromiumExecutable } from "../harnesses/web/web-collector";

const DIST = resolve(import.meta.dir, "dist");
const SHOTS_OUT = resolve(import.meta.dir, "verification-screenshots");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};

const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!rel) rel = "index.html";
    const target = join(DIST, rel);
    if (!existsSync(target) || statSync(target).isDirectory()) {
      return new Response("Not Found", { status: 404 });
    }
    return new Response(Bun.file(target), {
      headers: { "content-type": MIME[extname(target)] ?? "application/octet-stream" },
    });
  },
});

const browser = await chromium.launch({
  headless: true,
  executablePath: resolveChromiumExecutable(),
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });

  const root = process.env.APPBENCH_TEST_URL || `http://127.0.0.1:${server.port}/`;
  await page.goto(root);
  for (const device of ["ipad", "se"]) {
    await page.click(`[data-dev="${device}"]`);
    await page.waitForSelector(`[data-dev="${device}"].active`);
    for (const tab of ["overview", "b03", "b04", "b05", "b06", "b07"]) {
      await page.click(`[data-tab="${tab}"]`);
      await page.waitForSelector(`[data-tab="${tab}"].active`);
      const body = await page.locator("#app table").innerText();
      const count = await page.locator("#app tbody tr").count();
      if (count !== (tab === "b07" ? 16 : 8) || /undefined|NaN|null/.test(body)) {
        throw new Error(`Invalid table for ${device} / ${tab}: ${body}`);
      }
      if (tab !== "overview") {
        const href = await page.locator("#sources a[download]").getAttribute("href");
        const response = await page.request.get(new URL(href!, root).href);
        const raw = await response.body();
        const source = await Bun.file(join(import.meta.dir, "../results/2026-12-10", href!)).bytes();
        if (!raw.equals(source)) throw new Error("Unexpected download " + href);
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(root + "#b05/ipad");
  await page.waitForSelector('[data-tab="b05"].active');
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
    throw new Error("Mobile viewport overflow");
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.click('a[href="pilot.html"]');
  await page.waitForSelector("#kpiStrip .kpi");
  const title = await page.title();
  const kpiCount = await page.locator("#kpiStrip .kpi").count();
  await page.selectOption("#fTier", "all");
  const allRowCount = await page.locator("#lbBody tr").count();

  // Verify Pareto charts render SVG points
  await page.click('button[data-tab="pareto"]');
  const svgPoints = await page.locator("svg.pareto circle").count();

  // Verify Optimization Lift tab
  await page.click('button[data-tab="lift"]');
  const liftRows = await page.locator("#liftBody tr").count();

  // Verify Authoring DX tab
  await page.click('button[data-tab="authoring"]');
  const authRows = await page.locator("#authBody tr").count();

  // Verify Registry tab
  await page.click('button[data-tab="registry"]');
  const regRows = await page.locator("#regBody tr").count();

  // Check that a measured row opens its receipt.
  await page.click('button[data-tab="leaderboard"]');
  await page.locator("#lbBody button.btn-link").first().click();
  await page.waitForSelector("#receiptModal.open");
  const modalJsonLen = ((await page.locator("#modalJson").textContent()) ?? "").length;
  await page.click("#modalClose");

  const { mkdirSync } = await import("node:fs");
  mkdirSync(SHOTS_OUT, { recursive: true });
  await page.screenshot({ path: join(SHOTS_OUT, "leaderboard.png"), fullPage: false });
  await page.click('button[data-tab="pareto"]');
  await page.screenshot({ path: join(SHOTS_OUT, "pareto.png"), fullPage: false });

  console.log(
    JSON.stringify(
      {
        ok: errors.length === 0 && allRowCount >= 45 && regRows >= 35 && svgPoints > 0 && modalJsonLen > 100,
        title,
        kpiCount,
        allRowCount,
        svgPoints,
        liftRows,
        authRows,
        regRows,
        modalJsonLen,
        consoleErrors: errors,
      },
      null,
      2,
    ),
  );
  if (errors.length > 0 || allRowCount < 45 || regRows < 35 || svgPoints === 0) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.stop(true);
}
