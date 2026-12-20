import { memo, useCallback, useEffect, useMemo, useState } from "react";
import "./styles.css";

type State = "operational" | "degraded" | "maintenance";
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface Status { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[]; }
type Tab = "overview" | "activity" | "settings";
interface Res { ok: boolean; status: number; data?: Status | null; error?: string }
interface Env { fixtureBaseUrl?: string; runNonce?: string; fetchStatus?: (initial: boolean) => Promise<Res> }

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const STATES: State[] = ["operational", "degraded", "maintenance"];
const TABS: [Tab, string, string][] = [["overview", "Overview", "◉"], ["activity", "Activity", "≋"], ["settings", "Settings", "⚙"]];
const bridge = (window as unknown as { __APPBENCH_ENV__?: Env }).__APPBENCH_ENV__;
const env = (() => {
  const q = new URLSearchParams(window.location.search);
  return {
    base: (q.get("fixtureBaseUrl") ?? bridge?.fixtureBaseUrl ?? "http://127.0.0.1:4747").replace(/\/$/, ""),
    nonce: q.get("runNonce") ?? bridge?.runNonce ?? "dev-local",
  };
})();

const load = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
const fmt = (iso?: string) => (iso ? iso.replace("T", " ").replace(/(:\d\d)?(\.\d+)?Z$/, "") + " UTC" : "—");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

