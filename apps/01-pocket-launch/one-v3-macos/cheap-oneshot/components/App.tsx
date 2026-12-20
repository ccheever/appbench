export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return { fixtureBaseUrl: "http://127.0.0.1:4747", runNonce: "dev-local" };
}

import { useCallback, useEffect, useState } from "react";

type State = "operational" | "degraded" | "maintenance";
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface StatusResp { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[]; }

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const regionTestId = (r: string) => (r === "All" ? "filter-region-all" : `filter-region-${r}`);

function pillColor(s: State, dark: boolean): { bg: string; fg: string } {
  if (s === "operational") return dark ? { bg: "#14532d", fg: "#dcfce7" } : { bg: "#dcfce7", fg: "#14532d" };
  if (s === "degraded") return dark ? { bg: "#713f12", fg: "#fef9c3" } : { bg: "#fef9c3", fg: "#713f12" };
  return dark ? { bg: "#581c87", fg: "#f3e8ff" } : { bg: "#ede9fe", fg: "#4c1d95" };
}

export default function App() {
  const [env] = useState(getAppBenchEnv);
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    typeof localStorage !== "undefined" ? ((localStorage.getItem("pl-theme") as "light" | "dark") || "light") : "light"
  );
  const [density, setDensity] = useState<"compact" | "comfortable">(() =>
    typeof localStorage !== "undefined" ? ((localStorage.getItem("pl-density") as any) || "comfortable") : "comfortable"
  );
  const [region, setRegion] = useState<string>(() =>
    typeof localStorage !== "undefined" ? (localStorage.getItem("pl-default-region") || "All") : "All"
  );
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<string[]>([]);

  const dark = theme === "dark";
  const stamp = data?.generatedAt ?? "";

  const addLog = useCallback((msg: string, ts?: string) => {
    setLog((p) => [...p, `${ts ?? ""} — ${msg}`.trim()]);
  }, []);

  const fetchStatus = useCallback(async (reason: string) => {
    const { fixtureBaseUrl, runNonce } = getAppBenchEnv();
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, {
        headers: { "X-AppBench-Run-Nonce": runNonce },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as StatusResp;
      setData(j);
      if (reason !== "initial") addLog(`Manual refresh (${reason}) @ ${j.generatedAt}`, j.generatedAt);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load status");
    } finally {
      setLoading(false);
    }
  }, [addLog]);

  useEffect(() => { fetchStatus("initial"); }, [fetchStatus]);

  useEffect(() => {
    try {
      localStorage.setItem("pl-theme", theme);
      localStorage.setItem("pl-density", density);
      localStorage.setItem("pl-default-region", region);
    } catch {}
  }, [theme, density, region]);

  useEffect(() => {
    const openWin = () => {
      try {
        const count = Number(sessionStorage.getItem("pl-win-count") || "1");
        if (count >= 3) return;
        sessionStorage.setItem("pl-win-count", String(count + 1));
        window.open(window.location.href, "_blank");
      } catch { window.open(window.location.href, "_blank"); }
    };
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") { e.preventDefault(); openWin(); }
    };
    (window as any).__plNewWindow = openWin;
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const switchTab = (t: typeof tab) => {
    setTab(t);
    addLog(`Switched to ${t} tab @ ${stamp}`, stamp);
  };
  const pickRegion = (r: string) => {
    setRegion(r);
    addLog(`Filter changed to ${r} @ ${stamp}`, stamp);
  };
  const toggleTheme = () => {
    setTheme((t) => (t === "light" ? "dark" : "light"));
    addLog(`Theme toggled to ${theme === "light" ? "dark" : "light"} @ ${stamp}`, stamp);
  };
  const toggleDensity = () => setDensity((d) => (d === "compact" ? "comfortable" : "compact"));

  const filtered = (data?.items ?? []).filter((i) => (region === "All" ? true : i.region === region));
  const rowPad = density === "compact" ? "8px 12px" : "16px";

  const bg = dark ? "#0f1115" : "#f6f7f9";
  const card = dark ? "#1a1e26" : "#ffffff";
  const text = dark ? "#f2f4f8" : "#111418";
  const muted = dark ? "#aab2c0" : "#5b6472";
  const border = dark ? "#2c3340" : "#e2e6ec";
  const accent = "#2563eb";

  return (
    <main data-testid="app-root" style={{ background: bg, color: text, minHeight: "100vh", fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif", margin: 0 }}>
      <header style={{ background: card, borderBottom: `1px solid ${border}`, padding: "12px 20px", display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 20, margin: 0, fontWeight: 700 }}>PocketLaunch</h1>
        <nav style={{ display: "flex", gap: 8 }} aria-label="Primary">
          <button data-testid="tab-overview" onClick={() => switchTab("overview")} style={navStyle(tab === "overview", accent, dark)}>Overview</button>
          <button data-testid="tab-activity" onClick={() => switchTab("activity")} style={navStyle(tab === "activity", accent, dark)}>Activity</button>
          <button data-testid="tab-settings" onClick={() => switchTab("settings")} style={navStyle(tab === "settings", accent, dark)}>Settings</button>
        </nav>
        <span style={{ marginLeft: "auto", fontSize: 12, color: muted }}>{data ? `Updated: ${data.generatedAt}` : ""}</span>
        <button onClick={() => (window as any).__plNewWindow?.()} title="New Window (Cmd+N)" style={{ fontSize: 13, padding: "8px 12px", minHeight: 44, borderRadius: 8, border: `1px solid ${border}`, background: dark ? "#222936" : "#eef2f7", color: text, cursor: "pointer" }}>New Window</button>
      </header>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: 20 }}>
        {tab === "overview" && (
          <section aria-label="Overview">
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
              <div data-testid="kpi-operational" style={kpi(card, border, "#16a34a")}>{data?.summary.operational ?? "—"} Operational</div>
              <div data-testid="kpi-degraded" style={kpi(card, border, "#ca8a04")}>{data?.summary.degraded ?? "—"} Degraded</div>
              <div data-testid="kpi-maintenance" style={kpi(card, border, "#7c3aed")}>{data?.summary.maintenance ?? "—"} Maintenance</div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }} role="group" aria-label="Region filter">
              {REGIONS.map((r) => (
                <button key={r} data-testid={regionTestId(r)} onClick={() => pickRegion(r)}
                  style={{ minHeight: 44, minWidth: 44, padding: "10px 14px", borderRadius: 999, cursor: "pointer", fontWeight: region === r ? 700 : 400,
                    background: region === r ? accent : card, color: region === r ? "#fff" : text, border: `1px solid ${region === r ? accent : border}` }}>
                  {r === "All" ? "All" : r}
                </button>
              ))}
            </div>
            <button data-testid="btn-refresh" onClick={() => fetchStatus("button")} style={{ minHeight: 44, padding: "10px 18px", borderRadius: 8, background: accent, color: "#fff", border: "none", cursor: "pointer", fontWeight: 600, marginBottom: 12 }}>
              Refresh
            </button>
            {loading && <p role="status">Loading…</p>}
            {error && <p role="alert" style={{ color: dark ? "#fca5a5" : "#b91c1c" }}>Error: {error}</p>}
            <div data-testid="service-list" style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 520, overflowY: "auto", padding: 4 }}>
              {filtered.map((i) => {
                const pill = pillColor(i.state, dark);
                return (
                  <article key={i.id} data-testid={`service-row-${i.id}`} style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: rowPad }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15 }}>{i.service}</strong>
                      <span style={{ fontSize: 12, background: dark ? "#222936" : "#eef2f7", color: muted, borderRadius: 6, padding: "2px 8px" }}>{i.region}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, background: pill.bg, color: pill.fg, borderRadius: 999, padding: "4px 10px", marginLeft: "auto" }}>{i.state}</span>
                    </div>
                    <div style={{ display: "flex", gap: 16, marginTop: 6, fontSize: 13, color: muted, flexWrap: "wrap" }}>
                      <span>{i.latencyMs} ms</span>
                      <span>{i.uptimePct}%</span>
                      <span>{i.updatedAt}</span>
                    </div>
                  </article>
                );
              })}
              {!loading && filtered.length === 0 && <p>No services in this region.</p>}
            </div>
          </section>
        )}

        {tab === "activity" && (
          <section aria-label="Activity">
            <h2 style={{ fontSize: 18 }}>Activity</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
              <button data-testid="btn-ping-check" onClick={() => { setPingCount((c) => c + 1); addLog(`Ping check #${pingCount + 1} @ ${stamp}`, stamp); }}
                style={{ minHeight: 44, padding: "10px 18px", borderRadius: 8, background: accent, color: "#fff", border: "none", cursor: "pointer", fontWeight: 600 }}>
                Ping Check
              </button>
              <span>Checks: <strong data-testid="ping-count">{pingCount}</strong></span>
            </div>
            <ul style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: "12px 16px", listStyle: "none", margin: 0, display: "flex", flexDirection: "column", gap: 6, maxHeight: 480, overflowY: "auto" }}>
              {log.length === 0 && <li style={{ color: muted }}>No activity yet.</li>}
              {log.map((l, idx) => <li key={idx} style={{ fontSize: 13, borderBottom: `1px solid ${border}`, padding: "6px 0" }}>{l}</li>)}
            </ul>
          </section>
        )}

        {tab === "settings" && (
          <section aria-label="Settings">
            <h2 style={{ fontSize: 18 }}>Settings</h2>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <span>Theme: {theme === "light" ? "Light" : "Dark"}</span>
                <button data-testid="toggle-theme" onClick={toggleTheme} role="switch" aria-checked={dark} style={{ minHeight: 44, minWidth: 44, padding: "10px 18px", borderRadius: 8, background: accent, color: "#fff", border: "none", cursor: "pointer", fontWeight: 600 }}>
                  Switch to {dark ? "Light" : "Dark"}
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <label htmlFor="region-select">Default region</label>
                <select id="region-select" data-testid="select-default-region" value={region} onChange={(e) => pickRegion(e.target.value)}
                  style={{ minHeight: 44, padding: "8px 12px", borderRadius: 8, background: dark ? "#222936" : "#fff", color: text, border: `1px solid ${border}` }}>
                  {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <span>Density: {density === "compact" ? "Compact" : "Comfortable"}</span>
                <button data-testid="toggle-density" onClick={toggleDensity} role="switch" aria-checked={density === "compact"} style={{ minHeight: 44, padding: "10px 18px", borderRadius: 8, border: `1px solid ${border}`, background: dark ? "#222936" : "#eef2f7", color: text, cursor: "pointer", fontWeight: 600 }}>
                  Toggle density
                </button>
              </div>
              <div style={{ borderTop: `1px solid ${border}`, paddingTop: 12 }}>
                <h3 style={{ fontSize: 15, margin: "0 0 8px" }}>About / Build Info</h3>
                <p style={{ margin: 0, fontSize: 13 }}>AppBench Season: <span data-testid="about-season">{data?.seasonId ?? "—"}</span></p>
                <p style={{ margin: "4px 0 0", fontSize: 13, color: muted, wordBreak: "break-all" }}>Fixture: {env.fixtureBaseUrl}</p>
                {data && <p style={{ margin: "4px 0 0", fontSize: 12, color: muted }}>Generated: {data.generatedAt}</p>}
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

function navStyle(active: boolean, accent: string, dark: boolean): React.CSSProperties {
  return { minHeight: 44, minWidth: 44, padding: "10px 16px", borderRadius: 8, cursor: "pointer", fontWeight: 600, border: "1px solid transparent", background: active ? accent : "transparent", color: active ? "#fff" : dark ? "#cbd5e1" : "#334155" };
}
function kpi(card: string, border: string, stripe: string): React.CSSProperties {
  return { background: card, border: `1px solid ${border}`, borderLeft: `5px solid ${stripe}`, borderRadius: 10, padding: "14px 18px", fontSize: 15, fontWeight: 700, flex: "1 1 160px" };
}
