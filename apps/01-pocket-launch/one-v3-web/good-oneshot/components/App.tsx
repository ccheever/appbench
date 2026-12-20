import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./App.css";

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return {
    fixtureBaseUrl: "http://127.0.0.1:4747",
    runNonce: "dev-local",
  };
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ServiceState = "operational" | "degraded" | "maintenance";
type Theme = "light" | "dark";
type Density = "comfortable" | "compact";
type TabId = "overview" | "activity" | "settings";
type RegionFilter = "all" | "us-west-2" | "us-east-1" | "eu-central-1" | "ap-northeast-1";

interface StatusItem {
  id: string;
  service: string;
  region: string;
  state: ServiceState;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
}

interface StatusPayload {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: StatusItem[];
}

type LogKind = "launch" | "tab" | "filter" | "theme" | "density" | "region" | "refresh" | "ping";

interface LogEntry {
  seq: number;
  kind: LogKind;
  message: string;
}

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */

const REGIONS: RegionFilter[] = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "◎" },
  { id: "activity", label: "Activity", icon: "≋" },
  { id: "settings", label: "Settings", icon: "⚙" },
];

const STORAGE_KEYS = {
  theme: "pocketlaunch.theme",
  region: "pocketlaunch.defaultRegion",
  density: "pocketlaunch.density",
} as const;

const KIND_LABEL: Record<LogKind, string> = {
  launch: "Launch",
  tab: "Tab",
  filter: "Filter",
  theme: "Theme",
  density: "Density",
  region: "Region",
  refresh: "Refresh",
  ping: "Ping",
};

function readStorage(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — ignore */
  }
}

function loadTheme(): Theme {
  const v = readStorage(STORAGE_KEYS.theme);
  return v === "dark" ? "dark" : "light";
}

function loadDensity(): Density {
  const v = readStorage(STORAGE_KEYS.density);
  return v === "compact" ? "compact" : "comfortable";
}

function loadRegion(): RegionFilter {
  const v = readStorage(STORAGE_KEYS.region);
  return (REGIONS as string[]).includes(v ?? "") ? (v as RegionFilter) : "all";
}

function regionLabel(r: RegionFilter): string {
  return r === "all" ? "All" : r;
}

/** Formats a server ISO timestamp deterministically (no wall clock, no locale drift). */
function formatServerTs(iso: string | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(iso);
  if (!m) return iso;
  const utc = /Z$|[+-]00:?00$/.test(iso) ? " UTC" : "";
  return `${m[1]} ${m[2]}${m[3] ? `:${m[3]}` : ""}${utc}`;
}

function formatUptime(pct: number): string {
  return `${Number.isFinite(pct) ? pct : 0}%`;
}

