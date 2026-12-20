import { root, useState, useEffect } from "@lynx-js/react";

type Svc = {
  id: string;
  service: string;
  region: string;
  state: string;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};

type StatusPayload = {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: Svc[];
};

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

function loadLS(key: string): string | null {
  try {
    const g = globalThis as any;
    if (g.localStorage) return g.localStorage.getItem(key);
    if (typeof localStorage !== "undefined") return localStorage.getItem(key);
  } catch {}
  return null;
}
function saveLS(key: string, val: string) {
  try {
    const g = globalThis as any;
    if (g.localStorage) { g.localStorage.setItem(key, val); return; }
    if (typeof localStorage !== "undefined") localStorage.setItem(key, val);
  } catch {}
}

function App() {
  const gp = (globalThis as any).lynx?.__globalProps ?? {};
  const fixtureBaseUrl: string = gp.fixtureBaseUrl || "http://127.0.0.1:4747";
  const runNonce: string = gp.runNonce || "dev-local";

  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [region, setRegion] = useState("All");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [density, setDensity] = useState<"compact" | "comfortable">("comfortable");
  const [defaultRegion, setDefaultRegion] = useState("All");
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<string[]>([]);

  const dark = theme === "dark";
  const bg = dark ? "#0f172a" : "#f1f5f9";
  const card = dark ? "#1e293b" : "#ffffff";
  const txt = dark ? "#f8fafc" : "#0f172a";
  const sub = dark ? "#cbd5e1" : "#475569";
  const border = dark ? "#334155" : "#e2e8f0";
  const accent = "#2563eb";

  const pushLog = (m: string) => setLog((p) => [`${m}`, ...p].slice(0, 60));

  const fetchStatus = async (isManual: boolean) => {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, {
        headers: { "X-AppBench-Run-Nonce": runNonce },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as StatusPayload;
      setData(j);
      if (isManual) pushLog(`Manual refresh — ${j.items.length} services @ ${j.generatedAt}`);
    } catch (e: any) {
      setError(e?.message || "Fetch failed");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = loadLS("pocketlaunch-theme");
    const d = loadLS("pocketlaunch-density");
    const dr = loadLS("pocketlaunch-default-region");
    if (t === "light" || t === "dark") setTheme(t);
    if (d === "compact" || d === "comfortable") setDensity(d);
    if (dr && REGIONS.includes(dr)) { setDefaultRegion(dr); setRegion(dr); }
    pushLog("App launched");
    fetchStatus(false);
  }, []);

  useEffect(() => { saveLS("pocketlaunch-theme", theme); }, [theme]);
  useEffect(() => { saveLS("pocketlaunch-density", density); }, [density]);
  useEffect(() => { saveLS("pocketlaunch-default-region", defaultRegion); }, [defaultRegion]);

  const switchTab = (t: "overview" | "activity" | "settings") => {
    setTab(t);
    pushLog(`Tab switch → ${t}`);
  };
  const pickRegion = (r: string) => {
    setRegion(r);
    pushLog(`Filter change → ${r}`);
  };
  const toggleTheme = () => {
    setTheme((p) => (p === "light" ? "dark" : "light"));
    pushLog(`Theme toggle → ${theme === "light" ? "dark" : "light"}`);
  };
  const toggleDensity = () => {
    setDensity((p) => (p === "compact" ? "comfortable" : "compact"));
    pushLog(`Density toggle → ${density === "compact" ? "comfortable" : "compact"}`);
  };
  const doPing = () => {
    setPingCount((c) => c + 1);
    pushLog(`Ping check #${pingCount + 1}`);
  };

  const items = (data?.items ?? []).filter((s) => region === "All" || s.region === region);
  const rowPad = density === "compact" ? "8px" : "16px";

  const pillBg = (s: string) =>
    s === "operational" ? (dark ? "#14532d" : "#dcfce7")
    : s === "degraded" ? (dark ? "#713f12" : "#fef9c3")
    : (dark ? "#7f1d1d" : "#fee2e2");
  const pillTx = (s: string) =>
    s === "operational" ? (dark ? "#bbf7d0" : "#166534")
    : s === "degraded" ? (dark ? "#fde68a" : "#854d0e")
    : (dark ? "#fecaca" : "#991b1b");

  const chipId = (r: string) =>
    r === "All" ? "filter-region-all" : `filter-region-${r}`;

  return (
    <view data-testid="app-root" style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", backgroundColor: bg, padding: "0px" }}>
      {/* Header */}
      <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "16px", backgroundColor: card, borderBottomWidth: "1px", borderBottomColor: border }}>
        <text style={{ fontSize: "22px", fontWeight: "700", color: txt }}>PocketLaunch</text>
        <text style={{ fontSize: "12px", color: sub }}>{data ? `Updated: ${data.generatedAt}` : "Loading…"}</text>
      </view>

      {/* Tabs */}
      <view style={{ display: "flex", flexDirection: "row", backgroundColor: card, borderBottomWidth: "1px", borderBottomColor: border }}>
        {(["overview", "activity", "settings"] as const).map((t) => (
          <view
            key={t}
            data-testid={`tab-${t}`}
            bindtap={() => switchTab(t)}
            style={{ display: "flex", flex: "1", alignItems: "center", justifyContent: "center", padding: "14px", minHeight: "44px", borderBottomWidth: tab === t ? "3px" : "0px", borderBottomColor: accent }}
          >
            <text style={{ fontSize: "15px", fontWeight: tab === t ? "700" : "400", color: tab === t ? accent : sub }}>
              {t === "overview" ? "Overview" : t === "activity" ? "Activity" : "Settings"}
            </text>
          </view>
        ))}
      </view>

      {tab === "overview" && (
        <scroll-view scroll-y data-testid="service-list" style={{ display: "flex", flexDirection: "column", flex: "1", padding: "16px" }}>
          {/* KPIs */}
          <view style={{ display: "flex", flexDirection: "row", gap: "12px", marginBottom: "12px" }}>
            <view style={{ display: "flex", flexDirection: "column", flex: "1", backgroundColor: card, borderRadius: "12px", padding: "14px", borderWidth: "1px", borderColor: border }}>
              <text style={{ fontSize: "12px", color: sub }}>Operational</text>
              <text data-testid="kpi-operational" style={{ fontSize: "26px", fontWeight: "800", color: txt }}>{String(data?.summary.operational ?? 0)}</text>
            </view>
            <view style={{ display: "flex", flexDirection: "column", flex: "1", backgroundColor: card, borderRadius: "12px", padding: "14px", borderWidth: "1px", borderColor: border }}>
              <text style={{ fontSize: "12px", color: sub }}>Degraded</text>
              <text data-testid="kpi-degraded" style={{ fontSize: "26px", fontWeight: "800", color: txt }}>{String(data?.summary.degraded ?? 0)}</text>
            </view>
            <view style={{ display: "flex", flexDirection: "column", flex: "1", backgroundColor: card, borderRadius: "12px", padding: "14px", borderWidth: "1px", borderColor: border }}>
              <text style={{ fontSize: "12px", color: sub }}>Maintenance</text>
              <text data-testid="kpi-maintenance" style={{ fontSize: "26px", fontWeight: "800", color: txt }}>{String(data?.summary.maintenance ?? 0)}</text>
            </view>
          </view>

          {/* Filter chips */}
          <view style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
            {REGIONS.map((r) => {
              const active = region === r;
              return (
                <view
                  key={r}
                  data-testid={chipId(r)}
                  bindtap={() => pickRegion(r)}
                  style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "10px 14px", minHeight: "44px", minWidth: "44px", borderRadius: "20px", backgroundColor: active ? accent : card, borderWidth: "1px", borderColor: active ? accent : border }}
                >
                  <text style={{ fontSize: "13px", fontWeight: "600", color: active ? "#ffffff" : txt }}>{r}</text>
                </view>
              );
            })}
          </view>

          {/* Refresh */}
          <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", marginBottom: "12px" }}>
            <view data-testid="btn-refresh" bindtap={() => fetchStatus(true)} style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "12px 20px", minHeight: "44px", borderRadius: "10px", backgroundColor: accent }}>
              <text style={{ fontSize: "15px", fontWeight: "700", color: "#ffffff" }}>Refresh</text>
            </view>
            {loading && <text style={{ fontSize: "14px", color: sub }}>Loading…</text>}
            {error !== "" && <text style={{ fontSize: "14px", color: "#dc2626" }}>Error: {error}</text>}
          </view>

          {/* Rows */}
          {items.map((s) => (
            <view key={s.id} data-testid={`service-row-${s.id}`} style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: rowPad, marginBottom: "10px", borderWidth: "1px", borderColor: border }}>
              <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <text style={{ fontSize: "16px", fontWeight: "700", color: txt }}>{s.service}</text>
                <view style={{ display: "flex", padding: "4px 10px", borderRadius: "12px", backgroundColor: pillBg(s.state) }}>
                  <text style={{ fontSize: "12px", fontWeight: "700", color: pillTx(s.state) }}>{s.state}</text>
                </view>
              </view>
              <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "8px", marginTop: "6px" }}>
                <view style={{ display: "flex", padding: "3px 8px", borderRadius: "6px", backgroundColor: dark ? "#334155" : "#eef2ff" }}>
                  <text style={{ fontSize: "12px", color: dark ? "#e2e8f0" : "#3730a3" }}>{s.region}</text>
                </view>
                <text style={{ fontSize: "13px", color: sub }}>{s.latencyMs} ms</text>
                <text style={{ fontSize: "13px", color: sub }}>{s.uptimePct}%</text>
              </view>
              <text style={{ fontSize: "11px", color: sub, marginTop: "4px" }}>Updated: {s.updatedAt}</text>
            </view>
          ))}
          {items.length === 0 && !loading && (
            <text style={{ fontSize: "14px", color: sub, marginTop: "12px" }}>No services in this region.</text>
          )}
        </scroll-view>
      )}

      {tab === "activity" && (
        <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", flex: "1", padding: "16px" }}>
          <view style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: "16px", borderWidth: "1px", borderColor: border, marginBottom: "12px" }}>
            <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>Ping Check</text>
            <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px" }}>
              <view data-testid="btn-ping-check" bindtap={doPing} style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "12px 20px", minHeight: "44px", borderRadius: "10px", backgroundColor: accent }}>
                <text style={{ fontSize: "15px", fontWeight: "700", color: "#ffffff" }}>Ping Check</text>
              </view>
              <text style={{ fontSize: "14px", color: sub }}>Count:</text>
              <text data-testid="ping-count" style={{ fontSize: "22px", fontWeight: "800", color: txt }}>{String(pingCount)}</text>
            </view>
          </view>
          <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>Interaction Log</text>
          {log.map((e, i) => (
            <view key={String(i)} style={{ display: "flex", backgroundColor: card, borderRadius: "8px", padding: "10px 12px", marginBottom: "6px", borderWidth: "1px", borderColor: border }}>
              <text style={{ fontSize: "13px", color: txt }}>{e}</text>
            </view>
          ))}
          {log.length === 0 && <text style={{ fontSize: "13px", color: sub }}>No activity yet.</text>}
        </scroll-view>
      )}

      {tab === "settings" && (
        <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", flex: "1", padding: "16px" }}>
          <view style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: "16px", borderWidth: "1px", borderColor: border, marginBottom: "12px" }}>
            <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>Appearance</text>
            <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <text style={{ fontSize: "14px", color: txt }}>Theme: {theme === "light" ? "Light" : "Dark"}</text>
              <view data-testid="toggle-theme" bindtap={toggleTheme} style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "12px 18px", minHeight: "44px", minWidth: "44px", borderRadius: "10px", backgroundColor: accent }}>
                <text style={{ fontSize: "14px", fontWeight: "700", color: "#ffffff" }}>{dark ? "Light" : "Dark"}</text>
              </view>
            </view>
          </view>

          <view style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: "16px", borderWidth: "1px", borderColor: border, marginBottom: "12px" }}>
            <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>Density</text>
            <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <text style={{ fontSize: "14px", color: txt }}>Mode: {density}</text>
              <view data-testid="toggle-density" bindtap={toggleDensity} style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "12px 18px", minHeight: "44px", minWidth: "44px", borderRadius: "10px", backgroundColor: accent }}>
                <text style={{ fontSize: "14px", fontWeight: "700", color: "#ffffff" }}>Toggle</text>
              </view>
            </view>
          </view>

          <view data-testid="select-default-region" style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: "16px", borderWidth: "1px", borderColor: border, marginBottom: "12px" }}>
            <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>Default Region</text>
            <view style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "8px" }}>
              {REGIONS.map((r) => (
                <view key={r} bindtap={() => { setDefaultRegion(r); setRegion(r); pushLog(`Default region → ${r}`); }} style={{ display: "flex", padding: "10px 14px", minHeight: "44px", borderRadius: "18px", backgroundColor: defaultRegion === r ? accent : "transparent", borderWidth: "1px", borderColor: defaultRegion === r ? accent : border }}>
                  <text style={{ fontSize: "13px", fontWeight: "600", color: defaultRegion === r ? "#ffffff" : txt }}>{r}</text>
                </view>
              ))}
            </view>
            <text style={{ fontSize: "13px", color: sub, marginTop: "8px" }}>Selected: {defaultRegion}</text>
          </view>

          <view style={{ display: "flex", flexDirection: "column", backgroundColor: card, borderRadius: "12px", padding: "16px", borderWidth: "1px", borderColor: border }}>
            <text style={{ fontSize: "16px", fontWeight: "700", color: txt, marginBottom: "8px" }}>About / Build Info</text>
            <text style={{ fontSize: "14px", color: txt }}>AppBench Season:</text>
            <text data-testid="about-season" style={{ fontSize: "14px", fontWeight: "700", color: txt }}>{data?.seasonId ?? "—"}</text>
            <text style={{ fontSize: "13px", color: sub, marginTop: "8px" }}>Fixture: {fixtureBaseUrl}</text>
            <text style={{ fontSize: "13px", color: sub }}>Generated: {data?.generatedAt ?? "—"}</text>
          </view>
        </scroll-view>
      )}
    </view>
  );
}

root.render(<App />);
