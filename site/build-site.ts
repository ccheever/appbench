#!/usr/bin/env bun
/**
 * AppBench Static Dashboard Site Generator (`site/`)
 *
 * Reads `results/latest.json`, `seasons/v2026.Q4.json`, and all `frameworks/* /framework.json`
 * manifests, copies captured verification screenshots into `site/dist/screenshots/`, and emits
 * a rich, self-contained, zero-external-CDN static web application (`site/dist/pilot.html`)
 * featuring:
 * - Season & Hardware provenance banner + Exact sponsorship / neutral governance disclosure
 * - Interactive filters (App, Platform, Tier 1/2/3/4 toggle defaulting to Tier 2 `good-oneshot`)
 * - Per-metric sortable leaderboards (Correctness, Startup TTID/TTFD/TTI, Bundle/Binary Size,
 *   Network LAN/LTE, Asset Cold/Warm Load, Scroll p95/hitches, Full Process-Tree Memory, Idle CPU)
 * - 2D Pareto Frontier SVG scatter plots (Startup vs. Size, Scroll p95 vs. Memory, Cost vs. Correctness)
 * - Optimization Lift (`Tier 2 -> Tier 3` delta) comparison table
 * - AI-Authoring DX tab (Pass@1, Zero-Repair Compile %, Turns, Tokens, USD Cost, LOC, Build ms)
 * - Framework Registry & Phase 0 Admission/License status matrix (all 33 frameworks)
 * - Interactive Receipt & Screenshot Drawer (blinded judge scores, evidence reasons, screenshots)
 */

import { buildPhysical } from "./physical";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DIST_DIR = join(REPO_ROOT, "site/dist");
const SHOTS_DIR = join(DIST_DIR, "screenshots");