function isServiceState(s: unknown): s is ServiceState {
  return s === "operational" || s === "degraded" || s === "maintenance";
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const env = useMemo(() => getAppBenchEnv(), []);

  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [density, setDensity] = useState<Density>(loadDensity);
  const [defaultRegion, setDefaultRegion] = useState<RegionFilter>(loadRegion);
  const [filter, setFilter] = useState<RegionFilter>(() => loadRegion());
  const [tab, setTab] = useState<TabId>("overview");

  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([{ seq: 1, kind: "launch", message: "Session started" }]);

  const seqRef = useRef(1);
  const pingRef = useRef(0);
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const appendLog = useCallback((kind: LogKind, message: string) => {
    seqRef.current += 1;
    const entry: LogEntry = { seq: seqRef.current, kind, message };
    setLog((prev) => [entry, ...prev].slice(0, 250));
  }, []);

  /* Apply theme to the document so the full page background follows it. */
  useLayoutEffect(() => {
    const el = document.documentElement;
    el.setAttribute("data-theme", theme);
    el.style.colorScheme = theme;
  }, [theme]);

  /* ---------------- Data fetching ---------------- */

  const fetchStatus = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestRef.current;

    setLoading(true);
    setError(null);
    try {
      const base = env.fixtureBaseUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/api/v1/pocket/status`, {
        method: "GET",
        headers: { "X-AppBench-Run-Nonce": env.runNonce, Accept: "application/json" },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Server responded with HTTP ${res.status}`);
      const json = (await res.json()) as StatusPayload;
      if (reqId !== requestRef.current) return;
      const items = Array.isArray(json.items)
        ? json.items.filter((i) => i && typeof i.id === "string").map((i) => ({
            ...i,
            state: isServiceState(i.state) ? i.state : ("maintenance" as ServiceState),
          }))
        : [];
      setData({
        generatedAt: String(json.generatedAt ?? ""),
        seasonId: String(json.seasonId ?? ""),
        summary: {
          operational: Number(json.summary?.operational ?? 0),
          degraded: Number(json.summary?.degraded ?? 0),
          maintenance: Number(json.summary?.maintenance ?? 0),
        },
        items,
      });
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return;
      if (reqId !== requestRef.current) return;
      setError(e instanceof Error ? e.message : "Unable to load status");
    } finally {
      if (reqId === requestRef.current) setLoading(false);
    }
  }, [env]);

  useEffect(() => {
    void fetchStatus();
    return () => abortRef.current?.abort();
  }, [fetchStatus]);

  /* ---------------- Handlers ---------------- */

  const handleTab = (next: TabId) => {
    if (next === tab) return;
    setTab(next);
    appendLog("tab", `Switched to ${TABS.find((t) => t.id === next)?.label ?? next} tab`);
  };

  const handleTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.findIndex((t) => t.id === tab);
    let nextIdx = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") nextIdx = (idx + 1) % TABS.length;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    if (nextIdx >= 0) {
      e.preventDefault();
      const next = TABS[nextIdx].id;
      handleTab(next);
      document.getElementById(`tab-btn-${next}`)?.focus();
    }
  };

  const handleFilter = (r: RegionFilter) => {
    if (r === filter) return;
    setFilter(r);
    appendLog("filter", `Region filter set to ${regionLabel(r)}`);
  };

  const handleRefresh = () => {
    appendLog("refresh", "Manual refresh requested");
    void fetchStatus();
  };

  const handleThemeToggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    writeStorage(STORAGE_KEYS.theme, next);
    appendLog("theme", `Theme changed to ${next === "dark" ? "Dark" : "Light"}`);
  };

  const handleDensityToggle = () => {
    const next: Density = density === "compact" ? "comfortable" : "compact";
    setDensity(next);
    writeStorage(STORAGE_KEYS.density, next);
    appendLog("density", `Density changed to ${next === "compact" ? "Compact" : "Comfortable"}`);
  };

  const handleDefaultRegion = (value: string) => {
    const r = (REGIONS as string[]).includes(value) ? (value as RegionFilter) : "all";
    setDefaultRegion(r);
    writeStorage(STORAGE_KEYS.region, r);
    setFilter(r);
    appendLog("region", `Default region set to ${regionLabel(r)}`);
  };

  const handlePing = () => {
    pingRef.current += 1;
    const n = pingRef.current;
    setPingCount(n);
    appendLog("ping", `Ping check #${n} completed`);
  };

  /* ---------------- Derived ---------------- */

  const items = data?.items ?? [];
  const visibleItems = useMemo(
    () => (filter === "all" ? items : items.filter((i) => i.region === filter)),
    [items, filter],
  );
  const regionCounts = useMemo(() => {
    const counts: Record<string, number> = { all: items.length };
    for (const i of items) counts[i.region] = (counts[i.region] ?? 0) + 1;
    return counts;
  }, [items]);

  const kpiValue = (n: number | undefined) => (data ? String(n ?? 0) : loading ? "…" : "—");

  /* ---------------- Render ---------------- */

  return (
    <main
      data-testid="app-root"
      className="pl-root"
      data-theme={theme}
      data-density={density}
      aria-label="PocketLaunch"
    >
      <div className="pl-shell">
        <header className="pl-header">
          <div className="pl-brand">
            <div className="pl-logo" aria-hidden="true">
              <span>▲</span>
            </div>
            <div className="pl-brand-text">
              <h1 className="pl-title">PocketLaunch</h1>
              <p className="pl-subtitle">
                {data ? (
                  <>
                    Status as of <time dateTime={data.generatedAt}>{formatServerTs(data.generatedAt)}</time>
                  </>
                ) : loading ? (
                  "Loading live status…"
                ) : (
                  "Status unavailable"
                )}
              </p>
            </div>
          </div>

          <nav className="pl-nav" aria-label="Primary">
            <div className="pl-tabs" role="tablist" aria-label="Sections" onKeyDown={handleTabKey}>
              {TABS.map((t) => {
                const active = t.id === tab;
                return (
                  <button
                    key={t.id}
                    id={`tab-btn-${t.id}`}
                    type="button"
                    role="tab"
                    data-testid={`tab-${t.id}`}
                    aria-selected={active}
                    aria-controls={`panel-${t.id}`}
                    tabIndex={active ? 0 : -1}
                    className={`pl-tab${active ? " is-active" : ""}`}
                    onClick={() => handleTab(t.id)}
                  >
                    <span className="pl-tab-icon" aria-hidden="true">
                      {t.icon}
                    </span>
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </header>

        {/* ------------------------- Overview ------------------------- */}
        {tab === "overview" && (
          <section
            id="panel-overview"
            role="tabpanel"
            aria-labelledby="tab-btn-overview"
            className="pl-panel"
          >
            <div className="pl-kpis">
              <div className="pl-kpi pl-kpi--operational">
                <div className="pl-kpi-head">
                  <span className="pl-dot pl-dot--operational" aria-hidden="true" />
                  <span className="pl-kpi-label" id="kpi-label-operational">
                    Operational
                  </span>
                </div>
                <span
                  className="pl-kpi-value"
                  data-testid="kpi-operational"
                  aria-labelledby="kpi-label-operational"
                >
                  {kpiValue(data?.summary.operational)}
                </span>
              </div>
              <div className="pl-kpi pl-kpi--degraded">
                <div className="pl-kpi-head">
                  <span className="pl-dot pl-dot--degraded" aria-hidden="true" />
                  <span className="pl-kpi-label" id="kpi-label-degraded">
                    Degraded
                  </span>
                </div>
                <span className="pl-kpi-value" data-testid="kpi-degraded" aria-labelledby="kpi-label-degraded">
                  {kpiValue(data?.summary.degraded)}
                </span>
              </div>
              <div className="pl-kpi pl-kpi--maintenance">
                <div className="pl-kpi-head">
                  <span className="pl-dot pl-dot--maintenance" aria-hidden="true" />
                  <span className="pl-kpi-label" id="kpi-label-maintenance">
                    Maintenance
                  </span>
                </div>
                <span
                  className="pl-kpi-value"
                  data-testid="kpi-maintenance"
                  aria-labelledby="kpi-label-maintenance"
                >
                  {kpiValue(data?.summary.maintenance)}
                </span>
              </div>
            </div>

            <div className="pl-card pl-services">
              <div className="pl-toolbar">
                <div className="pl-toolbar-title">
                  <h2 className="pl-h2">Services</h2>
                  <span className="pl-muted pl-small">
                    {data ? `${visibleItems.length} of ${items.length} shown` : loading ? "Loading…" : "No data"}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="btn-refresh"
                  className="pl-btn pl-btn--secondary"
                  onClick={handleRefresh}
                  disabled={loading}
                  aria-busy={loading}
                >
                  {loading ? (
                    <span className="pl-spinner" role="status" aria-label="Loading" />
                  ) : (
                    <span aria-hidden="true" className="pl-btn-icon">
                      ↻
                    </span>
                  )}
                  <span>{loading ? "Refreshing…" : "Refresh"}</span>
                </button>
              </div>

              <div className="pl-chips" role="group" aria-label="Filter by region">
                {REGIONS.map((r) => {
                  const active = r === filter;
                  return (
                    <button
                      key={r}
                      type="button"
                      data-testid={`filter-region-${r}`}
                      aria-pressed={active}
                      className={`pl-chip${active ? " is-active" : ""}`}
                      onClick={() => handleFilter(r)}
                    >
                      <span>{regionLabel(r)}</span>
                      {data && <span className="pl-chip-count">{regionCounts[r] ?? 0}</span>}
                    </button>
                  );
                })}
              </div>

              {error && (
                <div className="pl-error" role="alert">
                  <strong>Couldn’t load status.</strong> <span>{error}</span>
                </div>
              )}

              <ul
                data-testid="service-list"
                className="pl-list"
                role="list"
                aria-label="Service status"
                aria-busy={loading}
              >
                {visibleItems.map((item) => (
                  <li key={item.id} data-testid={`service-row-${item.id}`} className="pl-row">
                    <div className="pl-row-main">
                      <span className="pl-row-name">{item.service}</span>
                      <div className="pl-row-meta">
                        <span className="pl-badge">{item.region}</span>
                        <span className="pl-muted pl-small">
                          Updated <time dateTime={item.updatedAt}>{formatServerTs(item.updatedAt)}</time>
                        </span>
                      </div>
                    </div>
                    <div className="pl-row-stats">
                      <span className={`pl-pill pl-pill--${item.state}`}>
                        <span className={`pl-dot pl-dot--${item.state}`} aria-hidden="true" />
                        {item.state}
                      </span>
                      <span className="pl-stat">
                        <span className="pl-stat-label">Latency</span>
                        <span className="pl-stat-value">{item.latencyMs} ms</span>
                      </span>
                      <span className="pl-stat">
                        <span className="pl-stat-label">Uptime</span>
                        <span className="pl-stat-value">{formatUptime(item.uptimePct)}</span>
                      </span>
                    </div>
                  </li>
                ))}
                {data && visibleItems.length === 0 && (
                  <li className="pl-empty">No services reported in {regionLabel(filter)}.</li>
                )}
                {!data && loading && <li className="pl-empty">Fetching live status…</li>}
                {!data && !loading && !error && <li className="pl-empty">No status data.</li>}
              </ul>
            </div>
          </section>
        )}

        {/* ------------------------- Activity ------------------------- */}
        {tab === "activity" && (
          <section
            id="panel-activity"
            role="tabpanel"
            aria-labelledby="tab-btn-activity"
            className="pl-panel"
          >
            <div className="pl-card pl-ping">
              <div className="pl-ping-info">
                <h2 className="pl-h2">Ping Check</h2>
                <p className="pl-muted">Run an on-device responsiveness probe. Each check is logged below.</p>
              </div>
              <div className="pl-ping-action">
                <div className="pl-ping-counter">
                  <span className="pl-ping-number" data-testid="ping-count" aria-live="polite">
                    {pingCount}
                  </span>
                  <span className="pl-muted pl-small">{pingCount === 1 ? "check" : "checks"}</span>
                </div>
                <button
                  type="button"
                  data-testid="btn-ping-check"
                  className="pl-btn pl-btn--primary"
                  onClick={handlePing}
                >
                  <span aria-hidden="true" className="pl-btn-icon">
                    ⚡
                  </span>
                  <span>Ping Check</span>
                </button>
              </div>
            </div>

            <div className="pl-card">
              <div className="pl-toolbar">
                <div className="pl-toolbar-title">
                  <h2 className="pl-h2">Activity Log</h2>
                  <span className="pl-muted pl-small">
                    {log.length} {log.length === 1 ? "event" : "events"} this session
                  </span>
                </div>
              </div>
              <ol className="pl-log" data-testid="activity-log" aria-label="Activity log">
                {log.map((entry) => (
                  <li key={entry.seq} className="pl-log-item">
                    <span className="pl-log-seq">#{entry.seq}</span>
                    <span className={`pl-log-kind pl-log-kind--${entry.kind}`}>{KIND_LABEL[entry.kind]}</span>
                    <span className="pl-log-msg">{entry.message}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        )}

        {/* ------------------------- Settings ------------------------- */}
        {tab === "settings" && (
          <section
            id="panel-settings"
            role="tabpanel"
            aria-labelledby="tab-btn-settings"
            className="pl-panel"
          >
            <div className="pl-card">
              <h2 className="pl-h2 pl-section-title">Appearance</h2>
              <div className="pl-setting">
                <div className="pl-setting-text">
                  <span className="pl-setting-label" id="label-theme">
                    Dark Mode
                  </span>
                  <span className="pl-muted pl-small">
                    Currently {theme === "dark" ? "Dark" : "Light"} · saved on this device
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="toggle-theme"
                  aria-checked={theme === "dark"}
                  aria-labelledby="label-theme"
                  className={`pl-switch${theme === "dark" ? " is-on" : ""}`}
                  onClick={handleThemeToggle}
                >
                  <span className="pl-switch-track" aria-hidden="true">
                    <span className="pl-switch-thumb" />
                  </span>
                  <span className="pl-switch-text">{theme === "dark" ? "Dark" : "Light"}</span>
                </button>
              </div>

              <div className="pl-setting">
                <div className="pl-setting-text">
                  <span className="pl-setting-label" id="label-density">
                    Compact Rows
                  </span>
                  <span className="pl-muted pl-small">
                    {density === "compact" ? "Compact" : "Comfortable"} spacing in the service list
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="toggle-density"
                  aria-checked={density === "compact"}
                  aria-labelledby="label-density"
                  className={`pl-switch${density === "compact" ? " is-on" : ""}`}
                  onClick={handleDensityToggle}
                >
                  <span className="pl-switch-track" aria-hidden="true">
                    <span className="pl-switch-thumb" />
                  </span>
                  <span className="pl-switch-text">{density === "compact" ? "Compact" : "Comfortable"}</span>
                </button>
              </div>

              <div className="pl-setting">
                <div className="pl-setting-text">
                  <label className="pl-setting-label" htmlFor="select-default-region">
                    Default Region
                  </label>
                  <span className="pl-muted pl-small">Applied to the Overview filter on launch</span>
                </div>
                <select
                  id="select-default-region"
                  data-testid="select-default-region"
                  className="pl-select"
                  value={defaultRegion}
                  onChange={(e) => handleDefaultRegion(e.target.value)}
                >
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {r === "all" ? "All regions" : r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pl-card">
              <h2 className="pl-h2 pl-section-title">About / Build Info</h2>
              <dl className="pl-about">
                <div className="pl-about-row">
                  <dt>AppBench Season</dt>
                  <dd data-testid="about-season" className="pl-mono">
                    {data ? data.seasonId : loading ? "Loading…" : "Unavailable"}
                  </dd>
                </div>
                <div className="pl-about-row">
                  <dt>Fixture URL</dt>
                  <dd data-testid="about-fixture-url" className="pl-mono">
                    {env.fixtureBaseUrl}
                  </dd>
                </div>
                <div className="pl-about-row">
                  <dt>Run Nonce</dt>
                  <dd className="pl-mono">{env.runNonce}</dd>
                </div>
                <div className="pl-about-row">
                  <dt>Data Generated</dt>
                  <dd className="pl-mono">{data ? formatServerTs(data.generatedAt) : "—"}</dd>
                </div>
                <div className="pl-about-row">
                  <dt>App</dt>
                  <dd className="pl-mono">01-pocket-launch · spec 1.0.0</dd>
                </div>
              </dl>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
