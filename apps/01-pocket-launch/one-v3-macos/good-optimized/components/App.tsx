import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  let base: string | null = null;
  let nonce: string | null = null;
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    base = sp.get("fixtureBaseUrl");
    nonce = sp.get("runNonce");
  }
  if (typeof process !== "undefined" && (process as any)?.env) {
    const pe = (process as any).env;
    base = base ?? pe.APPBENCH_FIXTURE_BASE_URL ?? null;
    nonce = nonce ?? pe.APPBENCH_RUN_NONCE ?? null;
  }
  return { fixtureBaseUrl: base || "http://127.0.0.1:4747", runNonce: nonce || "dev-local" };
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

const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const STATES: State[] = ["operational", "degraded", "maintenance"];
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "overview", label: "Overview", icon: "◎" },
  { id: "activity", label: "Activity", icon: "≋" },
  { id: "settings", label: "Settings", icon: "⚙" },
];
const MAX_WINDOWS = 3;
const openedWindows: Window[] = [];
const ENV = getAppBenchEnv();

function load<T extends string>(key: string, allowed: string[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && allowed.includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}
function fmtTime(iso?: string) {
  if (!iso) return "—";
  return iso.replace("T", " ").replace("Z", " UTC");
}
const regionLabel = (r: string) => (r === "all" ? "All regions" : r);

async function requestStatus(): Promise<Status> {
  const res = await fetch(`${ENV.fixtureBaseUrl}/api/v1/pocket/status`, {
    headers: { "X-AppBench-Run-Nonce": ENV.runNonce },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Status;
}

// Kick off the launch fetch and apply the persisted theme before React mounts.
const INITIAL_THEME: Theme = typeof window !== "undefined" ? load<Theme>("pl.theme", ["light", "dark"], "light") : "light";
let initialRequest: Promise<Status> | null = null;
if (typeof window !== "undefined") {
  document.documentElement.dataset.theme = INITIAL_THEME;
  document.documentElement.style.colorScheme = INITIAL_THEME;
  initialRequest = requestStatus();
  initialRequest.catch(() => {});
}

const Row = memo(function Row({ i }: { i: Item }) {
  return (
    <li data-testid={`service-row-${i.id}`} className="row">
      <div className="row-main">
        <span className="svc">{i.service}</span>
        <span className="badge">{i.region}</span>
      </div>
      <div className="row-meta">
        <span className={`pill pill-${i.state}`}>{i.state}</span>
        <span className="metric">{i.latencyMs} ms</span>
        <span className="metric">{i.uptimePct}%</span>
      </div>
      <span className="muted small row-time">Updated {fmtTime(i.updatedAt)}</span>
    </li>
  );
});

export default function App() {
  const env = ENV;
  const [tab, setTab] = useState<Tab>("overview");
  const [theme, setTheme] = useState<Theme>(INITIAL_THEME);
  const [density, setDensity] = useState<Density>(() =>
    load<Density>("pl.density", ["comfortable", "compact"], "comfortable"),
  );
  const [defaultRegion, setDefaultRegion] = useState<string>(() => load<string>("pl.region", REGIONS, "all"));
  const [region, setRegion] = useState<string>(defaultRegion);
  const [data, setData] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<{ seq: number; text: string }[]>([]);
  const [windowNote, setWindowNote] = useState<string | null>(null);
  const seq = useRef(0);
  const pingRef = useRef(0);

  const addLog = useCallback((text: string) => {
    seq.current += 1;
    const entry = { seq: seq.current, text };
    setLog((l) => [entry, ...l]);
  }, []);

  const run = useCallback((p: Promise<Status>) => {
    setLoading(true);
    setError(null);
    p.then(setData, (e) => setError(e instanceof Error ? e.message : "Request failed")).finally(() =>
      setLoading(false),
    );
  }, []);

  useEffect(() => {
    run(initialRequest ?? requestStatus());
  }, [run]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  const openWindow = useCallback(() => {
    for (let i = openedWindows.length - 1; i >= 0; i--) if (openedWindows[i].closed) openedWindows.splice(i, 1);
    if (openedWindows.length + 1 >= MAX_WINDOWS) {
      setWindowNote(`Window limit reached (${MAX_WINDOWS} max).`);
      return;
    }
    const w = window.open(window.location.href, "_blank", "width=1100,height=760");
    if (w) {
      openedWindows.push(w);
      setWindowNote(`Opened window ${openedWindows.length + 1} of ${MAX_WINDOWS}.`);
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        openWindow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openWindow]);

  const switchTab = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    addLog(`Switched to ${t[0].toUpperCase()}${t.slice(1)} tab`);
  };
  const pickRegion = (r: string) => {
    if (r === region) return;
    setRegion(r);
    addLog(`Filter changed to ${regionLabel(r)}`);
  };
  const toggleTheme = () => {
    const next: Theme = theme === "light" ? "dark" : "light";
    setTheme(next);
    save("pl.theme", next);
    addLog(`Theme set to ${next}`);
  };
  const toggleDensity = () => {
    const next: Density = density === "comfortable" ? "compact" : "comfortable";
    setDensity(next);
    save("pl.density", next);
    addLog(`Density set to ${next}`);
  };
  const changeDefaultRegion = (r: string) => {
    setDefaultRegion(r);
    save("pl.region", r);
    setRegion(r);
    addLog(`Default region set to ${regionLabel(r)}`);
  };
  const refresh = () => {
    addLog("Manual refresh requested");
    run(requestStatus());
  };
  const ping = () => {
    pingRef.current += 1;
    setPings(pingRef.current);
    addLog(`Ping check #${pingRef.current} completed`);
  };

  const items = useMemo(
    () => (data?.items ?? []).filter((i) => region === "all" || i.region === region),
    [data, region],
  );

  return (
    <main data-testid="app-root" className={`app density-${density}`} data-theme={theme}>
      <nav className="sidebar" aria-label="Primary">
        <div className="brand">
          <span className="logo" aria-hidden="true">🚀</span>
          <span>PocketLaunch</span>
        </div>
        <div role="tablist" aria-orientation="vertical" className="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              data-testid={`tab-${t.id}`}
              aria-selected={tab === t.id}
              className={`tab ${tab === t.id ? "active" : ""}`}
              onClick={() => switchTab(t.id)}
            >
              <span aria-hidden="true" className="tab-icon">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </div>
        <p className="sidebar-foot">Season {data?.seasonId ?? "—"}</p>
      </nav>

      <div className="content">
        {tab === "overview" && (
          <section aria-labelledby="ov-title">
            <header className="page-header">
              <div>
                <h1 id="ov-title">PocketLaunch</h1>
                <p className="muted">Generated {fmtTime(data?.generatedAt)}</p>
              </div>
              <button data-testid="btn-refresh" className="btn primary" onClick={refresh} disabled={loading} aria-busy={loading}>
                {loading ? <span className="spinner" aria-hidden="true" /> : <span aria-hidden="true">↻</span>}
                {loading ? "Refreshing…" : "Refresh"}
              </button>
            </header>

            {error && (
              <div role="alert" className="error">
                Could not load status: {error}
              </div>
            )}

            <div className="kpis">
              {STATES.map((s) => (
                <div key={s} className={`kpi kpi-${s}`}>
                  <span className="kpi-label">{s[0].toUpperCase() + s.slice(1)}</span>
                  <span className="kpi-value" data-testid={`kpi-${s}`}>
                    {data ? data.summary[s] : loading ? "…" : "0"}
                  </span>
                </div>
              ))}
            </div>

            <div className="chips" role="group" aria-label="Region filter">
              {REGIONS.map((r) => (
                <button
                  key={r}
                  data-testid={`filter-region-${r}`}
                  aria-pressed={region === r}
                  className={`chip ${region === r ? "active" : ""}`}
                  onClick={() => pickRegion(r)}
                >
                  {r === "all" ? "All" : r}
                </button>
              ))}
            </div>

            <ul data-testid="service-list" className="service-list" aria-label="Service status">
              {items.map((i) => (
                <Row key={i.id} i={i} />
              ))}
              {!loading && data && items.length === 0 && <li className="empty">No services in this region.</li>}
              {!data && loading && <li className="empty">Loading services…</li>}
            </ul>
          </section>
        )}

        {tab === "activity" && (
          <section aria-labelledby="act-title">
            <header className="page-header">
              <div>
                <h1 id="act-title">Activity</h1>
                <p className="muted">Session interaction log</p>
              </div>
            </header>
            <div className="card ping-card">
              <div>
                <span className="kpi-label">Ping checks</span>
                <span className="kpi-value" data-testid="ping-count">{pings}</span>
              </div>
              <button data-testid="btn-ping-check" className="btn primary" onClick={ping}>
                Ping Check
              </button>
            </div>
            <ol className="log" aria-label="Activity log">
              {log.length === 0 && <li className="empty">No activity yet this session.</li>}
              {log.map((e) => (
                <li key={e.seq} className="log-entry">
                  <span className="seq">#{e.seq}</span>
                  <span>{e.text}</span>
                </li>
              ))}
            </ol>
          </section>
        )}

        {tab === "settings" && (
          <section aria-labelledby="set-title">
            <header className="page-header">
              <div>
                <h1 id="set-title">Settings</h1>
                <p className="muted">Preferences are saved on this device</p>
              </div>
            </header>
            <div className="card settings">
              <div className="setting">
                <div>
                  <div className="setting-label">Dark mode</div>
                  <div className="muted small">Currently {theme === "dark" ? "Dark" : "Light"}</div>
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
                  <div className="setting-label">Compact density</div>
                  <div className="muted small">Currently {density === "compact" ? "Compact" : "Comfortable"}</div>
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
              <div className="setting">
                <label htmlFor="default-region" className="setting-label">Default region</label>
                <select
                  id="default-region"
                  data-testid="select-default-region"
                  value={defaultRegion}
                  onChange={(e) => changeDefaultRegion(e.target.value)}
                >
                  {REGIONS.map((r) => (
                    <option key={r} value={r}>{regionLabel(r)}</option>
                  ))}
                </select>
              </div>
              <div className="setting">
                <div>
                  <div className="setting-label">Windows</div>
                  <div className="muted small">{windowNote ?? `⌘N opens a new window (up to ${MAX_WINDOWS})`}</div>
                </div>
                <button className="btn" onClick={openWindow}>New Window</button>
              </div>
            </div>

            <h2 className="section-title">About / Build Info</h2>
            <dl className="card about">
              <div><dt>AppBench Season</dt><dd data-testid="about-season">{data?.seasonId ?? (loading ? "Loading…" : "Unavailable")}</dd></div>
              <div><dt>Fixture URL</dt><dd className="mono">{env.fixtureBaseUrl}</dd></div>
              <div><dt>Data generated</dt><dd>{fmtTime(data?.generatedAt)}</dd></div>
              <div><dt>Spec version</dt><dd>1.0.0</dd></div>
            </dl>
          </section>
        )}
      </div>
    </main>
  );
}
