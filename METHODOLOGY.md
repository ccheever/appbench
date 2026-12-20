# AppBench Methodology Charter

**Current Season:** `v2026.Q4` (Draft / Phase 0 Freeze Pending)
**Sponsor & Operator:** Exact (with neutral governance — see §1)

All methodology changes are pre-registered before a Season opens and announced publicly at least **14 days** before taking effect.

---

## 1. Governance & Conflict-of-Interest Policy

1. **Disclosure:** Exact funds the build fleet, physical hardware bench, and weekly API budget for AppBench. Every results bundle and dashboard page prominently discloses this sponsorship.
2. **Equal Rules for Every Framework:** Exact3 (`Exact3 (Contract + TS + .ibx.ts + Rust)` and `Exact3 Native (Contract + Rust)`) follows the **identical** release-tagging, starter-plumbing, qualification, hardware, and statistical rules as every external framework.
   - Public weekly runs (`Cadence A`) evaluate Exact3 strictly on its **latest tagged public release**, never on unreleased branches or `main` HEAD.
   - Internal development / branch iteration runs (`Cadence B`) live outside this repository and are **never published** to the public AppBench leaderboard.
   - The two Exact3 rows are ranked independently; no UI element or claim may combine them into a "best-of-two" badge.
3. **Neutral Participation:** Contributions use **DCO (`Signed-off-by`)**, never a CLA. Opt-in framework maintainers hold `CODEOWNERS` authority over `frameworks/<id>/` and `apps/*/<id>/maintainer-ref/**`.
4. **Public Dispute Log:** Methodology disputes and correction requests are tracked in public GitHub issues with dated rulings and full revision history in `METHODOLOGY.md`.

---

## 2. Framework Admission, Identity & License Audit Gate

No framework is ever admitted by display-name search or LLM discovery. Every framework transitions through a deterministic 3-state lifecycle:

| State | Criteria | Leaderboard Display |
|---|---|---|
| **`candidate`** | Human-supplied canonical upstream repo URL, package/SDK ID, release tag/commit SHA, and claimed target platforms. | Not scored (`Pending verification`) |
| **`tracked`** | All 4 gates pass: (1) public tagged release; (2) **SDK license audit clear** (no benchmark-publication gag clauses / DeWitt clauses or receipt-redistribution bans); (3) Release-plumbing starter template builds a clean signed Release artifact via CLI; (4) official public docs/skill pack available for builder models. Maintainers notified to confirm `framework.json`. | Scored on officially supported platforms only (`Unsupported` elsewhere) |
| **`license-blocked`** | SDK license or EULA prohibits publishing benchmark results or reproducing builds. | Listed as `License-blocked` (never vendored, never `0`) |
| **`retired`** | No public release for 12 months, or fails to build for 2 consecutive seasons. | Archived with last green date |

> **Harness-failure rule:** If our own starter template fails to build a clean signed Release artifact, that is a harness defect — never recorded as a competitor `DNF`.

---

## 3. Release-Plumbing-Only Starter Scaffolds

Every `tracked` framework receives one minimal starter template under `frameworks/<id>/starter/`. Starter templates are **strictly limited to Release build plumbing**:
- Project manifest, signing configuration, bundle/application ID, and CLI Release build script.
- Injection of `APPBENCH_FIXTURE_BASE_URL` and `APPBENCH_RUN_NONCE`.
- Minimal empty entry screen exposing the root accessibility/test identifier.

Starter templates **MUST NOT** pre-wire image caches, virtualized list libraries, state managers, navigation shells, or performance tuning helpers. All framework idioms live in each framework's public docs/skill bundle. Starter templates are publicly audited before each Season freezes.

---

## 4. Authoring Tiers & Model Pinning

Model snapshot IDs are frozen per Season (`seasons/<season>.json`). Floating aliases (`latest`) are forbidden.

