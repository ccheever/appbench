import { useCallback, useEffect, useState } from "react";

type Svc = {
  id: string; service: string; region: string; state: string;
  latencyMs: number; uptimePct: number; updatedAt: string;
};
type StatusResp = {
  generatedAt: string; seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: Svc[];
};

function env(): { base: string; nonce: string } {
  const w = window as any;
  const q = new URLSearchParams(window.location.search);
  const base =
    w.__APPBENCH_ENV__?.fixtureBaseUrl ?? q.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747";
  const nonce =
    w.__APPBENCH_ENV__?.runNonce ?? q.get("runNonce") ?? "dev-local";
  return { base: String(base).replace(/\/$/, ""), nonce: String(nonce) };
}

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

export default function App() {
  const [{ base, nonce }] = useState(env);
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (localStorage.getItem("pl-theme") as any) || "light"
  );
  const [density, setDensity] = useState<"comfortable" | "compact">(
    () => (localStorage.getItem("pl-density") as any) || "comfortable"
  );
  const [region, setRegion] = useState<string>(
    () => localStorage.getItem("pl-region") || "All"
  );
  const [ping, setPing] = useState(0);
  const [log, setLog] = useState<string[]>([]);

  const stamp = data?.generatedAt ?? "";
  const addLog = useCallback((msg: string) => {
    setLog((p) => [`${p.length + 1}. ${msg}`, ...p].slice(0, 100));
  }, []);

  const fetchStatus = useCallback(async (reason: string) => {
    setLoading(true); setError("");
    try {
      const r = await fetch(`${base}/api/v1/pocket/status`, {
        headers: { "X-AppBench-Run-Nonce": nonce },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as StatusResp;
      setData(j);
      if (reason !== "initial") addLog(`Manual refresh — ${reason} (as of ${j.generatedAt})`);
    } catch (e: any) {
      setError(e?.message ?? "fetch failed");
    } finally {
      setLoading(false);
    }
  }, [base, nonce, addLog]);

  useEffect(() => { void fetchStatus("initial"); }, [fetchStatus]);
  useEffect(() => {
    document.body.style.background = theme === "dark" ? "#0f141b" : "#f4f6f9";
    document.body.style.color = theme === "dark" ? "#f1f5f9" : "#111827";
    localStorage.setItem("pl-theme", theme);
  }, [theme]);
  useEffect(() => { localStorage.setItem("pl-region", region); }, [region]);
  useEffect(() => { localStorage.setItem("pl-density", density); }, [density]);

  const switchTab = (t: typeof tab) => {
    setTab(t);
    addLog(`Switched to ${t} tab (as of ${stamp || "loading"})`);
  };
  const pickRegion = (r: string) => {
    setRegion(r);
    addLog(`Filter changed to ${r} (as of ${stamp || "loading"})`);
  };
  const toggleTheme = () => {
    setTheme((t) => (t === "light" ? "dark" : "light"));
    addLog(`Theme toggled to ${theme === "light" ? "dark" : "light"} (as of ${stamp || "loading"})`);
  };

  const dark = theme === "dark";
  const compact = density === "compact";
  const c = {
    bg: dark ? "#0f141b" : "#f4f6f9",
    card: dark ? "#1a2230" : "#ffffff",
    text: dark ? "#f1f5f9" : "#111827",
    sub: dark ? "#aeb9c7" : "#5b6472",
    border: dark ? "#2c3a4f" : "#e2e8f0",
    accent: "#2563eb",
  };
  const filtered = (data?.items ?? []).filter((s) => region === "All" || s.region === region);
  const pill = (s: string): React.CSSProperties => ({
    background: s === "operational" ? (dark ? "#14532d" : "#dcfce7") : s === "degraded" ? (dark ? "#713f12" : "#fef9c3") : (dark ? "#7f1d1d" : "#fee2e2"),
    color: s === "operational" ? (dark ? "#bbf7d0" : "#166534") : s === "degraded" ? (dark ? "#fde68a" : "#854d0e") : (dark ? "#fecaca" : "#991b1b"),
    borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 700,
  });

  return (
    <div data-testid="app-root" style={{ background: c.bg, color: c.text, minHeight: "100vh", fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif" }}>
      <header style={{ padding: "16px 20px 0", maxWidth: 900, margin: "0 auto" }}>
        <h1 style={{ margin: 0, fontSize: 24 }}>PocketLaunch</h1>
        {stamp && <div style={{ color: c.sub, fontSize: 12 }}>Generated at {stamp}</div>}
        <nav style={{ display: "flex", gap: 8, marginTop: 12 }} role="tablist">
          <button data-testid="tab-overview" role="tab" aria-selected={tab === "overview"} onClick={() => switchTab("overview")} style={tabBtn(tab === "overview", c)}>Overview</button>
          <button data-testid="tab-activity" role="tab" aria-selected={tab === "activity"} onClick={() => switchTab("activity")} style={tabBtn(tab === "activity", c)}>Activity</button>
          <button data-testid="tab-settings" role="tab" aria-selected={tab === "settings"} onClick={() => switchTab("settings")} style={tabBtn(tab === "settings", c)}>Settings</button>
        </nav>
      </header>

      <main style={{ maxWidth: 900, margin: "0 auto", padding: 20 }}>
        {tab === "overview" && (
          <section>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <div data-testid="kpi-operational" style={kpi(c)}><small>Operational</small><strong style={{ fontSize: 26 }}>{data?.summary.operational ?? "—"}</strong></div>
              <div data-testid="kpi-degraded" style={kpi(c)}><small>Degraded</small><strong style={{ fontSize: 26 }}>{data?.summary.degraded ?? "—"}</strong></div>
              <div data-testid="kpi-maintenance" style={kpi(c)}><small>Maintenance</small><strong style={{ fontSize: 26 }}>{data?.summary.maintenance ?? "—"}</strong></div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }}>
              {REGIONS.map((r) => {
                const id = r === "All" ? "filter-region-all" : `filter-region-${r}`;
                const active = region === r;
                return (
                  <button key={r} data-testid={id} onClick={() => pickRegion(r)}
                    style={{ minHeight: 44, padding: "8px 14px", borderRadius: 999, border: `1px solid ${c.border}`, background: active ? c.accent : c.card, color: active ? "#fff" : c.text, fontWeight: 600, cursor: "pointer" }}>
                    {r}
                  </button>
                );
              })}
            </div>
            <button data-testid="btn-refresh" onClick={() => fetchStatus("manual")} disabled={loading}
              style={{ minHeight: 44, padding: "10px 18px", borderRadius: 8, background: c.accent, color: "#fff", border: "none", fontWeight: 700, cursor: "pointer" }}>
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            {loading && <div role="status" style={{ marginTop: 8, color: c.sub }}>Loading status…</div>}
            {error && <div role="alert" style={{ marginTop: 8, color: "#ef4444" }}>Error: {error}</div>}
            <div data-testid="service-list" role="list" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10, maxHeight: 480, overflowY: "auto" }}>
              {filtered.map((s) => (
                <div key={s.id} data-testid={`service-row-${s.id}`} role="listitem"
                  style={{ background: c.card, border: `1px solid ${c.border}`, borderRadius: 10, padding: compact ? "6px 12px" : "14px 16px", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{s.service}</div>
                    <div style={{ fontSize: 12, color: c.sub }}>{s.region} · Updated {s.updatedAt}</div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 12, background: dark ? "#243247" : "#eef2ff", padding: "3px 8px", borderRadius: 6 }}>{s.region}</span>
                    <span style={pill(s.state)}>{s.state}</span>
                    <span style={{ fontSize: 13 }}>{s.latencyMs} ms</span>
                    <span style={{ fontSize: 13 }}>{s.uptimePct}%</span>
                  </div>
                </div>
              ))}
              {filtered.length === 0 && !loading && <div style={{ color: c.sub }}>No services in this region.</div>}
            </div>
          </section>
        )}

        {tab === "activity" && (
          <section>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <button data-testid="btn-ping-check" onClick={() => { setPing((p) => p + 1); addLog(`Ping check #${ping + 1} (as of ${stamp || "loading"})`); }}
                style={{ minHeight: 44, padding: "10px 18px", borderRadius: 8, background: c.accent, color: "#fff", border: "none", fontWeight: 700, cursor: "pointer" }}>
                Ping Check
              </button>
              <div>Checks: <span data-testid="ping-count" style={{ fontWeight: 800, fontSize: 20 }}>{ping}</span></div>
            </div>
            <ul style={{ marginTop: 16, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
              {log.length === 0 && <li style={{ color: c.sub }}>No activity yet.</li>}
              {log.map((l, i) => (
                <li key={i} style={{ background: c.card, border: `1px solid ${c.border}`, borderRadius: 8, padding: "10px 12px", fontSize: 14 }}>{l}</li>
              ))}
            </ul>
          </section>
        )}

        {tab === "settings" && (
          <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ ...kpi(c), flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <span>Theme: {theme === "dark" ? "Dark" : "Light"}</span>
              <button data-testid="toggle-theme" role="switch" aria-checked={dark} onClick={toggleTheme}
                style={{ minHeight: 44, minWidth: 90, borderRadius: 8, border: `1px solid ${c.border}`, background: dark ? "#111827" : "#fff", color: c.text, fontWeight: 700, cursor: "pointer" }}>
                {dark ? "Dark" : "Light"}
              </button>
            </div>
            <div style={{ ...kpi(c), flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <label htmlFor="region-sel">Default region</label>
              <select id="region-sel" data-testid="select-default-region" value={region} onChange={(e) => pickRegion(e.target.value)}
                style={{ minHeight: 44, borderRadius: 8, padding: "0 12px", background: c.card, color: c.text, border: `1px solid ${c.border}` }}>
                {REGIONS.filter((r) => r !== "All").concat("All").map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div style={{ ...kpi(c), flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <span>Density: {density}</span>
              <button data-testid="toggle-density" role="switch" aria-checked={compact} onClick={() => setDensity((d) => (d === "compact" ? "comfortable" : "compact"))}
                style={{ minHeight: 44, minWidth: 120, borderRadius: 8, border: `1px solid ${c.border}`, background: c.card, color: c.text, fontWeight: 700, cursor: "pointer" }}>
                {compact ? "Compact" : "Comfortable"}
              </button>
            </div>
            <div style={kpi(c)}>
              <strong>About / Build Info</strong>
              <div data-testid="about-season" style={{ marginTop: 6 }}>AppBench Season {data?.seasonId ?? "…"}</div>
              <div style={{ fontSize: 12, color: c.sub, wordBreak: "break-all" }}>Fixture: {base}</div>
              {stamp && <div style={{ fontSize: 12, color: c.sub }}>Generated at {stamp}</div>}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function tabBtn(active: boolean, c: any): React.CSSProperties {
  return { minHeight: 44, padding: "10px 18px", borderRadius: 8, border: `1px solid ${c.border}`, background: active ? "#2563eb" : c.card, color: active ? "#fff" : c.text, fontWeight: 700, cursor: "pointer" };
}
function kpi(c: any): React.CSSProperties {
  return { background: c.card, border: `1px solid ${c.border}`, borderRadius: 12, padding: "14px 16px", flex: "1 1 160px", display: "flex", flexDirection: "column", gap: 4 };
}
