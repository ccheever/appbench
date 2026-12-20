import { root, useState, useEffect, useMemo } from "@lynx-js/react";

const gp = (globalThis as any).lynx?.__globalProps ?? {};
const fixtureBaseUrl: string = gp.fixtureBaseUrl || "http://127.0.0.1:4747";
const runNonce: string = gp.runNonce || "dev-local";

type Svc = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type StatusResp = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Svc[] };

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

function storeGet(k: string): string | null {
  try { if (typeof localStorage !== "undefined") return localStorage.getItem(k); } catch {}
  try { return (globalThis as any).__mem?.[k] ?? null; } catch {}
  return null;
}
function storeSet(k: string, v: string) {
  try { if (typeof localStorage !== "undefined") { localStorage.setItem(k, v); return; } } catch {}
  try { (globalThis as any).__mem = { ...((globalThis as any).__mem || {}), [k]: v }; } catch {}
}

function App() {
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [defaultRegion, setDefaultRegion] = useState("all");
  const [filter, setFilter] = useState("all");
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [ping, setPing] = useState(0);
  const [log, setLog] = useState<string[]>([]);

  const dark = theme === "dark";
  const bg = dark ? "#0f141b" : "#f4f6f9";
  const card = dark ? "#1b2430" : "#ffffff";
  const txt = dark ? "#f2f5f9" : "#111827";
  const sub = dark ? "#aeb9c7" : "#5b6472";
  const accent = "#2563eb";
  const rowPad = density === "compact" ? "6px" : "14px";

  const pushLog = (m: string) => setLog((p) => [`${data?.generatedAt ?? "—"} · ${m}`, ...p].slice(0, 50));

  const fetchStatus = async (why: string) => {
    setLoading(true); setError("");
    try {
      const r = await fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": runNonce } });
      if (!r.ok) throw new Error("http " + r.status);
      const j = (await r.json()) as StatusResp;
      setData(j);
      if (why !== "init") pushLog(`Manual refresh — ${j.items.length} services`);
    } catch (e: any) { setError(String(e?.message || e)); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    const t = storeGet("pl-theme"); if (t === "dark" || t === "light") setTheme(t);
    const d = storeGet("pl-density"); if (d === "compact" || d === "comfortable") setDensity(d);
    const r = storeGet("pl-region"); if (r) { setDefaultRegion(r); setFilter(r); }
    fetchStatus("init");
    // eslint-disable-next-line
  }, []);

  const switchTab = (t: typeof tab) => { setTab(t); pushLog(`Tab → ${t}`); };
  const toggleTheme = () => { const n = dark ? "light" : "dark"; setTheme(n); storeSet("pl-theme", n); pushLog(`Theme → ${n}`); };
  const toggleDensity = () => { const n = density === "compact" ? "comfortable" : "compact"; setDensity(n); storeSet("pl-density", n); pushLog(`Density → ${n}`); };
  const pickFilter = (r: string) => { setFilter(r); pushLog(`Filter → ${r}`); };
  const pickDefault = (r: string) => { setDefaultRegion(r); storeSet("pl-region", r); pushLog(`Default region → ${r}`); };
  const doPing = () => { setPing((p) => p + 1); pushLog(`Ping check #${ping + 1}`); };

  const rows = useMemo(() => {
    if (!data) return [];
    return filter === "all" ? data.items : data.items.filter((i) => i.region === filter);
  }, [data, filter]);

  const pillBg = (s: string) => s === "operational" ? (dark ? "#14532d" : "#dcfce7") : s === "degraded" ? (dark ? "#713f12" : "#fef3c7") : (dark ? "#7c2d12" : "#ffedd5");
  const pillTx = (s: string) => s === "operational" ? (dark ? "#bbf7d0" : "#166534") : s === "degraded" ? (dark ? "#fde68a" : "#92400e") : (dark ? "#fed7aa" : "#9a3412");

  const chip = (id: string, label: string, active: boolean, on: () => void) => (
    <view key={id} data-testid={id} bindtap={on} style={{ padding: "10px 14px", borderRadius: "20px", background: active ? accent : card, border: active ? "1px solid #2563eb" : "1px solid #cbd5e1", minHeight: "44px", display: "flex", alignItems: "center" }}>
      <text style={{ fontSize: "13px", fontWeight: "600", color: active ? "#ffffff" : txt }}>{label}</text>
    </view>
  );

  return (
    <view data-testid="app-root" style={{ display: "flex", flexDirection: "column", minHeight: "100vh", background: bg }}>
      <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", background: card, borderBottom: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
        <text style={{ fontSize: "22px", fontWeight: "800", color: txt }}>PocketLaunch</text>
        <text style={{ fontSize: "12px", color: sub }}>{loading ? "Loading…" : `Updated ${data?.generatedAt ?? ""}`}</text>
      </view>

      <view style={{ display: "flex", flexDirection: "row", gap: "8px", padding: "12px 16px" }}>
        {(["overview", "activity", "settings"] as const).map((t) => (
          <view key={t} data-testid={`tab-${t}`} bindtap={() => switchTab(t)} style={{ flex: "1", padding: "12px", borderRadius: "10px", background: tab === t ? accent : card, border: "1px solid #cbd5e1", minHeight: "44px", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <text style={{ fontSize: "15px", fontWeight: "700", color: tab === t ? "#ffffff" : txt }}>{t[0].toUpperCase() + t.slice(1)}</text>
          </view>
        ))}
      </view>

      {tab === "overview" && (
        <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", padding: "0px 16px 24px 16px" }}>
          <view style={{ display: "flex", flexDirection: "row", gap: "10px" }}>
            {([["kpi-operational", "Operational", data?.summary.operational ?? 0, "#16a34a"], ["kpi-degraded", "Degraded", data?.summary.degraded ?? 0, "#d97706"], ["kpi-maintenance", "Maintenance", data?.summary.maintenance ?? 0, "#ea580c"]] as const).map(([id, label, v, c]) => (
              <view key={id} style={{ flex: "1", background: card, borderRadius: "12px", padding: "14px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
                <text style={{ fontSize: "26px", fontWeight: "800", color: c }} data-testid={id}>{String(v)}</text>
                <text style={{ fontSize: "13px", color: sub }}>{label}</text>
              </view>
            ))}
          </view>

          <view style={{ display: "flex", flexDirection: "row", gap: "8px", flexWrap: "wrap", marginTop: "14px" }}>
            {chip("filter-region-all", "All", filter === "all", () => pickFilter("all"))}
            {REGIONS.map((r) => chip(`filter-region-${r}`, r, filter === r, () => pickFilter(r)))}
          </view>

          <view data-testid="btn-refresh" bindtap={() => fetchStatus("manual")} style={{ marginTop: "14px", background: accent, borderRadius: "10px", padding: "12px", minHeight: "44px", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <text style={{ color: "#ffffff", fontSize: "15px", fontWeight: "700" }}>{loading ? "Refreshing…" : "Refresh Status"}</text>
          </view>
          {error ? <text style={{ color: "#dc2626", fontSize: "13px", marginTop: "8px" }}>{error}</text> : null}

          <view data-testid="service-list" style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "14px" }}>
            {rows.map((s) => (
              <view key={s.id} data-testid={`service-row-${s.id}`} style={{ background: card, borderRadius: "12px", padding: rowPad, border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb", display: "flex", flexDirection: "column", gap: "6px" }}>
                <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <text style={{ fontSize: "16px", fontWeight: "700", color: txt }}>{s.service}</text>
                  <view style={{ background: pillBg(s.state), borderRadius: "12px", padding: "4px 10px" }}>
                    <text style={{ fontSize: "12px", fontWeight: "700", color: pillTx(s.state) }}>{s.state}</text>
                  </view>
                </view>
                <view style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}>
                  <view style={{ background: dark ? "#2a3646" : "#eef2ff", borderRadius: "8px", padding: "3px 8px" }}>
                    <text style={{ fontSize: "12px", color: dark ? "#dbeafe" : "#3730a3" }}>{s.region}</text>
                  </view>
                  <text style={{ fontSize: "13px", color: sub }}>{s.latencyMs} ms · {s.uptimePct}%</text>
                </view>
                <text style={{ fontSize: "11px", color: sub }}>Updated {s.updatedAt}</text>
              </view>
            ))}
            {rows.length === 0 && !loading ? <text style={{ color: sub, fontSize: "14px" }}>No services in this region.</text> : null}
          </view>
        </scroll-view>
      )}

      {tab === "activity" && (
        <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "0px 16px 24px 16px" }}>
          <view style={{ background: card, borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
            <view style={{ display: "flex", flexDirection: "column" }}>
              <text style={{ fontSize: "16px", fontWeight: "700", color: txt }}>Ping Checks</text>
              <text data-testid="ping-count" style={{ fontSize: "28px", fontWeight: "800", color: txt }}>{String(ping)}</text>
            </view>
            <view data-testid="btn-ping-check" bindtap={doPing} style={{ background: accent, borderRadius: "10px", padding: "12px 20px", minHeight: "44px", minWidth: "44px", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <text style={{ color: "#fff", fontWeight: "700", fontSize: "15px" }}>Ping Check</text>
            </view>
          </view>
          <view style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {log.length === 0 ? <text style={{ color: sub, fontSize: "14px" }}>No activity yet. Switch tabs, filter, or ping.</text> : null}
            {log.map((l, i) => (
              <view key={i} style={{ background: card, borderRadius: "8px", padding: "10px 12px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
                <text style={{ fontSize: "13px", color: txt }}>{l}</text>
              </view>
            ))}
          </view>
        </scroll-view>
      )}

      {tab === "settings" && (
        <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "0px 16px 24px 16px" }}>
          <view data-testid="toggle-theme" bindtap={toggleTheme} style={{ background: card, borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: "44px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
            <text style={{ fontSize: "15px", fontWeight: "600", color: txt }}>Theme: {dark ? "Dark" : "Light"}</text>
            <text style={{ fontSize: "14px", color: sub }}>{dark ? "● Dark" : "○ Light"}</text>
          </view>
          <view data-testid="toggle-density" bindtap={toggleDensity} style={{ background: card, borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: "44px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
            <text style={{ fontSize: "15px", fontWeight: "600", color: txt }}>Density: {density}</text>
            <text style={{ fontSize: "14px", color: sub }}>{density === "compact" ? "Compact" : "Comfortable"}</text>
          </view>
          <view data-testid="select-default-region" style={{ background: card, borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "column", gap: "10px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
            <text style={{ fontSize: "15px", fontWeight: "600", color: txt }}>Default region: {defaultRegion}</text>
            <view style={{ display: "flex", flexDirection: "row", gap: "8px", flexWrap: "wrap" }}>
              {["all", ...REGIONS].map((r) => (
                <view key={r} bindtap={() => pickDefault(r)} style={{ padding: "10px 12px", borderRadius: "8px", background: defaultRegion === r ? accent : (dark ? "#2a3646" : "#f1f5f9"), minHeight: "44px", minWidth: "44px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <text style={{ fontSize: "13px", color: defaultRegion === r ? "#fff" : txt }}>{r}</text>
                </view>
              ))}
            </view>
          </view>
          <view style={{ background: card, borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "column", gap: "6px", border: dark ? "1px solid #2a3646" : "1px solid #e5e7eb" }}>
            <text style={{ fontSize: "15px", fontWeight: "700", color: txt }}>About / Build Info</text>
            <text style={{ fontSize: "13px", color: sub }}>AppBench Season</text>
            <text data-testid="about-season" style={{ fontSize: "15px", color: txt }}>{data?.seasonId ?? "…"}</text>
            <text style={{ fontSize: "13px", color: sub }}>{fixtureBaseUrl}</text>
          </view>
        </scroll-view>
      )}
    </view>
  );
}

root.render(<App />);
