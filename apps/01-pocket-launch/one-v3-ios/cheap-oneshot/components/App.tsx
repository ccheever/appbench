import { useCallback, useEffect, useRef, useState } from "react";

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

type SvcState = "operational" | "degraded" | "maintenance";
interface SvcItem {
  id: string;
  service: string;
  region: string;
  state: SvcState;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
}
interface StatusResp {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: SvcItem[];
}

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const regionTestId = (r: string) =>
  r === "All" ? "filter-region-all" : `filter-region-${r}`;

function pillColors(state: SvcState, theme: string): { bg: string; fg: string } {
  if (state === "operational")
    return theme === "dark" ? { bg: "#14532d", fg: "#bbf7d0" } : { bg: "#dcfce7", fg: "#14532d" };
  if (state === "degraded")
    return theme === "dark" ? { bg: "#713f12", fg: "#fde68a" } : { bg: "#fef3c7", fg: "#92400e" };
  return theme === "dark" ? { bg: "#7f1d1d", fg: "#fecaca" } : { bg: "#fee2e2", fg: "#991b1b" };
}

export default function App() {
  const [{ fixtureBaseUrl, runNonce }] = useState(getAppBenchEnv);
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [region, setRegion] = useState("All");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const seq = useRef(1);

  const stamp = data?.generatedAt ?? "";

  const addLog = useCallback(
    (msg: string) => {
      const n = seq.current++;
      setLog((p) => [`#${n} [${stamp}] ${msg}`, ...p].slice(0, 100));
    },
    [stamp]
  );

  const fetchStatus = useCallback(
    async (logIt: boolean) => {
      setLoading(true);
      setError("");
      try {
        const r = await fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, {
          headers: { "X-AppBench-Run-Nonce": runNonce },
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = (await r.json()) as StatusResp;
        setData(j);
        if (logIt) addLog(`Manual refresh — ${j.items.length} services (${j.generatedAt})`);
      } catch (e: any) {
        setError(e?.message ?? "Fetch failed");
      } finally {
        setLoading(false);
      }
    },
    [fixtureBaseUrl, runNonce, addLog]
  );

  useEffect(() => {
    try {
      const t = window.localStorage.getItem("pocketlaunch-theme");
      const d = window.localStorage.getItem("pocketlaunch-region");
      const c = window.localStorage.getItem("pocketlaunch-density");
      if (t === "dark" || t === "light") setTheme(t);
      if (d && (REGIONS.includes(d) || d === "All")) setRegion(d);
      if (c === "compact" || c === "comfortable") setDensity(c);
    } catch {}
  }, []);

  useEffect(() => {
    fetchStatus(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixtureBaseUrl, runNonce]);

  const switchTab = (t: typeof tab) => {
    setTab(t);
    addLog(`Switched to ${t} tab`);
  };
  const pickRegion = (r: string) => {
    setRegion(r);
    addLog(`Filter changed to ${r}`);
  };
  const toggleTheme = () => {
    setTheme((p) => {
      const n = p === "light" ? "dark" : "light";
      try { window.localStorage.setItem("pocketlaunch-theme", n); } catch {}
      return n;
    });
    addLog(`Theme toggled to ${theme === "light" ? "dark" : "light"}`);
  };
  const toggleDensity = () => {
    setDensity((p) => {
      const n = p === "comfortable" ? "compact" : "comfortable";
      try { window.localStorage.setItem("pocketlaunch-density", n); } catch {}
      return n;
    });
    addLog(`Density toggled to ${density === "comfortable" ? "compact" : "comfortable"}`);
  };
  const pickDefaultRegion = (r: string) => {
    try { window.localStorage.setItem("pocketlaunch-region", r); } catch {}
    setRegion(r);
    addLog(`Default region set to ${r}`);
  };
  const doPing = () => {
    setPingCount((c) => c + 1);
    addLog(`Ping check #${pingCount + 1}`);
  };

  const dark = theme === "dark";
  const bg = dark ? "#0f172a" : "#f1f5f9";
  const card = dark ? "#1e293b" : "#ffffff";
  const text = dark ? "#f1f5f9" : "#0f172a";
  const sub = dark ? "#cbd5e1" : "#475569";
  const border = dark ? "#334155" : "#e2e8f0";
  const accent = "#2563eb";
  const rowPad = density === "compact" ? "8px 12px" : "18px 14px";

  const items = (data?.items ?? []).filter((i) => region === "All" || i.region === region);

  const tabBtn = (active: boolean): React.CSSProperties => ({
    flex: 1, minHeight: 48, border: "none", cursor: "pointer", fontSize: 15, fontWeight: 700,
    background: active ? accent : "transparent", color: active ? "#fff" : sub,
    borderRadius: 10, padding: "12px 8px",
  });

  return (
    <main data-testid="app-root" style={{ minHeight: "100vh", background: bg, color: text, fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif", margin: 0 }}>
      <header style={{ background: card, borderBottom: `1px solid ${border}`, padding: "14px 16px", position: "sticky", top: 0, zIndex: 5 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>PocketLaunch</h1>
        {stamp ? <p style={{ margin: "4px 0 0", fontSize: 12, color: sub }}>Updated: {stamp}</p> : null}
        <nav aria-label="Primary" style={{ display: "flex", gap: 8, marginTop: 12, background: dark ? "#0f172a" : "#e2e8f0", padding: 4, borderRadius: 12 }}>
          <button data-testid="tab-overview" onClick={() => switchTab("overview")} style={tabBtn(tab === "overview")}>Overview</button>
          <button data-testid="tab-activity" onClick={() => switchTab("activity")} style={tabBtn(tab === "activity")}>Activity</button>
          <button data-testid="tab-settings" onClick={() => switchTab("settings")} style={tabBtn(tab === "settings")}>Settings</button>
        </nav>
      </header>

      <section style={{ maxWidth: 720, margin: "0 auto", padding: "16px 16px 40px" }}>
        {tab === "overview" && (
          <div>
            <div style={{ display: "flex", gap: 10 }}>
              {[
                { id: "kpi-operational", label: "Operational", v: data?.summary.operational ?? 0, c: "#16a34a" },
                { id: "kpi-degraded", label: "Degraded", v: data?.summary.degraded ?? 0, c: "#d97706" },
                { id: "kpi-maintenance", label: "Maintenance", v: data?.summary.maintenance ?? 0, c: "#dc2626" },
              ].map((k) => (
                <div key={k.id} style={{ flex: 1, background: card, border: `1px solid ${border}`, borderRadius: 12, padding: "12px 8px", textAlign: "center" }}>
                  <div style={{ fontSize: 12, color: sub, fontWeight: 600 }}>{k.label}</div>
                  <div data-testid={k.id} style={{ fontSize: 28, fontWeight: 800, color: k.c }}>{String(k.v)}</div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "14px 0" }} role="group" aria-label="Region filter">
              {REGIONS.map((r) => {
                const active = region === r;
                return (
                  <button key={r} data-testid={regionTestId(r)} onClick={() => pickRegion(r)}
                    style={{ minHeight: 44, minWidth: 44, padding: "10px 14px", borderRadius: 20, cursor: "pointer", fontWeight: 700, fontSize: 13,
                      border: active ? `2px solid ${accent}` : `1px solid ${border}`,
                      background: active ? (dark ? "#1e3a8a" : "#dbeafe") : card, color: active ? (dark ? "#fff" : "#1e40af") : text }}>
                    {r}
                  </button>
                );
              })}
            </div>

            <button data-testid="btn-refresh" onClick={() => fetchStatus(true)}
              style={{ minHeight: 44, width: "100%", borderRadius: 10, border: "none", background: accent, color: "#fff", fontWeight: 700, fontSize: 15, cursor: "pointer", padding: "12px" }}>
              {loading ? "Refreshing…" : "Refresh Status"}
            </button>
            {loading && <p role="status" style={{ color: sub }}>Loading latest status…</p>}
            {error && <p role="alert" style={{ color: dark ? "#fca5a5" : "#b91c1c" }}>Error: {error}</p>}

            <div data-testid="service-list" style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14, maxHeight: 560, overflowY: "auto" }}>
              {items.map((s) => {
                const pc = pillColors(s.state, theme);
                return (
                  <article key={s.id} data-testid={`service-row-${s.id}`}
                    style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: rowPad }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 15 }}>{s.service}</strong>
                      <span style={{ fontSize: 12, background: dark ? "#334155" : "#e2e8f0", color: text, borderRadius: 6, padding: "3px 8px", fontWeight: 700 }}>{s.region}</span>
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
                      <span style={{ fontSize: 12, fontWeight: 800, borderRadius: 20, padding: "4px 12px", background: pc.bg, color: pc.fg }}>{s.state}</span>
                      <span style={{ fontSize: 13, color: sub }}>{s.latencyMs} ms</span>
                      <span style={{ fontSize: 13, color: sub }}>{s.uptimePct}%</span>
                    </div>
                    <div style={{ fontSize: 11, color: sub, marginTop: 6 }}>{s.updatedAt}</div>
                  </article>
                );
              })}
              {!loading && items.length === 0 && <p style={{ color: sub }}>No services in this region.</p>}
            </div>
          </div>
        )}

        {tab === "activity" && (
          <div>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div>
                <div style={{ fontWeight: 800 }}>Ping Checks</div>
                <div data-testid="ping-count" style={{ fontSize: 32, fontWeight: 800 }}>{String(pingCount)}</div>
              </div>
              <button data-testid="btn-ping-check" onClick={doPing}
                style={{ minHeight: 48, minWidth: 140, borderRadius: 10, border: "none", background: accent, color: "#fff", fontWeight: 800, fontSize: 15, cursor: "pointer", padding: "12px 18px" }}>
                Ping Check
              </button>
            </div>
            <h2 style={{ fontSize: 16, margin: "16px 0 8px" }}>Interaction Log</h2>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {log.length === 0 && <li style={{ color: sub, background: card, border: `1px solid ${border}`, borderRadius: 10, padding: 12 }}>No activity yet — switch tabs, filter, or run a ping check.</li>}
              {log.map((e, i) => (
                <li key={i} style={{ background: card, border: `1px solid ${border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        {tab === "settings" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16 }}>
              <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Appearance</h2>
              <button data-testid="toggle-theme" onClick={toggleTheme} role="switch" aria-checked={dark}
                style={{ minHeight: 48, padding: "12px 16px", borderRadius: 10, border: `1px solid ${border}`, background: dark ? "#0f172a" : "#f8fafc", color: text, fontWeight: 700, cursor: "pointer", width: "100%" }}>
                Theme: {dark ? "Dark" : "Light"} — Tap to switch
              </button>
            </div>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16 }}>
              <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Default Region</h2>
              <select data-testid="select-default-region" value={region} onChange={(e) => pickDefaultRegion(e.target.value)}
                style={{ minHeight: 48, width: "100%", borderRadius: 10, padding: "0 12px", fontSize: 15, background: dark ? "#0f172a" : "#fff", color: text, border: `1px solid ${border}` }}>
                {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16 }}>
              <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>Density</h2>
              <button data-testid="toggle-density" onClick={toggleDensity} role="switch" aria-checked={density === "compact"}
                style={{ minHeight: 48, padding: "12px 16px", borderRadius: 10, border: `1px solid ${border}`, background: dark ? "#0f172a" : "#f8fafc", color: text, fontWeight: 700, cursor: "pointer", width: "100%" }}>
                Density: {density === "compact" ? "Compact" : "Comfortable"} — Tap to toggle
              </button>
            </div>
            <div style={{ background: card, border: `1px solid ${border}`, borderRadius: 12, padding: 16 }}>
              <h2 style={{ margin: "0 0 8px", fontSize: 16 }}>About / Build Info</h2>
              <p style={{ margin: "4px 0", fontSize: 14 }}>AppBench Season: <span data-testid="about-season">{data?.seasonId ?? "…"}</span></p>
              <p style={{ margin: "4px 0", fontSize: 12, color: sub, wordBreak: "break-all" }}>Fixture: {fixtureBaseUrl}</p>
              {data?.generatedAt && <p style={{ margin: "4px 0", fontSize: 12, color: sub }}>Generated: {data.generatedAt}</p>}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