| Tier | ID | Builder | Protocol | Samples per Wave 1 Anchor |
|---|---|---|---|---|
| **Tier 1** | `cheap-oneshot` | Pinned cheap model (`Muse Spark 1.3 Contributor` in `v2026.Q4`) + weekly 2nd-family mini check | 1 generation pass + up to 3 compiler-stderr-only repair micro-turns. Zero runtime inspection or perf telemetry. | `N ≥ 5` independent attempts (report Pass@1 + median) |
| **Tier 2** | `good-oneshot` | Pinned frontier model (`Claude Opus 5.5` in `v2026.Q4`) | Bounded agentic implementation (max 35 turns / 25 min), compile + smoke-launch check only. Strictly forbidden from reading perf telemetry. **(Default public view.)** | `N ≥ 3` independent attempts (report median + pass rate) |
| **Tier 3** | `good-optimized` | Same frontier snapshot as Tier 2 | Starts from the median-qualifying Tier 2 commit. Receives standardized Tier 2 perf telemetry packet and runs up to `K = 10` measure→edit→verify rounds (60 min cap). Automatic revert on correctness regression. Measures *performance achieved under a fixed optimization budget*. | Single optimization trajectory from median Tier 2 |
| **Tier 4** | `maintainer-ref` / `community-ref` | Human experts via public PR | Builds against identical pinned public SDK release, frozen spec + rotated season parameters, and §5/§6 gates. | 1 current official artifact per `(app, framework, platform)` (prior versions archived) |

### Tier 4 Hard Guardrails
1. **Public released SDKs only:** App Store / Play Store compliant; no private APIs, no forked engines, no unreleased branches.
2. **Honest attribution & non-interference:** `maintainer-ref` requires maintainer authorship or endorsement; otherwise `community-ref`. Exact engineers may submit Tier 4 **only for Exact3** — never author or edit competitor references.
3. **Single artifact:** One Release binary must run *all* metrics in a cell (no separate startup-only vs. scroll-only builds).
4. **Rotated season parameters:** Must pass both the public spec and rotated season parameters (§8) so fixtures cannot be hard-coded.
5. **Fair empty-state display & 4–6 week pre-launch window:** Missing competitor Tier 4 cells render as `No submission`. Comparing Exact3 Tier 4 against an empty competitor slot is disallowed in UI and generated reports; a separate labeled `Best Ceiling (Tier 3/4)` view always cites each cell's source tier.
6. **14-day review SLA & SDK staleness:** Rejections cite only failing automated/rubric gates. On major SDK bumps, rebuild as-is; if broken, mark `STALE` with last green date and notify the author — never silently port with an agent; archive after 2 broken seasons.

### Home-Field & Model-Sensitivity Disclosure
Because Exact's documentation and skills were co-developed alongside frontier coding agents, AppBench runs a weekly 2nd-family mini check on Tier 1 anchors and a monthly 2nd-family frontier spot-check on Tier 2 anchors. Any framework whose rank shifts beyond the statistical margin across builder families is flagged `model-sensitive`.

---

## 5. Spec Correctness & Qualification Gates

Every artifact is evaluated before its performance telemetry can rank:

- **Layer A — Deterministic Black-Box Verification (60%):** Platform-native UI automation (`XCUITest`, `UIAutomator2`, `AXUIElement`, `UI Automation`, `Playwright`) + `fixture-server` request/nonce audit. Checks clean launch, zero crashes, mandatory API/asset fetches, all P0/P1 user journeys, and accessibility/overflow hygiene at 100% and 150% text scale.
- **Layer B — Blinded Two-Family Multi-Modal Evaluator Panel (40%):** Two vision-capable frontier models from **model families strictly disjoint from the builders** (pinned by immutable snapshot IDs). Judges receive only the frozen spec, rubric, cropped/chrome-normalized screenshots, transition keyframes, accessibility tree dumps, and server request logs — zero source code or framework names.
  - **Human calibration gate:** Before Season launch, the judge panel must achieve **Cohen's κ ≥ 0.8** per criterion against a human-graded gold set.
  - **Disagreement rule:** If the two judges diverge by **> 15 points**, Layer B is withheld and escalated to human adjudication.
