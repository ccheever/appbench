import { useCallback, useEffect, useRef, useState } from "react";
import "./index.css";

type ServiceState = "operational" | "degraded" | "maintenance";
interface ServiceItem {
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
  items: ServiceItem[];
}

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const THEME_KEY = "pocketlaunch.theme";
const REGION_KEY = "pocketlaunch.defaultRegion";
const DENSITY_KEY = "pocketlaunch.density";

function getParams() {
  const sp = new URLSearchParams(window.location.search);
  const base = sp.get("fixtureBaseUrl") || "http://127.0.0.1:4747";
  const nonce = sp.get("runNonce") || "dev-local";
  return { base: base.replace(/\/$/, ""), nonce };
}

function loadStored<T extends string>(key: string, fallback: T): T {
  try {
    const v = window.localStorage.getItem(key);
    if (v) return v as T;
  } catch {}
  return fallback;
}

export default function App() {
  const [{ base, nonce }] = useState(getParams);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const s = loadStored(THEME_KEY, "light");
    return s === "dark" ? "dark" : "light";
  });
  const [defaultRegion, setDefaultRegion] = useState<string>(() => loadStored(REGION_KEY, "All"));
  const [density, setDensity] = useState<"comfortable" | "compact">(() => {
    const s = loadStored(DENSITY_KEY, "comfortable");
    return s === "compact" ? "compact" : "comfortable";
  });
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [regionFilter, setRegionFilter] = useState<string>(() => loadStored(REGION_KEY, "All"));
  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const logSeq = useRef(1);

  const appendLog = useCallback((msg: string) => {
    setLog((prev) => [...prev, `#${logSeq.current++} ${msg}`]);
  }, []);

  const fetchStatus = useCallback(
    async (reason: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${base}/api/v1/pocket/status`, {
          headers: { "X-AppBench-Run-Nonce": nonce },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as StatusPayload;
        setData(json);
        if (reason !== "initial") appendLog(`Manual refresh — ${reason} @ ${json.generatedAt}`);
      } catch (e: any) {
        setError(e?.message ?? "Failed to load status");
      } finally {
        setLoading(false);
      }
    },
    [base, nonce, appendLog]
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(REGION_KEY, defaultRegion);
    } catch {}
  }, [defaultRegion]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DENSITY_KEY, density);
    } catch {}
  }, [density]);

  useEffect(() => {
    fetchStatus("initial");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchTab = (t: "overview" | "activity" | "settings") => {
    setTab(t);
    appendLog(`Switched to ${t} tab`);
  };

  const changeFilter = (r: string) => {
    setRegionFilter(r);
    appendLog(`Filter changed to ${r}`);
  };

  const toggleTheme = () => {
    setTheme((t) => (t === "light" ? "dark" : "light"));
    appendLog(`Theme toggled to ${theme === "light" ? "dark" : "light"}`);
  };

  const toggleDensity = () => {
    setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"));
    appendLog(`Density toggled to ${density === "comfortable" ? "compact" : "comfortable"}`);
  };

  const changeDefaultRegion = (r: string) => {
    setDefaultRegion(r);
    setRegionFilter(r);
    appendLog(`Default region set to ${r}`);
  };

  const ping = () => {
    setPingCount((c) => c + 1);
    appendLog(`Ping check #${pingCount + 1}`);
  };

  const filtered = (data?.items ?? []).filter(
    (it) => regionFilter === "All" || it.region === regionFilter
  );

  const chipId = (r: string) =>
    r === "All" ? "filter-region-all" : `filter-region-${r}`;

  return (
    <div data-testid="app-root" className={`shell density-${density}`}>
      <header className="topbar">
        <div className="brand">PocketLaunch</div>
        <nav className="tabs" role="tablist" aria-label="Primary">
          <button
            data-testid="tab-overview"
            role="tab"
            aria-selected={tab === "overview"}
            className={tab === "overview" ? "tab active" : "tab"}
            onClick={() => switchTab("overview")}
          >
            Overview
          </button>
          <button
            data-testid="tab-activity"
            role="tab"
            aria-selected={tab === "activity"}
            className={tab === "activity" ? "tab active" : "tab"}
            onClick={() => switchTab("activity")}
          >
            Activity
          </button>
          <button
            data-testid="tab-settings"
            role="tab"
            aria-selected={tab === "settings"}
            className={tab === "settings" ? "tab active" : "tab"}
            onClick={() => switchTab("settings")}
          >
            Settings
          </button>
        </nav>
      </header>

      <main className="content">
        {tab === "overview" && (
          <section aria-label="Overview">
            <div className="kpis">
              <div className="kpi">
                <span className="kpi-label">Operational</span>
                <span data-testid="kpi-operational" className="kpi-value">
                  {data ? data.summary.operational : "—"}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Degraded</span>
                <span data-testid="kpi-degraded" className="kpi-value">
                  {data ? data.summary.degraded : "—"}
                </span>
              </div>
              <div className="kpi">
                <span className="kpi-label">Maintenance</span>
                <span data-testid="kpi-maintenance" className="kpi-value">
                  {data ? data.summary.maintenance : "—"}
                </span>
              </div>
            </div>

            <div className="toolbar">
              <div className="chips" role="group" aria-label="Region filter">
                {REGIONS.map((r) => (
                  <button
                    key={r}
                    data-testid={chipId(r)}
                    className={regionFilter === r ? "chip active" : "chip"}
                    aria-pressed={regionFilter === r}
                    onClick={() => changeFilter(r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <button
                data-testid="btn-refresh"
                className="btn"
                onClick={() => fetchStatus("manual")}
                disabled={loading}
              >
                {loading ? "Loading…" : "Refresh"}
              </button>
            </div>
            {loading && <div role="status" className="muted">Loading status…</div>}
            {error && <div role="alert" className="error">Error: {error}</div>}
            {data && (
              <div className="muted small">
                Updated: {data.generatedAt} · Season {data.seasonId}
              </div>
            )}

            <div data-testid="service-list" className="list" role="list">
              {filtered.map((it) => (
                <article
                  key={it.id}
                  data-testid={`service-row-${it.id}`}
                  role="listitem"
                  className="card"
                >
                  <div className="card-top">
                    <span className="svc-name">{it.service}</span>
                    <span className={`pill pill-${it.state}`}>{it.state}</span>
                  </div>
                  <div className="card-meta">
                    <span className="badge">{it.region}</span>
                    <span>{it.latencyMs} ms</span>
                    <span>{it.uptimePct}%</span>
                  </div>
                  <div className="muted small">Updated: {it.updatedAt}</div>
                </article>
              ))}
              {data && filtered.length === 0 && (
                <div className="muted">No services in this region.</div>
              )}
            </div>
          </section>
        )}

        {tab === "activity" && (
          <section aria-label="Activity">
            <div className="activity-head">
              <button data-testid="btn-ping-check" className="btn primary" onClick={ping}>
                Ping Check
              </button>
              <div>
                Checks: <span data-testid="ping-count">{pingCount}</span>
              </div>
            </div>
            <h2>Interaction log</h2>
            <ul className="log">
              {log.length === 0 && <li className="muted">No activity yet.</li>}
              {log.map((entry, i) => (
                <li key={i}>{entry}</li>
              ))}
            </ul>
          </section>
        )}

        {tab === "settings" && (
          <section aria-label="Settings">
            <div className="card settings-row">
              <div>
                <div className="row-title">Theme</div>
                <div className="muted small">Current: {theme}</div>
              </div>
              <button data-testid="toggle-theme" className="btn" onClick={toggleTheme} role="switch" aria-checked={theme === "dark"}>
                Switch to {theme === "light" ? "Dark" : "Light"}
              </button>
            </div>

            <div className="card settings-row">
              <div>
                <div className="row-title">Default region</div>
                <div className="muted small">Persisted across relaunch</div>
              </div>
              <select
                data-testid="select-default-region"
                value={defaultRegion}
                onChange={(e) => changeDefaultRegion(e.target.value)}
                className="select"
                aria-label="Default region"
              >
                {REGIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="card settings-row">
              <div>
                <div className="row-title">Density</div>
                <div className="muted small">Current: {density}</div>
              </div>
              <button data-testid="toggle-density" className="btn" onClick={toggleDensity} role="switch" aria-checked={density === "compact"}>
                Switch to {density === "comfortable" ? "Compact" : "Comfortable"}
              </button>
            </div>

            <div className="card">
              <h2>About / Build Info</h2>
              <div>
                AppBench Season: <span data-testid="about-season">{data ? data.seasonId : "—"}</span>
              </div>
              <div className="muted small" data-testid="about-fixture-url">
                Fixture: {base}
              </div>
              <div className="muted small">App 01-pocket-launch v1.0.0</div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
