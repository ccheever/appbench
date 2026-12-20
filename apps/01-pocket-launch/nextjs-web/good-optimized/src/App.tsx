import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ServiceState = "operational" | "degraded" | "maintenance";

interface StatusItem {
  id: string;
  service: string;
  region: string;
  state: ServiceState | string;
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

type Tab = "overview" | "activity" | "settings";
type Theme = "light" | "dark";
type Density = "comfortable" | "compact";
type LogKind = "tab" | "filter" | "theme" | "density" | "region" | "refresh" | "ping" | "system";

interface LogEntry {
  seq: number;
  kind: LogKind;
  message: string;
}

/* ------------------------------------------------------------------ */
/* Configuration                                                       */
/* ------------------------------------------------------------------ */

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"] as const;
const FILTERS: string[] = ["all", ...REGIONS];
const TABS: Tab[] = ["overview", "activity", "settings"];

const params = new URLSearchParams(window.location.search);
const FIXTURE_BASE_URL = (params.get("fixtureBaseUrl") || "http://127.0.0.1:4747").replace(/\/+$/, "");
const RUN_NONCE = params.get("runNonce") || "dev-local";
const STATUS_URL = `${FIXTURE_BASE_URL}/api/v1/pocket/status`;

const STORAGE_KEYS = {
  theme: "pocketlaunch.theme",
  region: "pocketlaunch.defaultRegion",
  density: "pocketlaunch.density",
} as const;

const ROW_STYLE: CSSProperties = {
  contentVisibility: "auto",
  containIntrinsicSize: "auto 76px",
} as CSSProperties;

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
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
  return readStorage(STORAGE_KEYS.theme) === "dark" ? "dark" : "light";
}

function loadRegion(): string {
  const r = readStorage(STORAGE_KEYS.region);
  return r && FILTERS.includes(r) ? r : "all";
}

function loadDensity(): Density {
  return readStorage(STORAGE_KEYS.density) === "compact" ? "compact" : "comfortable";
}

/** Format server ISO timestamps deterministically without consulting the wall clock. */
function formatTimestamp(iso: string | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(iso);
  if (!m) return iso;
  return `${m[1]} ${m[2]}${m[3] ? `:${m[3]}` : ""} UTC`;
}

function filterLabel(f: string): string {
  return f === "all" ? "All" : f;
}

function tabLabel(t: Tab): string {
  return t === "overview" ? "Overview" : t === "activity" ? "Activity" : "Settings";
}

function stateLabel(s: string): string {
  if (s === "operational") return "Operational";
  if (s === "degraded") return "Degraded";
  if (s === "maintenance") return "Maintenance";
  return s;
}

function normalize(json: StatusPayload): StatusPayload {
  return {
    generatedAt: json.generatedAt,
    seasonId: json.seasonId,
    summary: json.summary ?? { operational: 0, degraded: 0, maintenance: 0 },
    items: Array.isArray(json.items) ? json.items : [],
  };
}

function requestStatus(): Promise<StatusPayload> {
  return fetch(STATUS_URL, {
    method: "GET",
    headers: { "X-AppBench-Run-Nonce": RUN_NONCE, Accept: "application/json" },
    cache: "no-store",
  }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<StatusPayload>;
  });
}

/** Consume the launch fetch started in index.html (or start one now). Single use. */
function takeLaunchRequest(): Promise<StatusPayload> {
  const w = window as unknown as { __plStatus?: Promise<StatusPayload> };
  const p = w.__plStatus;
  w.__plStatus = undefined;
  return p ?? requestStatus();
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

type IconName = "overview" | "activity" | "settings" | "refresh" | "ping" | "rocket";

const Icon = memo(function Icon({ name }: { name: IconName }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };
  switch (name) {
    case "overview":
      return (
        <svg {...common}>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      );
    case "activity":
      return (
        <svg {...common}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...common}>
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
      );
    case "ping":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2" />
          <path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14" />
        </svg>
      );
    case "rocket":
      return (
        <svg {...common}>
          <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
          <path d="M12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
          <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
        </svg>
      );
  }
});

/* ------------------------------------------------------------------ */
/* Memoized rows                                                       */
/* ------------------------------------------------------------------ */

