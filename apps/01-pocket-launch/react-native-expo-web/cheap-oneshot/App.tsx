import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

type State = "operational" | "degraded" | "maintenance";
type Item = { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const LS_THEME = "pocketlaunch-theme";
const LS_REGION = "pocketlaunch-default-region";
const LS_DENSITY = "pocketlaunch-density";

function getParams() {
  let base = "http://127.0.0.1:4747";
  let nonce = "dev-local";
  try {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search);
      base = q.get("fixtureBaseUrl") || q.get("fixture_base_url") || q.get("APPBENCH_FIXTURE_BASE_URL") || q.get("baseUrl") || base;
      nonce = q.get("runNonce") || q.get("nonce") || q.get("APPBENCH_RUN_NONCE") || nonce;
      try {
        if (window.localStorage) {
          const sb = window.localStorage.getItem("APPBENCH_FIXTURE_BASE_URL");
          const sn = window.localStorage.getItem("APPBENCH_RUN_NONCE");
          if (!q.get("fixtureBaseUrl") && sb) base = sb;
          if (!q.get("runNonce") && sn) nonce = sn;
        }
      } catch {}
    }
  } catch {}
  return { base: base.replace(/\/$/, ""), nonce };
}
function lsGet(k: string): string | null {
  try { if (typeof window !== "undefined" && window.localStorage) return window.localStorage.getItem(k); } catch {}
  return null;
}
function lsSet(k: string, v: string) {
  try { if (typeof window !== "undefined" && window.localStorage) window.localStorage.setItem(k, v); } catch {}
}