function loadAllFrameworks() {
  const dir = join(REPO_ROOT, "frameworks");
  const out: any[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const p = join(dir, entry.name, "framework.json");
    if (existsSync(p)) out.push(JSON.parse(readFileSync(p, "utf8")));
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function main() {
  mkdirSync(SHOTS_DIR, { recursive: true });
  buildPhysical(DIST_DIR);

  const latestPath = join(REPO_ROOT, "results/latest.json");
  const seasonPath = join(REPO_ROOT, "seasons/v2026.Q4.json");
  const latest = existsSync(latestPath)
    ? JSON.parse(readFileSync(latestPath, "utf8"))
    : { seasonId: "v2026.Q4", updatedUtc: new Date().toISOString(), rows: [], models: {}, hardware: {} };
  const season = JSON.parse(readFileSync(seasonPath, "utf8"));
  const frameworks = loadAllFrameworks();

  // Copy screenshots referenced by rows into site/dist/screenshots/ and rewrite relative paths
  const rows = (latest.rows ?? []).map((row: any) => {
    if (row.cadence !== "weekly-public" || row.environmentKind !== "physical-hardware") {
      throw new Error("Only public physical runs belong in the pilot archive");
    }
    const copiedShots: Array<{ label: string; src: string }> = [];
    for (const rel of row.screenshots ?? []) {
      const abs = join(REPO_ROOT, rel);
      if (existsSync(abs)) {
        const key = `${row.appId}_${row.frameworkId}_${row.platform}_${row.tier}_${basename(rel)}`;
        cpSync(abs, join(SHOTS_DIR, key));
        copiedShots.push({ label: basename(rel, ".png").replace(/^\d+-/, ""), src: `./screenshots/${key}` });
      }
    }
    return { ...row, publicScreenshots: copiedShots };
  });

  const payload = {
    seasonId: latest.seasonId ?? season.seasonId,
    updatedUtc: latest.updatedUtc ?? new Date().toISOString(),
    lastRunId: latest.lastRunId ?? "none",
    models: latest.models ?? {},
    hardware: latest.hardware ?? {},
    budget: season.budget,
    statistics: season.statistics,
    rows,
    frameworks,
  };

  writeFileSync(join(DIST_DIR, "data.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<link rel="icon" href="data:," />
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>AppBench · Web and macOS pilot (Season ${payload.seasonId})</title>
<style>
  :root {
    --bg: #070b14;
    --surface: #0f1626;
    --surface-2: #161f33;
    --border: #23304d;
    --text: #e8eefc;
    --muted: #93a4c7;
    --accent: #38bdf8;
    --accent-2: #818cf8;
    --green: #34d399;
    --amber: #fbbf24;
    --red: #f87171;
    --purple: #c084fc;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", system-ui, sans-serif;
    background: radial-gradient(circle at 15% 0%, #111c36 0%, var(--bg) 48%);
    color: var(--text);
    min-height: 100vh;
    line-height: 1.5;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .wrap { max-width: 1380px; margin: 0 auto; padding: 28px 24px 80px; }
  header.hero {
    display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end;
    gap: 20px; padding-bottom: 24px; border-bottom: 1px solid var(--border);
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .logo {
    width: 42px; height: 42px; border-radius: 12px;
    background: linear-gradient(135deg, var(--accent), var(--accent-2));
    display: grid; place-items: center; font-weight: 800; color: #050811; font-size: 18px;
  }
  h1 { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .sub { color: var(--muted); font-size: 14px; margin-top: 4px; max-width: 720px; }
  .meta-pills { display: flex; flex-wrap: wrap; gap: 8px; }
  .pill {
    font-size: 12px; padding: 5px 10px; border-radius: 999px;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted);
  }
  .pill strong { color: var(--text); }
  .disclosure {
    margin-top: 16px; padding: 12px 16px; border-radius: 10px;
    background: rgba(56, 189, 248, 0.07); border: 1px solid rgba(56, 189, 248, 0.25);
    font-size: 13px; color: #c7d9f7;
  }
  .kpis {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 14px; margin-top: 22px;
  }
  .kpi {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 16px 18px;
  }
  .kpi .lbl { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .kpi .val { font-size: 26px; font-weight: 800; margin-top: 6px; letter-spacing: -0.02em; }
  .kpi .hint { font-size: 12px; color: var(--muted); margin-top: 4px; }
  .tabs {
    display: flex; flex-wrap: wrap; gap: 8px; margin-top: 26px;
    border-bottom: 1px solid var(--border); padding-bottom: 12px;
  }
  .tab-btn {
    background: transparent; color: var(--muted); border: 1px solid transparent;
    padding: 8px 15px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .tab-btn:hover { color: var(--text); background: var(--surface); }
  .tab-btn.active { background: var(--surface-2); color: var(--text); border-color: var(--accent); }
  .controls {
    display: flex; flex-wrap: wrap; gap: 12px; align-items: center;
    margin-top: 18px; padding: 14px 16px; background: var(--surface);
    border: 1px solid var(--border); border-radius: 12px;
  }
  .control-group { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
  select, input[type="search"] {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    padding: 6px 10px; border-radius: 8px; font-size: 13px;
  }
  .panel { margin-top: 20px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    overflow: hidden;
  }
  .card-hd {
    display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
    padding: 16px 20px; border-bottom: 1px solid var(--border);
  }
  .card-hd h2 { font-size: 16px; font-weight: 700; }
  .card-hd p { font-size: 12px; color: var(--muted); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { padding: 11px 14px; text-align: left; border-bottom: 1px solid rgba(35, 48, 77, 0.65); white-space: nowrap; }
  th {
    font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted);
    background: rgba(22, 31, 51, 0.7); cursor: pointer; user-select: none;
  }
  th:hover { color: var(--text); }
  tbody tr:hover { background: rgba(56, 189, 248, 0.05); }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .badge {
    display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700;
    padding: 3px 8px; border-radius: 999px; letter-spacing: 0.02em;
  }
  .b-qual { background: rgba(52, 211, 153, 0.14); color: var(--green); border: 1px solid rgba(52, 211, 153, 0.35); }
  .b-part { background: rgba(251, 191, 36, 0.14); color: var(--amber); border: 1px solid rgba(251, 191, 36, 0.35); }
  .b-fail { background: rgba(248, 113, 113, 0.14); color: var(--red); border: 1px solid rgba(248, 113, 113, 0.35); }
  .b-exact { background: rgba(56, 189, 248, 0.16); color: var(--accent); border: 1px solid rgba(56, 189, 248, 0.4); }
  .b-tier { background: rgba(129, 140, 248, 0.14); color: var(--accent-2); border: 1px solid rgba(129, 140, 248, 0.3); }
  .b-muted { background: rgba(147, 164, 199, 0.12); color: var(--muted); border: 1px solid rgba(147, 164, 199, 0.25); }
  .fw-name { font-weight: 700; color: var(--text); }
  .fw-sub { font-size: 11px; color: var(--muted); display: block; }
  .best-cell { color: var(--green); font-weight: 700; }
  .charts-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(460px, 1fr));
    gap: 18px;
  }
  .chart-box { padding: 18px; }
  svg.pareto { width: 100%; height: 320px; background: #0a1020; border-radius: 10px; border: 1px solid var(--border); }
  .btn-link {
    background: var(--surface-2); border: 1px solid var(--border); color: var(--accent);
    padding: 4px 9px; border-radius: 6px; font-size: 12px; cursor: pointer;
  }
  .btn-link:hover { border-color: var(--accent); }
  .modal-bg {
    position: fixed; inset: 0; background: rgba(3, 6, 14, 0.78); backdrop-filter: blur(4px);
    display: none; align-items: center; justify-content: center; padding: 24px; z-index: 50;
  }
  .modal-bg.open { display: flex; }
  .modal {
    background: var(--surface); border: 1px solid var(--border); border-radius: 14px;
    max-width: 980px; width: 100%; max-height: 90vh; overflow-y: auto; padding: 24px;
  }
  .shot-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; margin-top: 14px; }
  .shot-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
  .shot-card img { width: 100%; display: block; border-bottom: 1px solid var(--border); }
  .shot-card .cap { padding: 8px 10px; font-size: 12px; color: var(--muted); }
  pre.json-view {
    margin-top: 14px; padding: 14px; background: #070b14; border: 1px solid var(--border);
    border-radius: 8px; overflow-x: auto; font-size: 12px; color: #cbd5e1;
  }
  .delta-pos { color: var(--green); font-weight: 700; }
  .delta-neg { color: var(--red); font-weight: 700; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="wrap">
  <header class="hero">
    <div>
      <div class="brand">
        <div class="logo">AB</div>
        <div>
          <h1>AppBench · Web and macOS pilot</h1>
          <div class="sub"><a href="./">← Physical iOS results</a> · <a href="data.json">Download pilot data</a> · <a href="https://github.com/ccheever/appbench">Source</a></div>
        </div>
      </div>
    </div>
    <div class="meta-pills" id="metaPills"></div>
  </header>

  <div class="disclosure">
    Exact operates and sponsors AppBench. This preliminary run covers Pocket Launch and Ever Cart. Compare rows on the same platform and tier. Some builds used development versions. Build failures include infrastructure errors, and a pilot score does not establish a season ranking.
  </div>

  <section class="kpis" id="kpiStrip"></section>

  <nav class="tabs" id="mainTabs">
    <button class="tab-btn active" data-tab="leaderboard">Pilot results</button>
    <button class="tab-btn" data-tab="pareto">2D Pareto Frontiers</button>
    <button class="tab-btn" data-tab="lift">Optimization Lift (Tier 2 &rarr; 3)</button>
    <button class="tab-btn" data-tab="authoring">AI-Authoring DX</button>
    <button class="tab-btn" data-tab="registry">Framework Registry (${frameworks.length})</button>
  </nav>

  <div class="controls" id="filterBar">
    <div class="control-group">
      <label for="fApp">App:</label>
      <select id="fApp"></select>
    </div>
    <div class="control-group">
      <label for="fPlatform">Platform:</label>
      <select id="fPlatform"></select>
    </div>
    <div class="control-group">
      <label for="fTier">Tier:</label>
      <select id="fTier">
        <option value="all">All Tiers (1–3)</option>
        <option value="cheap-oneshot">Tier 1 — Cheap One-Shot (Muse Spark 1.3)</option>
        <option value="good-oneshot" selected>Tier 2 — Frontier One-Shot (Claude Opus 5.5 · Default)</option>
        <option value="good-optimized">Tier 3 — Frontier Optimized (Claude Opus 5.5)</option>
      </select>
    </div>
    <div class="control-group">
      <label for="fQual">Qualification:</label>
      <select id="fQual">
        <option value="all">Show All (Qualified + Partial + DNF)</option>
        <option value="QUALIFIED">Qualified Only (&ge; 90% + 100% P0)</option>
      </select>
    </div>
  </div>

  <section class="panel" id="tab-leaderboard">
    <div class="card">
      <div class="card-hd">
        <div>
          <h2>Per-Metric Pilot results</h2>
          <p>No fake composite score — click any column header to sort. Qualified cells (&ge; 90% correctness &amp; 100% P0) highlight the best number in green. Partial/DNF cells are transparently shown with badges.</p>
        </div>
        <div id="rowCountLabel" style="font-size:12px;color:var(--muted)"></div>
      </div>
      <div class="table-wrap">
        <table id="lbTable">
          <thead>
            <tr>
              <th data-sort="frameworkDisplayName">Framework</th>
              <th data-sort="appId">App</th>
              <th data-sort="platform">Platform</th>
              <th data-sort="tier">Tier</th>
              <th data-sort="qualification">Status</th>
              <th data-sort="correctness" class="num">Correctness</th>
              <th data-sort="ttfd" class="num">Cold Ready / TTFD</th>
              <th data-sort="tti" class="num">Real-Input TTI</th>
              <th data-sort="size" class="num">Bundle / App Size</th>
              <th data-sort="netLte" class="num">LTE API Load</th>
              <th data-sort="imgCold" class="num">Cold Images</th>
              <th data-sort="scrollP95" class="num">Scroll p95</th>
              <th data-sort="memPeak" class="num">Peak Mem</th>
              <th>Receipts</th>
            </tr>
          </thead>
          <tbody id="lbBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="panel hidden" id="tab-pareto">
    <div class="charts-grid">
      <div class="card">
        <div class="card-hd">
          <div>
            <h2>Pareto: Cold Ready Time vs. Bundle / Download Size</h2>
            <p>Bottom-left is ideal (faster startup + smaller payload). Exposes heavyweight runtimes.</p>
          </div>
        </div>
        <div class="chart-box" id="chartStartupSize"></div>
      </div>
      <div class="card">
        <div class="card-hd">
          <div>
            <h2>Pareto: Correctness % vs. Total AI Authoring Cost (USD)</h2>
            <p>Top-left is ideal (higher spec fidelity for fewer tokens &amp; dollars).</p>
          </div>
        </div>
        <div class="chart-box" id="chartCorrectCost"></div>
      </div>
    </div>
  </section>

  <section class="panel hidden" id="tab-lift">
    <div class="card">
      <div class="card-hd">
        <div>
          <h2>Optimization Lift (Tier 2 One-Shot &rarr; Tier 3 Optimized)</h2>
          <p>Measures "fast by default" vs. "fast only after budgeted optimization" — delta in correctness, startup, bundle size, and LOC.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Framework</th>
              <th>App</th>
              <th>Platform</th>
              <th class="num">Tier 2 Correctness</th>
              <th class="num">Tier 3 Correctness</th>
              <th class="num">Tier 2 Ready (ms)</th>
              <th class="num">Tier 3 Ready (ms)</th>
              <th class="num">Speedup &Delta;</th>
              <th class="num">Size &Delta;</th>
              <th class="num">LOC &Delta;</th>
            </tr>
          </thead>
          <tbody id="liftBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="panel hidden" id="tab-authoring">
    <div class="card">
      <div class="card-hd">
        <div>
          <h2>AI-Authoring Developer Experience (DX)</h2>
          <p>Zero-repair compile rate, turns, tokens, total USD cost, release build latency, and non-empty LOC across Muse Spark 1.3 and Claude Opus 5.5.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Framework</th>
              <th>App</th>
              <th>Platform</th>
              <th>Tier</th>
              <th>Model</th>
              <th class="num">1st-Try Build</th>
              <th class="num">Turns</th>
              <th class="num">LOC</th>
              <th class="num">Tokens</th>
              <th class="num">Cost (USD)</th>
              <th class="num">Build (ms)</th>
              <th class="num">Correctness</th>
            </tr>
          </thead>
          <tbody id="authBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="panel hidden" id="tab-registry">
    <div class="card">
      <div class="card-hd">
        <div>
          <h2>Complete Framework Admission &amp; License Registry</h2>
          <p>Phase 0 mechanical lifecycle (<code>tracked</code> / <code>candidate</code> / <code>license-blocked</code> / <code>retired</code>). Zero display-name guessing.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Framework</th>
              <th>Category</th>
              <th>State</th>
              <th>License Audit</th>
              <th>Pinned Version</th>
              <th>Supported Platforms</th>
              <th>Architecture</th>
            </tr>
          </thead>
          <tbody id="regBody"></tbody>
        </table>
      </div>
    </div>
  </section>
</div>

<div class="modal-bg" id="receiptModal">
  <div class="modal">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;">
      <h2 id="modalTitle" style="font-size:18px;">Run Receipt</h2>
      <button class="btn-link" id="modalClose">Close &times;</button>
    </div>
    <div id="modalMeta" style="margin-top:8px;font-size:13px;color:var(--muted);"></div>
    <div id="modalJudges" style="margin-top:12px;"></div>
    <div class="shot-grid" id="modalShots"></div>
    <pre class="json-view" id="modalJson"></pre>
  </div>
</div>

<script>
const DATA = ${JSON.stringify(payload).replaceAll("<", "\\u003c")};

const fmt = (v, suffix = "", digits = 1) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : Number(v).toFixed(digits) + suffix;

const getSizeVal = (r) => {
  const b = r.metrics?.binarySize;
  if (!b) return null;
  if (b.zippedDownloadMb !== undefined) return { val: b.zippedDownloadMb, unit: "MB zip", sortKey: b.zippedDownloadMb * 1024 };
  if (b.totalGzipKb !== undefined) return { val: b.totalGzipKb, unit: "KB gz", sortKey: b.totalGzipKb };
  return null;
};

const getReadyMs = (r) => r.metrics?.startup?.ttfdMedianMs ?? r.metrics?.startup?.coldLaunchToFirstApiMedianMs ?? r.metrics?.startup?.coldLaunchProcessReadyMedianMs ?? null;

let sortCol = "correctness";
let sortAsc = false;

function init() {
  // Meta pills
  const pills = document.getElementById("metaPills");
  pills.innerHTML = [
    \`<span class="pill">Season <strong>\${DATA.seasonId}</strong></span>\`,
    \`<span class="pill">Tier 1 <strong>\${DATA.models.tier1Cheap || "Muse Spark 1.3"}</strong></span>\`,
    \`<span class="pill">Tier 2/3 <strong>\${DATA.models.tier2Good || "Claude Opus 5.5"}</strong></span>\`,
    \`<span class="pill">Judges <strong>GPT-6.2-Sol + Gemini-4-Neon</strong></span>\`,
    \`<span class="pill">Updated <strong>\${DATA.updatedUtc.slice(0, 16).replace("T", " ")} UTC</strong></span>\`,
  ].join("");

  // KPIs
  const rows = DATA.rows;
  const qualCount = rows.filter((r) => r.qualification === "QUALIFIED").length;
  const builtCount = rows.filter((r) => r.authoring?.buildSuccess).length;
  const totalCost = rows.reduce((s, r) => s + (r.authoring?.costUsd ?? 0), 0);
  const fwsMeasured = new Set(rows.map((r) => r.frameworkId)).size;
  document.getElementById("kpiStrip").innerHTML = [
    { lbl: "Measured Cells", val: rows.length, hint: \`Across \${fwsMeasured} frameworks &amp; 3 AI tiers\` },
    { lbl: "Release Build Success", val: \`\${builtCount}/\${rows.length}\`, hint: rows.length ? \`\${Math.round((builtCount / rows.length) * 100)}% clean release compiles\` : "Pending" },
    { lbl: "Qualified (&ge;90% + P0)", val: qualCount, hint: "Passed automated + blinded 2-judge panel" },
    { lbl: "Reported pilot cost", val: \`$\${totalCost.toFixed(2)}\`, hint: \`Soft weekly cap: $\${DATA.budget?.weeklySoftCapUsd ?? 500}\` },
    { lbl: "Registry Frameworks", val: DATA.frameworks.length, hint: \`\${DATA.frameworks.filter((f) => f.admissionState === "tracked").length} tracked · \${DATA.frameworks.filter((f) => f.admissionState === "candidate").length} candidate\` },
  ].map((k) => \`<div class="kpi"><div class="lbl">\${k.lbl}</div><div class="val">\${k.val}</div><div class="hint">\${k.hint}</div></div>\`).join("");

  // Populate filter dropdowns
  const apps = [...new Set(rows.map((r) => r.appId))].sort();
  const platforms = [...new Set(rows.map((r) => r.platform))].sort();
  document.getElementById("fApp").innerHTML = \`<option value="all">All Apps (\${apps.length})</option>\` + apps.map((a) => \`<option value="\${a}">\${a}</option>\`).join("");
  document.getElementById("fPlatform").innerHTML = \`<option value="all">All Platforms (\${platforms.length})</option>\` + platforms.map((p) => \`<option value="\${p}">\${p}</option>\`).join("");

  // Tab switching
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      document.querySelectorAll(".panel").forEach((p) => p.classList.add("hidden"));
      document.getElementById("tab-" + tab).classList.remove("hidden");
      document.getElementById("filterBar").classList.toggle("hidden", tab === "registry");
      renderAll();
    });
  });

  ["fApp", "fPlatform", "fTier", "fQual"].forEach((id) =>
    document.getElementById(id).addEventListener("change", renderAll),
  );

  document.querySelectorAll("#lbTable th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const col = th.dataset.sort;
      if (sortCol === col) sortAsc = !sortAsc;
      else {
        sortCol = col;
        sortAsc = !["correctness"].includes(col);
      }
      renderLeaderboard();
    });
  });

  document.getElementById("modalClose").addEventListener("click", () =>
    document.getElementById("receiptModal").classList.remove("open"),
  );
  document.getElementById("receiptModal").addEventListener("click", (e) => {
    if (e.target.id === "receiptModal") e.target.classList.remove("open");
  });

  renderRegistry();
  renderAll();
}

function getFilteredRows() {
  const app = document.getElementById("fApp").value;
  const plat = document.getElementById("fPlatform").value;
  const tier = document.getElementById("fTier").value;
  const qual = document.getElementById("fQual").value;
  return DATA.rows.filter((r) => {
    if (app !== "all" && r.appId !== app) return false;
    if (plat !== "all" && r.platform !== plat) return false;
    if (tier !== "all" && r.tier !== tier) return false;
    if (qual !== "all" && r.qualification !== qual) return false;
    return true;
  });
}

function qualBadge(q, pct) {
  if (q === "QUALIFIED") return \`<span class="badge b-qual">QUALIFIED</span>\`;
  if (q === "PARTIAL") return \`<span class="badge b-part">PARTIAL (\${Math.round(pct)}%)</span>\`;
  return \`<span class="badge b-fail">\${q}</span>\`;
}

function renderLeaderboard() {
  const rows = [...getFilteredRows()];
  document.getElementById("rowCountLabel").textContent = \`Showing \${rows.length} of \${DATA.rows.length} measured cells\`;

  const valFor = (r, col) => {
    switch (col) {
      case "frameworkDisplayName": return r.frameworkDisplayName;
      case "appId": return r.appId;
      case "platform": return r.platform;
      case "tier": return r.tier;
      case "qualification": return r.qualification;
      case "correctness": return r.correctness?.totalPct ?? -1;
      case "ttfd": return getReadyMs(r) ?? 1e9;
      case "tti": return r.metrics?.startup?.ttiMedianMs ?? 1e9;
      case "size": return getSizeVal(r)?.sortKey ?? 1e9;
      case "netLte": return r.metrics?.network?.lteTypicalApiMs ?? 1e9;
      case "imgCold": return r.metrics?.assets?.coldImagesCompleteMs ?? 1e9;
      case "scrollP95": return r.metrics?.scrollAndResize?.frameP95Ms ?? 1e9;
      case "memPeak": return r.metrics?.memory?.peakMb ?? 1e9;
      default: return 0;
    }
  };

  rows.sort((a, b) => {
    const va = valFor(a, sortCol);
    const vb = valFor(b, sortCol);
    if (typeof va === "string") return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    return sortAsc ? va - vb : vb - va;
  });

  // Identify best values among QUALIFIED rows for highlighting
  const qualRows = rows.filter((r) => r.qualification === "QUALIFIED");
  const bestReady = Math.min(...qualRows.map((r) => getReadyMs(r) ?? Infinity));
  const bestSize = Math.min(...qualRows.map((r) => getSizeVal(r)?.sortKey ?? Infinity));
  const bestMem = Math.min(...qualRows.map((r) => r.metrics?.memory?.peakMb ?? Infinity));

  const body = document.getElementById("lbBody");
  body.innerHTML = rows.map((r, i) => {
    const ready = getReadyMs(r);
    const sz = getSizeVal(r);
    const isExact = r.frameworkCategory === "exact3";
    const isQual = r.qualification === "QUALIFIED";
    return \`<tr>
      <td>
        <span class="fw-name">\${r.frameworkDisplayName}</span>
        \${isExact ? '<span class="badge b-exact" style="margin-left:6px">Exact3</span>' : ''}
        <span class="fw-sub">\${r.frameworkVersion} · \${r.authoring?.loc ?? 0} LOC</span>
      </td>
      <td>\${r.appId}</td>
      <td><span class="badge b-muted">\${r.platform}</span></td>
      <td><span class="badge b-tier">\${r.tier}</span></td>
      <td>\${qualBadge(r.qualification, r.correctness?.totalPct ?? 0)}</td>
      <td class="num"><strong>\${fmt(r.correctness?.totalPct, "%", 1)}</strong><span class="fw-sub">A:\${fmt(r.correctness?.layerAPct, "", 0)} B:\${r.correctness?.layerBPct !== null ? fmt(r.correctness?.layerBPct, "", 0) : "held"}</span></td>
      <td class="num \${isQual && ready === bestReady ? "best-cell" : ""}">\${fmt(ready, " ms", 1)}</td>
      <td class="num">\${fmt(r.metrics?.startup?.ttiMedianMs, " ms", 1)}</td>
      <td class="num \${isQual && sz?.sortKey === bestSize ? "best-cell" : ""}">\${sz ? fmt(sz.val, " " + sz.unit, 1) : "—"}</td>
      <td class="num">\${fmt(r.metrics?.network?.lteTypicalApiMs, " ms", 1)}</td>
      <td class="num">\${fmt(r.metrics?.assets?.coldImagesCompleteMs, " ms", 1)}</td>
      <td class="num">\${fmt(r.metrics?.scrollAndResize?.frameP95Ms, " ms", 1)}</td>
      <td class="num \${isQual && r.metrics?.memory?.peakMb === bestMem ? "best-cell" : ""}">\${fmt(r.metrics?.memory?.peakMb, " MB", 1)}</td>
      <td><button class="btn-link" onclick="openReceipt(\${DATA.rows.indexOf(r)})">Inspect</button></td>
    </tr>\`;
  }).join("");
}

function renderScatter(containerId, points, xLabel, yLabel, opts = {}) {
  const box = document.getElementById(containerId);
  if (!points.length) {
    box.innerHTML = '<div style="padding:40px;text-align:center;color:var(--muted)">No points match current filters.</div>';
    return;
  }
  const W = 580, H = 330, P = 56;
  const tx = (v) => (opts.logX ? Math.log10(Math.max(1, v)) : v);
  const xs = points.map((p) => tx(p.x));
  const ys = points.map((p) => p.y);
  const minX = opts.logX ? Math.floor(Math.min(...xs)) : 0;
  const maxX = (opts.logX ? Math.ceil(Math.max(...xs)) : Math.max(...xs) * 1.15) || 1;
  const minY = 0, maxY = Math.max(...ys) * 1.15 || 1;
  const sx = (v) => P + ((tx(v) - minX) / Math.max(0.001, maxX - minX)) * (W - P - 76);
  const sy = (v) => H - P - ((v - minY) / Math.max(0.001, maxY - minY)) * (H - P - 24);

  // Subtle grid ticks
  const grid = [];
  for (let i = 0; i <= 4; i++) {
    const gy = H - P - (i / 4) * (H - P - 24);
    const val = (minY + (i / 4) * (maxY - minY)).toFixed(0);
    grid.push(\`<line x1="\${P}" y1="\${gy}" x2="\${W - 18}" y2="\${gy}" stroke="#1e293b" stroke-dasharray="3 3" /><text x="\${P - 8}" y="\${gy + 3}" text-anchor="end" fill="#64748b" font-size="10">\${val}</text>\`);
  }
  if (opts.logX) {
    for (let e = minX; e <= maxX; e++) {
      const gx = P + ((e - minX) / Math.max(0.001, maxX - minX)) * (W - P - 76);
      const lbl = e >= 3 ? (Math.pow(10, e - 3) + "MB") : (Math.pow(10, e) + "KB");
      grid.push(\`<line x1="\${gx}" y1="18" x2="\${gx}" y2="\${H - P}" stroke="#1e293b" stroke-dasharray="3 3" /><text x="\${gx}" y="\${H - P + 14}" text-anchor="middle" fill="#64748b" font-size="10">\${lbl}</text>\`);
    }
  } else {
    for (let i = 0; i <= 4; i++) {
      const gx = P + (i / 4) * (W - P - 76);
      const val = (minX + (i / 4) * (maxX - minX)).toFixed(2);
      grid.push(\`<text x="\${gx}" y="\${H - P + 14}" text-anchor="middle" fill="#64748b" font-size="10">$\${val}</text>\`);
    }
  }

  // Only label distinct framework centroids or max 10 non-overlapping labels to keep SVG super crisp
  const labeled = new Set();
  const placedLabels = [];
  const circles = points.map((p) => {
    const cx = sx(p.x), cy = sy(p.y);
    const fill = p.isExact ? "#38bdf8" : p.qual === "QUALIFIED" ? "#34d399" : "#fbbf24";
    let labelEl = "";
    const tooClose = placedLabels.some(([lx, ly]) => Math.abs(lx - cx) < 62 && Math.abs(ly - cy) < 13);
    if (!labeled.has(p.short) && !tooClose) {
      labeled.add(p.short);
      placedLabels.push([cx, cy]);
      labelEl = \`<text x="\${(cx + 8).toFixed(1)}" y="\${(cy + 3.5).toFixed(1)}" fill="#cbd5e1" font-size="10">\${p.short}</text>\`;
    }
    return \`<g><circle cx="\${cx.toFixed(1)}" cy="\${cy.toFixed(1)}" r="6" fill="\${fill}" fill-opacity="0.88" stroke="#070b14" stroke-width="1.5"><title>\${p.label}: x=\${p.x.toFixed(2)}, y=\${p.y.toFixed(1)}</title></circle>\${labelEl}</g>\`;
  }).join("");

  box.innerHTML = \`<svg class="pareto" viewBox="0 0 \${W} \${H}">
    \${grid.join("")}
    <line x1="\${P}" y1="\${H - P}" x2="\${W - 18}" y2="\${H - P}" stroke="#334155" />
    <line x1="\${P}" y1="18" x2="\${P}" y2="\${H - P}" stroke="#334155" />
    <text x="\${W / 2}" y="\${H - 12}" text-anchor="middle" fill="#93a4c7" font-size="11">\${xLabel}</text>
    <text x="14" y="\${H / 2}" text-anchor="middle" fill="#93a4c7" font-size="11" transform="rotate(-90 14 \${H / 2})">\${yLabel}</text>
    \${circles}
  </svg>
  <div style="display:flex;gap:14px;margin-top:8px;font-size:11px;color:var(--muted)">
    <span><span style="color:#38bdf8">&#9679;</span> Exact3</span>
    <span><span style="color:#34d399">&#9679;</span> Competitor (Qualified)</span>
    <span><span style="color:#fbbf24">&#9679;</span> Competitor (Partial)</span>
    <span style="margin-left:auto">Hover any dot for exact cell receipt</span>
  </div>\`;
}

function renderPareto() {
  const rows = getFilteredRows().filter((r) => r.authoring?.buildSuccess);
  const p1 = rows
    .map((r) => ({
      x: getSizeVal(r)?.sortKey ?? null,
      y: getReadyMs(r),
      label: \`\${r.frameworkDisplayName} (\${r.appId}/\${r.platform}/\${r.tier})\`,
      short: r.frameworkId.replace("exact3-", "e3-").slice(0, 14),
      isExact: r.frameworkCategory === "exact3",
      qual: r.qualification,
    }))
    .filter((p) => p.x !== null && p.y !== null);

  const p2 = rows.map((r) => ({
    x: r.authoring?.costUsd ?? 0,
    y: r.correctness?.totalPct ?? 0,
    label: \`\${r.frameworkDisplayName} (\${r.tier})\`,
    short: r.frameworkId.replace("exact3-", "e3-").slice(0, 14),
    isExact: r.frameworkCategory === "exact3",
    qual: r.qualification,
  }));

  renderScatter("chartStartupSize", p1, "Bundle / App Size (log10 KB — smaller is better)", "Cold Ready / TTFD (ms — lower is better)", { logX: true });
  renderScatter("chartCorrectCost", p2, "Authoring + Judge Cost (USD — lower is better)", "Spec Correctness (% — higher is better)", { logX: false });
}

function renderLift() {
  const byKey = new Map();
  for (const r of DATA.rows) {
    const k = \`\${r.appId}|\${r.platform}|\${r.frameworkId}\`;
    const pair = byKey.get(k) || {};
    pair[r.tier] = r;
    byKey.set(k, pair);
  }
  const appF = document.getElementById("fApp").value;
  const platF = document.getElementById("fPlatform").value;
  const html = [];
  for (const [, pair] of byKey) {
    const t2 = pair["good-oneshot"];
    const t3 = pair["good-optimized"];
    if (!t2 || !t3) continue;
    if (appF !== "all" && t2.appId !== appF) continue;
    if (platF !== "all" && t2.platform !== platF) continue;
    const r2 = getReadyMs(t2), r3 = getReadyMs(t3);
    const speedDelta = r2 && r3 ? ((r2 - r3) / r2) * 100 : null;
    const s2 = getSizeVal(t2)?.sortKey, s3 = getSizeVal(t3)?.sortKey;
    const sizeDelta = s2 && s3 ? ((s3 - s2) / s2) * 100 : null;
    const locDelta = (t3.authoring?.loc ?? 0) - (t2.authoring?.loc ?? 0);
    html.push(\`<tr>
      <td><span class="fw-name">\${t2.frameworkDisplayName}</span></td>
      <td>\${t2.appId}</td>
      <td>\${t2.platform}</td>
      <td class="num">\${fmt(t2.correctness?.totalPct, "%", 1)}</td>
      <td class="num">\${fmt(t3.correctness?.totalPct, "%", 1)}</td>
      <td class="num">\${fmt(r2, " ms", 1)}</td>
      <td class="num">\${fmt(r3, " ms", 1)}</td>
      <td class="num \${speedDelta !== null ? (speedDelta >= 0 ? "delta-pos" : "delta-neg") : ""}">\${speedDelta !== null ? (speedDelta >= 0 ? "+" : "") + speedDelta.toFixed(1) + "% faster" : "—"}</td>
      <td class="num">\${sizeDelta !== null ? (sizeDelta >= 0 ? "+" : "") + sizeDelta.toFixed(1) + "%" : "—"}</td>
      <td class="num">\${locDelta >= 0 ? "+" : ""}\${locDelta}</td>
    </tr>\`);
  }
  document.getElementById("liftBody").innerHTML = html.join("") || '<tr><td colspan="10" style="text-align:center;color:var(--muted);padding:24px">No paired Tier 2 / Tier 3 rows for selected filters.</td></tr>';
}

function renderAuthoring() {
  const rows = getFilteredRows();
  document.getElementById("authBody").innerHTML = rows.map((r) => \`<tr>
    <td><span class="fw-name">\${r.frameworkDisplayName}</span></td>
    <td>\${r.appId}</td>
    <td>\${r.platform}</td>
    <td><span class="badge b-tier">\${r.tier}</span></td>
    <td>\${r.authoring?.modelSnapshotId ?? "—"}</td>
    <td class="num">\${r.authoring?.zeroRepairCompile ? '<span class="badge b-qual">YES</span>' : r.authoring?.buildSuccess ? '<span class="badge b-part">REPAIRED</span>' : '<span class="badge b-fail">NO</span>'}</td>
    <td class="num">\${r.authoring?.turnsUsed ?? "—"}</td>
    <td class="num">\${r.authoring?.loc ?? "—"}</td>
    <td class="num">\${(r.authoring?.totalTokens ?? 0).toLocaleString()}</td>
    <td class="num">$\${(r.authoring?.costUsd ?? 0).toFixed(3)}</td>
    <td class="num">\${r.authoring?.releaseBuildMs ?? "—"}</td>
    <td class="num"><strong>\${fmt(r.correctness?.totalPct, "%", 1)}</strong></td>
  </tr>\`).join("");
}

function renderRegistry() {
  document.getElementById("regBody").innerHTML = DATA.frameworks.map((f) => {
    const stCls = f.admissionState === "tracked" ? "b-qual" : f.admissionState === "candidate" ? "b-part" : "b-fail";
    const licCls = f.licenseAudit?.status === "clear" ? "b-qual" : f.licenseAudit?.status === "pending" ? "b-part" : "b-fail";
    return \`<tr>
      <td><code>\${f.id}</code></td>
      <td><span class="fw-name">\${f.displayName}</span></td>
      <td>\${f.category}</td>
      <td><span class="badge \${stCls}">\${f.admissionState}</span></td>
      <td><span class="badge \${licCls}">\${f.licenseAudit?.status ?? "pending"} (\${f.licenseAudit?.spdx ?? "?"})</span></td>
      <td>\${f.pinnedRelease?.version ?? "unpinned"}</td>
      <td>\${(f.platforms || []).join(", ") || "(pending verify)"}</td>
      <td style="white-space:normal;max-width:340px;color:var(--muted)">\${f.architecture}</td>
    </tr>\`;
  }).join("");
}

window.openReceipt = (idx) => {
  const r = DATA.rows[idx];
  if (!r) return;
  document.getElementById("modalTitle").textContent = \`\${r.frameworkDisplayName} · \${r.appId} (\${r.platform} / \${r.tier})\`;
  document.getElementById("modalMeta").innerHTML = \`Run ID: <code>\${r.runId}</code> · Cache Key: <code>\${r.cacheKey}</code> · Qualification: <strong>\${r.qualification}</strong> (\${fmt(r.correctness?.totalPct, "%", 1)})\`;
  const jHtml = (r.judgeDetails || []).map((j) => \`<span class="pill" style="margin-right:6px">\${j.modelSnapshotId}: <strong>\${j.scorePct}%</strong></span>\`).join("");
  const reasons = (r.correctness?.reasons || []).map((x) => \`<div style="margin-top:6px;color:var(--amber);font-size:12px">&bull; \${x}</div>\`).join("");
  document.getElementById("modalJudges").innerHTML = jHtml + reasons;
  document.getElementById("modalShots").innerHTML = (r.publicScreenshots || []).map((s) =>
    \`<div class="shot-card"><img src="\${s.src}" alt="\${s.label}" /><div class="cap">\${s.label}</div></div>\`,
  ).join("");
  document.getElementById("modalJson").textContent = JSON.stringify(r, null, 2);
  document.getElementById("receiptModal").classList.add("open");
};

function renderAll() {
  renderLeaderboard();
  renderPareto();
  renderLift();
  renderAuthoring();
}

init();
</script>
</body>
</html>
`;

  writeFileSync(join(DIST_DIR, "pilot.html"), html, "utf8");
  console.log(`[appbench-site] Built ${join(DIST_DIR, "pilot.html")} (${rows.length} rows, ${frameworks.length} frameworks).`);
}

main();