const ServiceRow = memo(function ServiceRow({ item }: { item: StatusItem }) {
  return (
    <li className="service-row" data-testid={`service-row-${item.id}`} style={ROW_STYLE}>
      <div className="service-main">
        <span className="service-name">{item.service}</span>
        <div className="service-meta">
          <span className="region-badge">{item.region}</span>
          <span className="muted small">Updated {formatTimestamp(item.updatedAt)}</span>
        </div>
      </div>
      <div className="service-stats">
        <span className={`pill pill--${item.state}`}>
          <span className="pill-dot" aria-hidden="true" />
          {stateLabel(item.state)}
        </span>
        <span className="stat">
          <span className="stat-label">Latency</span>
          <span className="stat-value">{item.latencyMs} ms</span>
        </span>
        <span className="stat">
          <span className="stat-label">Uptime</span>
          <span className="stat-value">{item.uptimePct}%</span>
        </span>
      </div>
    </li>
  );
});

const LogRow = memo(function LogRow({ entry }: { entry: LogEntry }) {
  return (
    <li className="log-row">
      <span className="log-seq mono">#{entry.seq}</span>
      <span className={`log-kind log-kind--${entry.kind}`}>{entry.kind}</span>
      <span className="log-msg">{entry.message}</span>
    </li>
  );
});

