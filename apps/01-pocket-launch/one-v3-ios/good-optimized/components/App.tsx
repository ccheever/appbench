import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./app.css";

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined" && window.location && typeof window.location.search === "string") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return { fixtureBaseUrl: "http://127.0.0.1:4747", runNonce: "dev-local" };
}

type State = "operational" | "degraded" | "maintenance";
type Item = {
  id: string;
  service: string;
  region: string;
  state: State;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};
type Status = {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: Item[];
};
type Tab = "overview" | "activity" | "settings";
type Theme = "light" | "dark";
type Density = "comfortable" | "compact";
type LogEntry = { seq: number; kind: string; text: string };

const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const STATES: State[] = ["operational", "degraded", "maintenance"];
const TABS: Tab[] = ["overview", "activity", "settings"];
const TAB_ICON: Record<Tab, string> = { overview: "◉", activity: "≋", settings: "⚙" };
const KEY = { theme: "pl.theme", region: "pl.defaultRegion", density: "pl.density" };
const ENV = getAppBenchEnv();
const HAS_WIN = typeof window !== "undefined";

function load<T extends string>(key: string, allowed: readonly string[], fallback: T): T {
  try {
    const v = HAS_WIN && window.localStorage ? window.localStorage.getItem(key) : null;
    return v && allowed.includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string) {
  try {
    if (HAS_WIN && window.localStorage) window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}
function fmtTime(iso: string) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?/.exec(iso ?? "");
  return m ? `${m[1]} ${m[2]} UTC` : iso;
}
const regionLabel = (r: string) => (r === "all" ? "All" : r);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function applyTheme(theme: Theme) {
  if (typeof document === "undefined" || !document.documentElement) return;
  document.documentElement.style.colorScheme = theme;
  if (document.body) document.body.style.background = theme === "dark" ? "#0d1117" : "#f3f5f9";
}

const INIT_THEME = load<Theme>(KEY.theme, ["light", "dark"], "light");
const INIT_REGION = load(KEY.region, REGIONS, "all");
const INIT_DENSITY = load<Density>(KEY.density, ["comfortable", "compact"], "comfortable");
applyTheme(INIT_THEME);

async function requestStatus(signal?: AbortSignal): Promise<Status> {
  const res = await fetch(`${ENV.fixtureBaseUrl}/api/v1/pocket/status`, {
    headers: { "X-AppBench-Run-Nonce": ENV.runNonce },
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Status;
}

// Kick off the launch fetch before React mounts; consumed exactly once (StrictMode-safe).
let initialRequest: Promise<Status> | null = HAS_WIN ? requestStatus() : null;
initialRequest?.catch(() => {});

const ServiceRow = memo(function ServiceRow({ i }: { i: Item }) {
  return (
    <li data-testid={`service-row-${i.id}`} className="card row">
      <div className="row-main">
        <span className="svc">{i.service}</span>
        <span className={`pill pill-${i.state}`}>
          <span className="dot" aria-hidden />
          {i.state}
        </span>
      </div>
      <div className="row-meta">
        <span className="badge">{i.region}</span>
        <span>{i.latencyMs} ms</span>
        <span>{i.uptimePct}%</span>
        <span className="muted small">{fmtTime(i.updatedAt)}</span>
      </div>
    </li>
  );
});

const LogRow = memo(function LogRow({ e }: { e: LogEntry }) {
  return (
    <li className="card row log">
      <span className="seq">#{e.seq}</span>
      <span className={`tag tag-${e.kind}`}>{e.kind}</span>
      <span className="log-text">{e.text}</span>
    </li>
  );
});

const Kpis = memo(function Kpis({ summary }: { summary: Status["summary"] | null }) {
  return (
    <div className="kpis">
      {STATES.map((k) => (
        <div key={k} className={`kpi kpi-${k}`}>
          <span className="kpi-value" data-testid={`kpi-${k}`}>
            {summary ? summary[k] : "–"}
          </span>
          <span className="kpi-label">{cap(k)}</span>
        </div>
      ))}
    </div>
  );
});

const Chips = memo(function Chips({ region, onPick }: { region: string; onPick: (r: string) => void }) {
  return (
    <nav className="chips" aria-label="Region filter">
      {REGIONS.map((r) => (
        <button
          key={r}
          data-testid={`filter-region-${r}`}
          className={`chip ${region === r ? "active" : ""}`}
          aria-pressed={region === r}
          onClick={() => onPick(r)}
        >
          {regionLabel(r)}
        </button>
      ))}
    </nav>
  );
});

const TabBar = memo(function TabBar({ tab, onGo }: { tab: Tab; onGo: (t: Tab) => void }) {
  return (
    <nav className="tabbar" role="tablist" aria-label="Main">
      {TABS.map((t) => (
        <button
          key={t}
          role="tab"
          data-testid={`tab-${t}`}
          aria-selected={tab === t}
          className={`tab ${tab === t ? "active" : ""}`}
          onClick={() => onGo(t)}
        >
          <span className="tab-icon" aria-hidden>
            {TAB_ICON[t]}
          </span>
          {cap(t)}
        </button>
      ))}
    </nav>
  );
});

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [theme, setTheme] = useState<Theme>(INIT_THEME);
  const [defaultRegion, setDefaultRegion] = useState<string>(INIT_REGION);
  const [density, setDensity] = useState<Density>(INIT_DENSITY);
  const [region, setRegion] = useState<string>(INIT_REGION);
  const [data, setData] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const stateRef = useRef({ tab, region, theme, density, pings });
  stateRef.current = { tab, region, theme, density, pings };

  const addLog = useCallback((kind: string, text: string) => {
    setLog((l) => [{ seq: (l[0]?.seq ?? 0) + 1, kind, text }, ...l]);
  }, []);

  const run = useCallback((p: Promise<Status>, ctrl: AbortController | null) => {
    setLoading(true);
    setError(null);
    p.then(
      (d) => {
        if (!ctrl?.signal.aborted) setData(d);
      },
      (e) => {
        if (!ctrl?.signal.aborted) setError(e instanceof Error ? e.message : "Request failed");
      },
    ).finally(() => {
      if (!ctrl?.signal.aborted) setLoading(false);
    });
  }, []);

  const fetchStatus = useCallback(() => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    run(requestStatus(ctrl.signal), ctrl);
  }, [run]);

  useEffect(() => {
    if (initialRequest) {
      const p = initialRequest;
      initialRequest = null;
      run(p, null);
    } else if (!data && !abortRef.current) {
      fetchStatus();
    }
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => applyTheme(theme), [theme]);

  const goTab = useCallback(
    (t: Tab) => {
      if (t === stateRef.current.tab) return;
      setTab(t);
      addLog("nav", `Switched to ${cap(t)} tab`);
    },
    [addLog],
  );
  const pickRegion = useCallback(
    (r: string) => {
      if (r === stateRef.current.region) return;
      setRegion(r);
      addLog("filter", `Region filter → ${regionLabel(r)}`);
    },
    [addLog],
  );
  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    save(KEY.theme, next);
    addLog("theme", `Theme set to ${next === "dark" ? "Dark" : "Light"}`);
  };
  const toggleDensity = () => {
    const next: Density = density === "compact" ? "comfortable" : "compact";
    setDensity(next);
    save(KEY.density, next);
    addLog("density", `Density set to ${next}`);
  };
  const changeDefaultRegion = (r: string) => {
    setDefaultRegion(r);
    save(KEY.region, r);
    setRegion(r);
    addLog("filter", `Default region → ${regionLabel(r)}`);
  };
  const refresh = () => {
    addLog("refresh", "Manual refresh requested");
    fetchStatus();
  };
  const ping = () => {
    const n = pings + 1;
    setPings(n);
    addLog("ping", `Ping check #${n} completed`);
  };

  const items = useMemo(
    () => (data?.items ?? []).filter((i) => region === "all" || i.region === region),
    [data, region],
  );

  return (
    <main data-testid="app-root" className={`app theme-${theme} density-${density}`} data-theme={theme}>
      <div className="content">
        {tab === "overview" && (
          <section aria-labelledby="h-overview">
            <header className="topbar">
              <div>
                <h1 id="h-overview">PocketLaunch</h1>
                <p className="muted">
                  {data ? `Updated ${fmtTime(data.generatedAt)}` : loading ? "Loading status…" : "No data"}
                </p>
              </div>
              <button
                data-testid="btn-refresh"
                className="btn primary"
                onClick={refresh}
                disabled={loading}
                aria-busy={loading}
              >
                {loading ? <span className="spinner" aria-hidden /> : null}
                {loading ? "Refreshing" : "Refresh"}
              </button>
            </header>

            <Kpis summary={data ? data.summary : null} />
            <Chips region={region} onPick={pickRegion} />

            {error && (
              <div className="error" role="alert">
                Couldn’t load status ({error}). Tap Refresh to retry.
              </div>
            )}

            <ul data-testid="service-list" className="list" aria-label="Service status">
              {items.map((i) => (
                <ServiceRow key={i.id} i={i} />
              ))}
              {data && items.length === 0 && <li className="empty muted">No services in this region.</li>}
            </ul>
          </section>
        )}

        {tab === "activity" && (
          <section aria-labelledby="h-activity">
            <header className="topbar">
              <div>
                <h1 id="h-activity">Activity</h1>
                <p className="muted">Session interaction log</p>
              </div>
            </header>
            <div className="card ping">
              <div>
                <span className="kpi-label">Ping checks</span>
                <span className="kpi-value" data-testid="ping-count">
                  {pings}
                </span>
              </div>
              <button data-testid="btn-ping-check" className="btn primary" onClick={ping}>
                Ping Check
              </button>
            </div>
            <ul className="list" aria-label="Activity log">
              {log.length === 0 && <li className="empty muted">No activity yet this session.</li>}
              {log.map((e) => (
                <LogRow key={e.seq} e={e} />
              ))}
            </ul>
          </section>
        )}

        {tab === "settings" && (
          <section aria-labelledby="h-settings">
            <header className="topbar">
              <div>
                <h1 id="h-settings">Settings</h1>
                <p className="muted">Preferences are saved on this device</p>
              </div>
            </header>
            <div className="card group">
              <div className="setting">
                <div>
                  <span className="label">Dark Mode</span>
                  <span className="muted small">{theme === "dark" ? "Dark" : "Light"} theme active</span>
                </div>
                <button
                  data-testid="toggle-theme"
                  role="switch"
                  aria-checked={theme === "dark"}
                  aria-label="Dark mode"
                  className={`switch ${theme === "dark" ? "on" : ""}`}
                  onClick={toggleTheme}
                >
                  <span className="knob" />
                </button>
              </div>
              <div className="setting">
                <div>
                  <span className="label">Compact Rows</span>
                  <span className="muted small">{density === "compact" ? "Compact" : "Comfortable"} density</span>
                </div>
                <button
                  data-testid="toggle-density"
                  role="switch"
                  aria-checked={density === "compact"}
                  aria-label="Compact density"
                  className={`switch ${density === "compact" ? "on" : ""}`}
                  onClick={toggleDensity}
                >
                  <span className="knob" />
                </button>
              </div>
              <label className="setting">
                <span className="label">Default Region</span>
                <select
                  data-testid="select-default-region"
                  className="select"
                  value={defaultRegion}
                  onChange={(e) => changeDefaultRegion(e.target.value)}
                >
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>
                      {regionLabel(r)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <h2 className="section-title">About / Build Info</h2>
            <div className="card group">
              <div className="setting">
                <span className="label">AppBench Season</span>
                <span data-testid="about-season" className="value">
                  {data?.seasonId ?? (loading ? "Loading…" : "Unavailable")}
                </span>
              </div>
              <div className="setting">
                <span className="label">Fixture URL</span>
                <span className="value mono">{ENV.fixtureBaseUrl}</span>
              </div>
              <div className="setting">
                <span className="label">Data Generated</span>
                <span className="value">{data ? fmtTime(data.generatedAt) : "—"}</span>
              </div>
            </div>
          </section>
        )}
      </div>

      <TabBar tab={tab} onGo={goTab} />
    </main>
  );
}