export default function App() {
  const [{ base, nonce }] = useState(getParams);
  const baseRef = useRef(base); const nonceRef = useRef(nonce);
  baseRef.current = base; nonceRef.current = nonce;

  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [density, setDensity] = useState<"compact" | "comfortable">("comfortable");
  const [region, setRegion] = useState<string>("all");
  const [defaultRegion, setDefaultRegion] = useState<string>("all");
  const [ping, setPing] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const dark = theme === "dark";
  const compact = density === "compact";

  const stamp = data?.generatedAt ?? "—";
  const addLog = useCallback((msg: string) => {
    setLog((p) => [`${stamp} · ${msg}`, ...p].slice(0, 100));
  }, [stamp]);

  const fetchStatus = useCallback(async (reason: string) => {
    setLoading(true); setError(null);
    try {
      const r = await fetch(`${baseRef.current}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": nonceRef.current } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = (await r.json()) as Payload;
      setData(j);
    } catch (e: any) { setError(e?.message ?? "fetch failed"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const t = lsGet(LS_THEME); if (t === "dark" || t === "light") setTheme(t);
    const d = lsGet(LS_DENSITY); if (d === "compact" || d === "comfortable") setDensity(d);
    const rg = lsGet(LS_REGION); if (rg) { setDefaultRegion(rg); setRegion(rg); }
    fetchStatus("launch");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchTab = (t: typeof tab) => { setTab(t); setLog((p) => [`${stamp} · Tab → ${t}`, ...p].slice(0, 100)); };
  const pickRegion = (r: string) => { setRegion(r); setLog((p) => [`${stamp} · Filter → ${r}`, ...p].slice(0, 100)); };
  const toggleTheme = (v: boolean) => {
    const nt = v ? "dark" : "light"; setTheme(nt); lsSet(LS_THEME, nt);
    setLog((p) => [`${stamp} · Theme → ${nt}`, ...p].slice(0, 100));
  };
  const toggleDensity = (v: boolean) => {
    const nd = v ? "compact" : "comfortable"; setDensity(nd); lsSet(LS_DENSITY, nd);
    setLog((p) => [`${stamp} · Density → ${nd}`, ...p].slice(0, 100));
  };
  const pickDefault = (r: string) => { setDefaultRegion(r); setRegion(r); lsSet(LS_REGION, r); setLog((p) => [`${stamp} · Default region → ${r}`, ...p].slice(0, 100)); };
  const doRefresh = async () => { await fetchStatus("manual"); setLog((p) => [`${stamp} · Manual refresh`, ...p].slice(0, 100)); };
  const doPing = () => { setPing((c) => c + 1); setLog((p) => [`${stamp} · Ping check #${ping + 1}`, ...p].slice(0, 100)); };

  const c = dark
    ? { bg: "#0B1220", card: "#16203A", card2: "#1E2A4A", text: "#F8FAFC", sub: "#B9C4D8", border: "#2C3A5E", chip: "#1E2A4A", accent: "#5EA8FF" }
    : { bg: "#F3F5F9", card: "#FFFFFF", card2: "#EDF1F7", text: "#111827", sub: "#4B5563", border: "#D9E0EC", chip: "#E8EDF5", accent: "#0B5FFF" };

  const pill = (s: State) => s === "operational" ? { bg: dark ? "#0E3B24" : "#DDF5E4", fg: dark ? "#7CF2A8" : "#0B6B32" } : s === "degraded" ? { bg: dark ? "#4A2E0A" : "#FDEBCB", fg: dark ? "#FFC46B" : "#8A4B00" } : { bg: dark ? "#3B2A4D" : "#E7E0FA", fg: dark ? "#D3B8FF" : "#5B21B6" };

  const items = (data?.items ?? []).filter((i) => region === "all" || i.region === region);
  const rowPad = compact ? 8 : 16;

  return (
    <View testID="app-root" style={[styles.root, { backgroundColor: c.bg }]}>
      <View style={[styles.topbar, { backgroundColor: c.card, borderColor: c.border }]}>
        <Text style={[styles.brand, { color: c.text }]}>PocketLaunch</Text>
        <Text style={[styles.gen, { color: c.sub }]}>{data ? `Updated ${data.generatedAt}` : "Loading…"}</Text>
      </View>
      <View style={[styles.tabs, { backgroundColor: c.card, borderColor: c.border }]}>
        {(["overview", "activity", "settings"] as const).map((t) => (
          <Pressable key={t} testID={`tab-${t}`} onPress={() => switchTab(t)} style={[styles.tabBtn, tab === t && { backgroundColor: c.accent }]}>
            <Text style={[styles.tabTxt, { color: tab === t ? "#FFFFFF" : c.text }]}>{t[0].toUpperCase() + t.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      {tab === "overview" && (
        <ScrollView style={styles.body} contentContainerStyle={{ padding: 14, gap: 12 }}>
          <View style={styles.kpis}>
            <View style={[styles.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[styles.kpiLabel, { color: c.sub }]}>Operational</Text>
              <Text testID="kpi-operational" style={[styles.kpiVal, { color: dark ? "#7CF2A8" : "#0B6B32" }]}>{String(data?.summary.operational ?? 0)}</Text>
            </View>
            <View style={[styles.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[styles.kpiLabel, { color: c.sub }]}>Degraded</Text>
              <Text testID="kpi-degraded" style={[styles.kpiVal, { color: dark ? "#FFC46B" : "#8A4B00" }]}>{String(data?.summary.degraded ?? 0)}</Text>
            </View>
            <View style={[styles.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[styles.kpiLabel, { color: c.sub }]}>Maintenance</Text>
              <Text testID="kpi-maintenance" style={[styles.kpiVal, { color: dark ? "#D3B8FF" : "#5B21B6" }]}>{String(data?.summary.maintenance ?? 0)}</Text>
            </View>
          </View>

          <View style={styles.chips}>
            <Pressable testID="filter-region-all" onPress={() => pickRegion("all")} style={[styles.chip, { backgroundColor: region === "all" ? c.accent : c.chip, borderColor: c.border }]}>
              <Text style={[styles.chipTxt, { color: region === "all" ? "#fff" : c.text }]}>All</Text>
            </Pressable>
            {REGIONS.map((r) => (
              <Pressable key={r} testID={`filter-region-${r}`} onPress={() => pickRegion(r)} style={[styles.chip, { backgroundColor: region === r ? c.accent : c.chip, borderColor: c.border }]}>
                <Text style={[styles.chipTxt, { color: region === r ? "#fff" : c.text }]}>{r}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable testID="btn-refresh" onPress={doRefresh} style={[styles.refresh, { backgroundColor: c.accent }]}>
            <Text style={styles.refreshTxt}>{loading ? "Refreshing…" : "Refresh"}</Text>
          </Pressable>
          {loading && <ActivityIndicator size="small" color={c.accent} />}
          {error && <Text style={{ color: dark ? "#FF8A8A" : "#B91C1C" }}>Error: {error}</Text>}

          <View testID="service-list" style={{ gap: 10 }}>
            {items.map((i) => {
              const pl = pill(i.state);
              return (
                <View key={i.id} testID={`service-row-${i.id}`} style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: rowPad }]}>
                  <View style={styles.rowTop}>
                    <Text style={[styles.svc, { color: c.text }]}>{i.service}</Text>
                    <View style={[styles.pill, { backgroundColor: pl.bg }]}>
                      <Text style={[styles.pillTxt, { color: pl.fg }]}>{i.state}</Text>
                    </View>
                  </View>
                  <View style={styles.rowMeta}>
                    <Text style={[styles.badge, { color: c.text, backgroundColor: c.card2 }]}>{i.region}</Text>
                    <Text style={[styles.meta, { color: c.sub }]}>{i.latencyMs} ms</Text>
                    <Text style={[styles.meta, { color: c.sub }]}>{i.uptimePct}%</Text>
                  </View>
                  <Text style={[styles.updated, { color: c.sub }]}>{i.updatedAt}</Text>
                </View>
              );
            })}
            {items.length === 0 && !loading && <Text style={{ color: c.sub }}>No services in this region.</Text>}
          </View>
        </ScrollView>
      )}

      {tab === "activity" && (
        <ScrollView style={styles.body} contentContainerStyle={{ padding: 14, gap: 12 }}>
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: 16 }]}>
            <Text style={[styles.svc, { color: c.text }]}>Ping Checks</Text>
            <Text testID="ping-count" style={[styles.kpiVal, { color: c.text }]}>{String(ping)}</Text>
            <Pressable testID="btn-ping-check" onPress={doPing} style={[styles.refresh, { backgroundColor: c.accent, marginTop: 8 }]}>
              <Text style={styles.refreshTxt}>Ping Check</Text>
            </Pressable>
          </View>
          <Text style={[styles.svc, { color: c.text }]}>Interaction log</Text>
          {log.length === 0 && <Text style={{ color: c.sub }}>No activity yet. Switch tabs, filter, or ping.</Text>}
          {log.map((l, idx) => (
            <View key={idx} style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: 10 }]}>
              <Text style={[styles.meta, { color: c.text }]}>{l}</Text>
            </View>
          ))}
        </ScrollView>
      )}

      {tab === "settings" && (
        <ScrollView style={styles.body} contentContainerStyle={{ padding: 14, gap: 12 }}>
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: 16, gap: 8 }]}>
            <Text style={[styles.svc, { color: c.text }]}>Appearance</Text>
            <View style={styles.setRow}>
              <Text style={[styles.meta, { color: c.text }]}>{dark ? "Dark mode" : "Light mode"}</Text>
              <Switch testID="toggle-theme" value={dark} onValueChange={toggleTheme} />
            </View>
            <View style={styles.setRow}>
              <Text style={[styles.meta, { color: c.text }]}>{compact ? "Compact density" : "Comfortable density"}</Text>
              <Switch testID="toggle-density" value={compact} onValueChange={toggleDensity} />
            </View>
          </View>
          <View testID="select-default-region" style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: 16, gap: 8 }]}>
            <Text style={[styles.svc, { color: c.text }]}>Default region</Text>
            <View style={styles.chips}>
              {["all", ...REGIONS].map((r) => (
                <Pressable key={r} testID={`select-region-${r}`} onPress={() => pickDefault(r)} style={[styles.chip, { backgroundColor: defaultRegion === r ? c.accent : c.chip, borderColor: c.border }]}>
                  <Text style={[styles.chipTxt, { color: defaultRegion === r ? "#fff" : c.text }]}>{r}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border, padding: 16, gap: 6 }]}>
            <Text style={[styles.svc, { color: c.text }]}>About / Build Info</Text>
            <Text testID="about-season" style={[styles.meta, { color: c.text }]}>{data?.seasonId ?? "—"}</Text>
            <Text style={[styles.updated, { color: c.sub }]}>{base}</Text>
            <Text style={[styles.updated, { color: c.sub }]}>Generated: {data?.generatedAt ?? "—"}</Text>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topbar: { paddingTop: 48, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1, flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  brand: { fontSize: 22, fontWeight: "800" },
  gen: { fontSize: 11 },
  tabs: { flexDirection: "row", gap: 8, padding: 10, borderBottomWidth: 1 },
  tabBtn: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  tabTxt: { fontSize: 15, fontWeight: "700" },
  body: { flex: 1 },
  kpis: { flexDirection: "row", gap: 10 },
  kpi: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: "center" },
  kpiLabel: { fontSize: 12, fontWeight: "600" },
  kpiVal: { fontSize: 26, fontWeight: "800" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 44, minWidth: 44, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  chipTxt: { fontSize: 13, fontWeight: "700" },
  refresh: { minHeight: 48, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  refreshTxt: { color: "#fff", fontSize: 16, fontWeight: "800" },
  card: { borderWidth: 1, borderRadius: 12 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  svc: { fontSize: 16, fontWeight: "700", flex: 1, flexWrap: "wrap" },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  pillTxt: { fontSize: 12, fontWeight: "800" },
  rowMeta: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 8, flexWrap: "wrap" },
  badge: { fontSize: 12, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: "hidden" },
  meta: { fontSize: 14, fontWeight: "600" },
  updated: { fontSize: 11, marginTop: 6 },
  setRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 48 },
});
