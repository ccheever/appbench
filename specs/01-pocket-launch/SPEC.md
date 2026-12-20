# App #1: PocketLaunch — Frozen Benchmark Spec

**App ID:** `01-pocket-launch`
**Spec Version:** `1.0.0`
**Wave:** 1 (Phase 1 Pilot — iOS, macOS, Android, Web)
**Primary Stress Axes:** Cold/warm startup floor, thinned binary/download size, idle CPU & memory baseline, persistent local settings, desktop multi-window memory scaling.

---

## 1. Determinism & Anti-Cheat Contract (Non-Negotiable)

Every conforming build MUST:
1. Read `APPBENCH_FIXTURE_BASE_URL` (default `http://127.0.0.1:4747`) and `APPBENCH_RUN_NONCE` (passed on every HTTP request via header `X-AppBench-Run-Nonce`).
2. Fetch live status data from `GET /api/v1/pocket/status` on launch (never hard-code status items into the binary). Exact JSON response schema:
```json
{
  "generatedAt": "2026-12-01T18:00:00Z",
  "seasonId": "v2026.Q4",
  "summary": { "operational": 9, "degraded": 2, "maintenance": 1 },
  "items": [
    {
      "id": "svc_01",
      "service": "Edge Router",
      "region": "us-west-2",
      "state": "operational",
      "latencyMs": 14,
      "uptimePct": 99.98,
      "updatedAt": "2026-12-01T18:00:00Z"
    }
  ]
}
```
3. Render timestamps strictly from the server payload (`updatedAt` / `generatedAt`), never from wall-clock `Date.now()`.
4. Expose every required `testId` / accessibility identifier listed in §4 verbatim.
5. Persist theme (`light` | `dark`) and preferred region filter locally across cold process restarts.

---

## 2. Functional Specification

### 2.1 Navigation Structure (3 Tabs)
The application opens directly to the primary shell with a persistent 3-tab navigation control (bottom tab bar on mobile, sidebar or top segmented navigation on desktop/web):

1. **Overview (`tab-overview`, default active tab):**
   - Header displaying `"PocketLaunch"` and summary KPI cards showing exact counts from `/api/v1/pocket/status`:
     - Operational count (`kpi-operational`)
     - Degraded count (`kpi-degraded`)
     - Maintenance count (`kpi-maintenance`)
   - Region filter chips (`All`, `us-west-2`, `us-east-1`, `eu-central-1`, `ap-northeast-1`).
   - Scrollable status list rendering all matching service cards (`service-row-<id>`), each displaying: service name, region badge, colored status pill (`operational` / `degraded` / `maintenance`), latency (`<N> ms`), and uptime (`<X>%`).
   - Manual refresh button (`btn-refresh`) triggering a fresh `GET /api/v1/pocket/status` call with visible loading indicator.
2. **Activity (`tab-activity`):**
   - Deterministic local interaction log recording user actions taken during the session (tab switches, filter changes, theme toggles, manual refreshes) plus an interactive **"Ping Check"** action button (`btn-ping-check`) that increments a visible check counter (`ping-count`) and appends an entry to the activity log immediately (used by the harness to measure real-input TTI and interaction-to-paint latency).
3. **Settings (`tab-settings`):**
   - Theme toggle (`toggle-theme`) switching between Light and Dark themes immediately with clear visual contrast across backgrounds, cards, and text, persisted to native local storage (`UserDefaults` / `SharedPreferences` / `localStorage` / file store) across process relaunch.
   - Default region picker (`select-default-region`) persisted across relaunch.
   - Compact/Comfortable density toggle (`toggle-density`) visibly adjusting list row padding.
   - Read-only **About / Build Info** section showing `AppBench Season` (`seasonId` from API response) and active fixture URL.

### 2.2 Desktop Multi-Window Requirement (macOS / Windows)
On desktop targets (`macos`, `windows`), the app MUST support opening additional independent windows (`File → New Window` or `Cmd/Ctrl+N`) up to 3 concurrent windows sharing the app process/runtime so the harness can measure multi-window memory scaling.

### 2.3 Non-Goals
Authentication, push notifications, real network retries beyond basic error state display, animations that continuously tick while idle (idle CPU MUST return to near 0% within 5 seconds of settle).

---

## 3. Visual & Layout Minimums
- Clean, modern system-appropriate typography and spacing hierarchy.
- Both Light and Dark modes must meet WCAG AA text contrast (`≥ 4.5:1` for body text).
- No clipped text, overlapping badges, or horizontal overflow at 100% and 150% dynamic text scale.
- All interactive tap/click targets `≥ 44×44 pt` (mobile) or standard desktop control sizing.

---

## 4. Required Accessibility / Test Identifiers

| Identifier | Role | Description |
|---|---|---|
| `app-root` | container | Root screen container (visible when shell mounts) |
| `tab-overview` | button/tab | Navigates to Overview tab |
| `tab-activity` | button/tab | Navigates to Activity tab |
| `tab-settings` | button/tab | Navigates to Settings tab |
| `kpi-operational` | text | Displays operational service count |
| `kpi-degraded` | text | Displays degraded service count |
| `kpi-maintenance` | text | Displays maintenance service count |
| `filter-region-all` | button | Selects all regions |
| `filter-region-us-west-2` | button | Filters to `us-west-2` |
| `service-list` | list | Scrollable container of service status rows |
| `btn-refresh` | button | Re-fetches `/api/v1/pocket/status` |
| `btn-ping-check` | button | Increments `ping-count` and appends log entry (TTI probe target) |
| `ping-count` | text | Displays integer count of ping checks |
| `toggle-theme` | switch/button | Toggles Light/Dark mode and persists setting |
| `toggle-density` | switch/button | Toggles Compact/Comfortable density |
| `about-season` | text | Displays `seasonId` returned by `/api/v1/pocket/status` |