- **Qualification Thresholds:**
  - `QUALIFIED`: Total score `≥ 90%` **AND** 100% of Critical P0 journeys passing. Eligible for performance rankings and Winner badges.
  - `PARTIAL`: `60%–89%` (or missing a P0 journey). Metrics published with visible `PARTIAL (XX%)` badge; excluded from #1 rankings.
  - `FAILED / DNF`: `< 60%`, crash, or compile failure. Recorded with structured failure taxonomy.

---

## 6. Hardware Measurement & Statistical Rules

1. **Physical Hardware Mandatory:** Simulators and emulators are tagged `dev-diagnostic` and physically blocked by schema validation from entering public leaderboards.
2. **Full Process-Tree Accounting:** For multi-process frameworks (Electron, Tauri, WebView shells, Chromium), memory (`phys_footprint` / PSS / Windows Job-Object Private Working Set) and CPU **must sum across the entire process tree** (main + renderer + GPU + utility/helpers).
3. **External Black-Box Timing:** Startup (`TTID`, `TTFD`, `TTI`) and asset-load completion use external OS compositor traces + visual pixel-diff detection + real HID/touch input probes, calibrated monthly against a 240 fps capture rig. Self-reported app timers are diagnostic only.
4. **Interleaved Runs & Thermal Control:** Minimum `N ≥ 10` measured runs (`N ≥ 7` for truly-cold cache-evicted runs) executed in **paired randomized/interleaved blocks** (`A → B → C → … → C → B → A`). Devices remain at `Nominal` thermal state with locked brightness, isolated bench networking, and Season-frozen OS versions.
5. **Pre-Registered Win / Tie / Insufficient-Evidence Rule:**
   - Confidence intervals are computed over **independent runs** (never individual frames within one run) via 10,000-resample bootstrap (`95% CI`).
   - A framework earns a **Win** over a peer only when **95% bootstrap CIs do not overlap AND the relative median delta meets the practical margin (`≥ 5%` relative AND metric floor: `≥ 5 ms` startup, `≥ 0.5 ms` frame time, `≥ 0.5 MB` binary/RAM)**.
   - Overlapping CIs within the practical margin are labeled **`Tie`**. Wide CIs crossing the practical margin are labeled **`Insufficient evidence`**.
6. **No Single Fake Composite Score:** Leaderboards publish per-metric rankings, win/tie/loss heatmaps, **Optimization Lift** (`Tier 2 → Tier 3`), **AI-Authoring DX**, and **2D Pareto Frontier charts** (*Cold Start vs. Thinned Size*, *120 Hz Scroll p95 vs. Peak Memory*, *Performance vs. Shared LOC/Cost*).

---

## 7. Caching, Release Parity & Budget Control

- **Content-Addressed Caching:** AI generation (`Mode 2`) re-runs only when the pinned SDK release, spec version, prompt template, or Season model snapshot changes. Cache hits preserve and display original authoring tokens/cost on the AI-Authoring DX tab.
- **Exact3 Weekly Parity:** Recompiles frozen Tier 2/3 app sources (`Mode 1`) against each tagged weekly Exact3 release; runs `Mode 2` AI regeneration only when Exact3's authoring surface (Contract compiler/syntax, Facet, `.ibx.ts`, Guide/MCP docs) changes.
- **Budget Shedding:** If weekly API spend approaches the Season soft cap (`$500/wk` initial pilot cap; `$1,500/wk` hard cap), defer Wave 2 regenerations and show artifact age — never shrink per-cell caps or sample counts mid-wave.

---

## 8. Season Versioning & Anti-Contamination

Each Season (`vYYYY.Q#`) freezes:
- Model snapshot IDs (builders + evaluators)
- Hardware class device SKUs and OS build versions
- Spec text + **rotated season parameters** (catalog salt, column/layout toggles, dynamic asset hashes, and validation edge-case seeds) so future LLMs and Tier 4 authors cannot overfit memorized static fixtures.

---

## Changelog

- **2026-12-09 (v0.1 — Draft):** Initial methodology charter derived from LLP 0571 (r4) and the 3-family advisory panel reviews.