const Kpi = memo(function Kpi({ kind, label, value }: { kind: string; label: string; value: number | string }) {
  return (
    <div className={`kpi kpi--${kind}`}>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value" data-testid={`kpi-${kind}`}>
        {value}
      </span>
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [density, setDensity] = useState<Density>(loadDensity);
  const [defaultRegion, setDefaultRegion] = useState<string>(loadRegion);
  const [filter, setFilter] = useState<string>(() => loadRegion());

  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [pingCount, setPingCount] = useState<number>(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const seqRef = useRef<number>(0);
  const reqIdRef = useRef<number>(0);
  const tabRef = useRef<Tab>(tab);
  tabRef.current = tab;
  const filterRef = useRef<string>(filter);
  filterRef.current = filter;
  const themeRef = useRef<Theme>(theme);
  themeRef.current = theme;
  const densityRef = useRef<Density>(density);
  densityRef.current = density;

  const addLog = useCallback((kind: LogKind, message: string) => {
    seqRef.current += 1;
    const entry: LogEntry = { seq: seqRef.current, kind, message };
    setLog((prev) => [entry, ...prev]);
  }, []);

  /* Theme application */
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
  }, [theme]);

  /* Data fetching */
  const runFetch = useCallback(
    (reason: "launch" | "manual") => {
      const id = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      const p = reason === "launch" ? takeLaunchRequest() : requestStatus();
      p.then(
        (json) => {
          if (id !== reqIdRef.current) return;
          const normalized = normalize(json);
          setData(normalized);
          setLoading(false);
          if (reason === "manual") {
            addLog("refresh", `Refresh completed · ${normalized.items.length} services`);
          }
        },
        (e: unknown) => {
          if (id !== reqIdRef.current) return;
          const msg = (e as Error)?.message || "Network error";
          setError(msg);
          setLoading(false);
          if (reason === "manual") addLog("refresh", `Refresh failed · ${msg}`);
        }
      );
    },
    [addLog]
  );

  useEffect(() => {
    runFetch("launch");
    return () => {
      reqIdRef.current += 1;
    };
  }, [runFetch]);

  /* Handlers (stable) */
  const changeTab = useCallback(
    (next: Tab) => {
      if (next === tabRef.current) return;
      tabRef.current = next;
      setTab(next);
      addLog("tab", `Switched to ${tabLabel(next)} tab`);
    },
    [addLog]
  );

  const onTabKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const idx = TABS.indexOf(tabRef.current);
      let next: Tab | null = null;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next = TABS[(idx + 1) % TABS.length];
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = TABS[(idx + TABS.length - 1) % TABS.length];
      if (e.key === "Home") next = TABS[0];
      if (e.key === "End") next = TABS[TABS.length - 1];
      if (next) {
        e.preventDefault();
        changeTab(next);
        document.getElementById(`tab-btn-${next}`)?.focus();
      }
    },
    [changeTab]
  );

  const changeFilter = useCallback(
    (f: string) => {
      if (f === filterRef.current) return;
      filterRef.current = f;
      setFilter(f);
      addLog("filter", `Region filter set to ${filterLabel(f)}`);
    },
    [addLog]
  );

  const toggleTheme = useCallback(() => {
    const next: Theme = themeRef.current === "dark" ? "light" : "dark";
    themeRef.current = next;
    setTheme(next);
    writeStorage(STORAGE_KEYS.theme, next);
    addLog("theme", `Theme changed to ${next === "dark" ? "Dark" : "Light"}`);
  }, [addLog]);

  const toggleDensity = useCallback(() => {
    const next: Density = densityRef.current === "compact" ? "comfortable" : "compact";
    densityRef.current = next;
    setDensity(next);
    writeStorage(STORAGE_KEYS.density, next);
    addLog("density", `Density changed to ${next === "compact" ? "Compact" : "Comfortable"}`);
  }, [addLog]);

  const changeDefaultRegion = useCallback(
    (r: string) => {
      setDefaultRegion(r);
      writeStorage(STORAGE_KEYS.region, r);
      filterRef.current = r;
      setFilter(r);
      addLog("region", `Default region set to ${filterLabel(r)}`);
    },
    [addLog]
  );

  const onRefresh = useCallback(() => {
    addLog("refresh", "Manual refresh requested");
    runFetch("manual");
  }, [addLog, runFetch]);

  const onPing = useCallback(() => {
    setPingCount((c) => c + 1);
    addLog("ping", "Ping check executed");
  }, [addLog]);

  /* Derived */
  const items = data?.items;
  const visibleItems = useMemo(() => {
    const list = items ?? [];
    return filter === "all" ? list : list.filter((i) => i.region === filter);
  }, [items, filter]);

  const regionCounts = useMemo(() => {
    const list = items ?? [];
    const counts: Record<string, number> = { all: list.length };
    for (const r of REGIONS) counts[r] = 0;
    for (const i of list) counts[i.region] = (counts[i.region] ?? 0) + 1;
    return counts;
  }, [items]);

  const pingEntries = useMemo(() => {
    let n = 0;
    for (const l of log) if (l.kind === "ping") n++;
    return n;
  }, [log]);

  const serviceRows = useMemo(
    () => visibleItems.map((item) => <ServiceRow key={item.id} item={item} />),
    [visibleItems]
  );

  return (
    <div data-testid="app-root" className="app" data-theme={theme} data-density={density}>
      <aside className="nav">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="rocket" />
          </span>
          <span className="brand-name">PocketLaunch</span>
        </div>
        <div className="tablist" role="tablist" aria-label="Primary" aria-orientation="vertical" onKeyDown={onTabKeyDown}>
          {TABS.map((t) => (
            <button
              key={t}
              id={`tab-btn-${t}`}
              type="button"
              role="tab"
              data-testid={`tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              tabIndex={tab === t ? 0 : -1}
              className={`tab ${tab === t ? "is-active" : ""}`}
              onClick={() => changeTab(t)}
            >
              <Icon name={t} />
              <span>{tabLabel(t)}</span>
            </button>
          ))}
        </div>
        <div className="nav-foot">
          <span className="muted small">Season</span>
          <span className="small mono">{data?.seasonId ?? "—"}</span>
        </div>
      </aside>

      <main className="main">
        {/* ---------------- Overview ---------------- */}
        {tab === "overview" && (
          <section id="panel-overview" role="tabpanel" aria-labelledby="tab-btn-overview" className="panel">
            <header className="page-header">
              <div className="page-title-wrap">
                <h1 className="page-title">PocketLaunch</h1>
                <p className="muted">Service status · generated {formatTimestamp(data?.generatedAt)}</p>
              </div>
              <button
                type="button"
                data-testid="btn-refresh"
                className="btn btn-primary"
                onClick={onRefresh}
                disabled={loading}
                aria-busy={loading}
              >
                <span className={`refresh-icon ${loading ? "spinning" : ""}`}>
                  <Icon name="refresh" />
                </span>
                <span>{loading ? "Refreshing…" : "Refresh"}</span>
              </button>
            </header>

            <div className="status-line" role="status" aria-live="polite">
              {loading && (
                <span className="loading-indicator" data-testid="loading-indicator">
                  <span className="dot-spinner" aria-hidden="true" />
                  Loading live status…
                </span>
              )}
              {!loading && error && (
                <span className="error-text">
                  Couldn't load status ({error}).{" "}
                  <button type="button" className="link-btn" onClick={onRefresh}>
                    Try again
                  </button>
                </span>
              )}
            </div>

            <div className="kpis">
              <Kpi kind="operational" label="Operational" value={data ? data.summary.operational : "—"} />
              <Kpi kind="degraded" label="Degraded" value={data ? data.summary.degraded : "—"} />
              <Kpi kind="maintenance" label="Maintenance" value={data ? data.summary.maintenance : "—"} />
            </div>

            <div className="chips" role="group" aria-label="Filter by region">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  data-testid={`filter-region-${f}`}
                  className={`chip ${filter === f ? "is-active" : ""}`}
                  aria-pressed={filter === f}
                  onClick={() => changeFilter(f)}
                >
                  <span>{filterLabel(f)}</span>
                  {data && <span className="chip-count">{regionCounts[f] ?? 0}</span>}
                </button>
              ))}
            </div>

            <ul className="service-list" data-testid="service-list" aria-label="Service status list">
              {serviceRows}
              {data && visibleItems.length === 0 && <li className="empty">No services in {filterLabel(filter)}.</li>}
              {!data && !loading && <li className="empty">Status data unavailable. Use Refresh to retry.</li>}
              {!data && loading && <li className="empty">Fetching services…</li>}
            </ul>
          </section>
        )}

        {/* ---------------- Activity ---------------- */}
        {tab === "activity" && (
          <section id="panel-activity" role="tabpanel" aria-labelledby="tab-btn-activity" className="panel">
            <header className="page-header">
              <div className="page-title-wrap">
                <h1 className="page-title">Activity</h1>
                <p className="muted">Local interaction log for this session.</p>
              </div>
            </header>

            <div className="card ping-card">
              <div>
                <span className="kpi-label">Ping checks</span>
                <span className="ping-count" data-testid="ping-count" aria-live="polite">
                  {pingCount}
                </span>
              </div>
              <button type="button" data-testid="btn-ping-check" className="btn btn-primary btn-lg" onClick={onPing}>
                <Icon name="ping" />
                <span>Ping Check</span>
              </button>
            </div>

            <div className="card">
              <div className="card-head">
                <h2 className="card-title">Interaction log</h2>
                <span className="muted small">
                  {log.length} {log.length === 1 ? "entry" : "entries"} · {pingEntries} ping
                </span>
              </div>
              {log.length === 0 ? (
                <p className="empty">No interactions yet. Switch tabs, change filters, or run a Ping Check.</p>
              ) : (
                <ol className="log" data-testid="activity-log">
                  {log.map((entry) => (
                    <LogRow key={entry.seq} entry={entry} />
                  ))}
                </ol>
              )}
            </div>
          </section>
        )}

        {/* ---------------- Settings ---------------- */}
        {tab === "settings" && (
          <section id="panel-settings" role="tabpanel" aria-labelledby="tab-btn-settings" className="panel">
            <header className="page-header">
              <div className="page-title-wrap">
                <h1 className="page-title">Settings</h1>
                <p className="muted">Preferences are saved on this device.</p>
              </div>
            </header>

            <div className="card settings">
              <div className="setting">
                <div className="setting-text">
                  <span className="setting-label" id="lbl-theme">
                    Dark mode
                  </span>
                  <span className="muted small">Currently {theme === "dark" ? "Dark" : "Light"}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="toggle-theme"
                  aria-checked={theme === "dark"}
                  aria-labelledby="lbl-theme"
                  data-state={theme}
                  className={`switch ${theme === "dark" ? "is-on" : ""}`}
                  onClick={toggleTheme}
                >
                  <span className="switch-thumb" />
                </button>
              </div>

              <div className="setting">
                <div className="setting-text">
                  <span className="setting-label" id="lbl-density">
                    Compact rows
                  </span>
                  <span className="muted small">Currently {density === "compact" ? "Compact" : "Comfortable"}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="toggle-density"
                  aria-checked={density === "compact"}
                  aria-labelledby="lbl-density"
                  data-state={density}
                  className={`switch ${density === "compact" ? "is-on" : ""}`}
                  onClick={toggleDensity}
                >
                  <span className="switch-thumb" />
                </button>
              </div>

              <div className="setting">
                <div className="setting-text">
                  <label className="setting-label" htmlFor="select-default-region">
                    Default region
                  </label>
                  <span className="muted small">Applied on launch</span>
                </div>
                <select
                  id="select-default-region"
                  data-testid="select-default-region"
                  className="select"
                  value={defaultRegion}
                  onChange={(e) => changeDefaultRegion(e.target.value)}
                >
                  {FILTERS.map((f) => (
                    <option key={f} value={f}>
                      {filterLabel(f)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <h2 className="card-title">About / Build Info</h2>
              </div>
              <dl className="about">
                <div className="about-row">
                  <dt>AppBench Season</dt>
                  <dd className="mono" data-testid="about-season">
                    {data?.seasonId ?? (loading ? "Loading…" : "Unavailable")}
                  </dd>
                </div>
                <div className="about-row">
                  <dt>Fixture URL</dt>
                  <dd className="mono" data-testid="about-fixture-url">
                    {FIXTURE_BASE_URL}
                  </dd>
                </div>
                <div className="about-row">
                  <dt>Data generated</dt>
                  <dd className="mono">{formatTimestamp(data?.generatedAt)}</dd>
                </div>
                <div className="about-row">
                  <dt>Spec version</dt>
                  <dd className="mono">01-pocket-launch · 1.0.0</dd>
                </div>
              </dl>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