async function requestStatus(initial: boolean): Promise<Status> {
  if (bridge?.fetchStatus) {
    const r = await bridge.fetchStatus(initial);
    if (!r.ok || !r.data) throw new Error(r.error ?? `HTTP ${r.status}`);
    return r.data;
  }
  const res = await fetch(`${env.base}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": env.nonce }, cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const Row = memo(function Row({ i }: { i: Item }) {
  return (
    <li data-testid={`service-row-${i.id}`} className="row">
      <div className="row-main">
        <span className="svc">{i.service}</span>
        <span className="badge">{i.region}</span>
      </div>
      <span className={`pill pill-${i.state}`}>{i.state}</span>
      <div className="metrics">
        <span><b>{i.latencyMs} ms</b><small>latency</small></span>
        <span><b>{i.uptimePct}%</b><small>uptime</small></span>
      </div>
      <span className="updated muted">Updated {fmt(i.updatedAt)}</span>
    </li>
  );
});

export default function App() {
  const [tab, setTab] = useState<Tab>("overview");
  const [theme, setTheme] = useState(() => (load("pl.theme", "light") === "dark" ? "dark" : "light"));
  const [defRegion, setDefRegion] = useState(() => { const r = load("pl.region", "All"); return REGIONS.includes(r) ? r : "All"; });
  const [density, setDensity] = useState(() => (load("pl.density", "comfortable") === "compact" ? "compact" : "comfortable"));
  const [filter, setFilter] = useState(defRegion);
  const [data, setData] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<{ n: number; text: string }[]>([]);

  const addLog = useCallback((text: string) => setLog((l) => [{ n: (l[0]?.n ?? 0) + 1, text }, ...l]), []);

  const fetchStatus = useCallback(async (initial: boolean) => {
    setLoading(true); setError(null);
    try { setData(await requestStatus(initial)); }
    catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void fetchStatus(true); }, [fetchStatus]);
  useEffect(() => { document.documentElement.dataset.theme = theme; save("pl.theme", theme); }, [theme]);
  useEffect(() => save("pl.density", density), [density]);
  useEffect(() => save("pl.region", defRegion), [defRegion]);

  const go = (t: Tab) => { if (t !== tab) { setTab(t); addLog(`Switched to ${cap(t)} tab`); } };
  const pickFilter = (r: string) => { if (r !== filter) { setFilter(r); addLog(`Filter changed to ${r}`); } };
  const toggleTheme = () => { const t = theme === "dark" ? "light" : "dark"; setTheme(t); addLog(`Theme set to ${t}`); };
  const toggleDensity = () => { const d = density === "compact" ? "comfortable" : "compact"; setDensity(d); addLog(`Density set to ${d}`); };
  const refresh = () => { addLog("Manual refresh"); void fetchStatus(false); };
  const ping = () => { const n = pings + 1; setPings(n); addLog(`Ping check #${n}`); };

  const items = useMemo(() => (data?.items ?? []).filter((i) => filter === "All" || i.region === filter), [data, filter]);

  return (
    <div data-testid="app-root" className={`shell ${density}`} data-theme={theme}>
      <nav className="sidebar" role="tablist" aria-label="Main navigation">
        <div className="brand"><span className="logo" aria-hidden>🚀</span>PocketLaunch</div>
        {TABS.map(([id, label, icon]) => (
          <button key={id} data-testid={`tab-${id}`} role="tab" aria-selected={tab === id}
            className={`tab ${tab === id ? "active" : ""}`} onClick={() => go(id)}>
            <span aria-hidden className="tab-icon">{icon}</span>{label}
          </button>
        ))}
      </nav>

      <main className="content">
        {tab === "overview" && (
          <section aria-label="Overview">
            <header className="page-head">
              <div>
                <h1>PocketLaunch</h1>
                <p className="muted">Status generated {fmt(data?.generatedAt)}</p>
              </div>
              <button data-testid="btn-refresh" className="btn primary" onClick={refresh} disabled={loading} aria-busy={loading}>
                {loading && <span className="spinner" aria-hidden />}{loading ? "Refreshing…" : "Refresh"}
              </button>
            </header>
            {error && <div className="error" role="alert">Could not load status: {error}</div>}
            <div className="kpis">
              {STATES.map((s) => (
                <div key={s} className={`kpi kpi-${s}`}>
                  <span className="kpi-label">{cap(s)}</span>
                  <span data-testid={`kpi-${s}`} className="kpi-value">{data ? data.summary[s] : "–"}</span>
                </div>
              ))}
            </div>
            <div className="chips" role="group" aria-label="Region filter">
              {REGIONS.map((r) => (
                <button key={r} data-testid={`filter-region-${r === "All" ? "all" : r}`} aria-pressed={filter === r}
                  className={`chip ${filter === r ? "on" : ""}`} onClick={() => pickFilter(r)}>{r}</button>
              ))}
            </div>
            <ul data-testid="service-list" className="list" role="list" aria-label="Services">
              {items.map((i) => <Row key={i.id} i={i} />)}
              {data && items.length === 0 && <li className="empty muted">No services in {filter}.</li>}
              {!data && !error && <li className="empty muted">Loading services…</li>}
            </ul>
          </section>
        )}

        {tab === "activity" && (
          <section aria-label="Activity">
            <header className="page-head"><div><h1>Activity</h1><p className="muted">Session interaction log</p></div></header>
            <div className="card ping">
              <div>
                <span className="kpi-label">Ping checks</span>
                <span data-testid="ping-count" className="kpi-value">{pings}</span>
              </div>
              <button data-testid="btn-ping-check" className="btn primary" onClick={ping}>Ping Check</button>
            </div>
            <ol className="log card" aria-label="Activity log">
              {log.length === 0 && <li className="muted">No activity yet.</li>}
              {log.map((e) => (<li key={e.n}><span className="seq">#{e.n}</span>{e.text}</li>))}
            </ol>
          </section>
        )}

        {tab === "settings" && (
          <section aria-label="Settings">
            <header className="page-head"><div><h1>Settings</h1><p className="muted">Saved locally on this Mac</p></div></header>
            <div className="card settings">
              <div className="setting">
                <div><b>Dark mode</b><p className="muted">Currently {theme === "dark" ? "Dark" : "Light"}</p></div>
                <button data-testid="toggle-theme" role="switch" aria-checked={theme === "dark"} aria-label="Dark mode"
                  className={`switch ${theme === "dark" ? "on" : ""}`} onClick={toggleTheme}><span /></button>
              </div>
              <div className="setting">
                <div><b>Compact density</b><p className="muted">Currently {density === "compact" ? "Compact" : "Comfortable"}</p></div>
                <button data-testid="toggle-density" role="switch" aria-checked={density === "compact"} aria-label="Compact density"
                  className={`switch ${density === "compact" ? "on" : ""}`} onClick={toggleDensity}><span /></button>
              </div>
              <div className="setting">
                <label htmlFor="def-region"><b>Default region</b><p className="muted">Applied on launch</p></label>
                <select id="def-region" data-testid="select-default-region" value={defRegion}
                  onChange={(e) => { setDefRegion(e.target.value); setFilter(e.target.value); addLog(`Default region set to ${e.target.value}`); }}>
                  {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
            </div>
            <h2>About / Build Info</h2>
            <dl className="card about">
              <dt>AppBench Season</dt><dd data-testid="about-season">{data?.seasonId ?? (error ? "Unavailable" : "Loading…")}</dd>
              <dt>Fixture URL</dt><dd>{env.base}</dd>
              <dt>Data generated</dt><dd>{fmt(data?.generatedAt)}</dd>
            </dl>
          </section>
        )}
      </main>
    </div>
  );
}
