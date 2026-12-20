import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

type SvcState = "operational" | "degraded" | "maintenance";
type Item = {
  id: string;
  service: string;
  region: string;
  state: SvcState;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};
type StatusResp = {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: Item[];
};

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

function getQuery(): { baseUrl: string; nonce: string } {
  try {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search);
      const baseUrl =
        q.get("fixtureBaseUrl") ||
        q.get("APPBENCH_FIXTURE_BASE_URL") ||
        q.get("baseUrl") ||
        q.get("fixture") ||
        "http://127.0.0.1:4747";
      const nonce =
        q.get("nonce") || q.get("runNonce") || q.get("APPBENCH_RUN_NONCE") || "dev-local";
      return { baseUrl, nonce };
    }
  } catch {}
  return { baseUrl: "http://127.0.0.1:4747", nonce: "dev-local" };
}

function loadLS(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {}
  return null;
}
function saveLS(key: string, v: string) {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, v);
    }
  } catch {}
}

export default function App() {
  const [{ baseUrl, nonce }] = useState(getQuery);
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>(() => loadLS("pocketlaunch-region") || "All");
  const [theme, setTheme] = useState<"light" | "dark">(
    () => (loadLS("pocketlaunch-theme") as any) || "light"
  );
  const [density, setDensity] = useState<"comfortable" | "compact">(
    () => (loadLS("pocketlaunch-density") as any) || "comfortable"
  );
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const dark = theme === "dark";
  const compact = density === "compact";

  const pushLog = useCallback((msg: string) => {
    setLog((p) => [`${p.length + 1}. ${msg}`, ...p].slice(0, 60));
  }, []);

  const fetchStatus = useCallback(
    async (isManual = false) => {
      setLoading(true);
      setError(null);
      try {
        const r = await fetch(`${baseUrl}/api/v1/pocket/status`, {
          headers: { "X-AppBench-Run-Nonce": nonce },
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = (await r.json()) as StatusResp;
        setData(j);
        if (isManual) pushLog(`Manual refresh — ${j.items.length} services (${j.generatedAt})`);
      } catch (e: any) {
        setError(e?.message ?? "Fetch failed");
      } finally {
        setLoading(false);
      }
    },
    [baseUrl, nonce, pushLog]
  );

  useEffect(() => {
    fetchStatus(false);
  }, [fetchStatus]);

  const switchTab = (t: typeof tab) => {
    setTab(t);
    pushLog(`Switched to ${t} tab`);
  };
  const changeFilter = (r: string) => {
    setFilter(r);
    pushLog(`Filter changed to ${r}`);
  };
  const toggleTheme = (v: boolean) => {
    const next = v ? "dark" : "light";
    setTheme(next);
    saveLS("pocketlaunch-theme", next);
    pushLog(`Theme toggled to ${next}`);
  };
  const toggleDensity = (v: boolean) => {
    const next = v ? "compact" : "comfortable";
    setDensity(next);
    saveLS("pocketlaunch-density", next);
    pushLog(`Density toggled to ${next}`);
  };
  const pickDefaultRegion = (r: string) => {
    setFilter(r);
    saveLS("pocketlaunch-region", r);
    pushLog(`Default region set to ${r}`);
  };
  const doPing = () => {
    setPingCount((c) => c + 1);
    pushLog(`Ping check #${pingCount + 1}`);
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    if (filter === "All") return data.items;
    return data.items.filter((i) => i.region === filter);
  }, [data, filter]);

  const c = dark ? DC : LC;
  const rowPad = compact ? 8 : 16;

  return (
    <SafeAreaView testID="app-root" style={[s.root, { backgroundColor: c.bg }]}>
      <View style={[s.header, { backgroundColor: c.card, borderColor: c.border }]}>
        <Text style={[s.title, { color: c.text }]}>PocketLaunch</Text>
        {data && <Text style={[s.sub, { color: c.muted }]}>Updated {data.generatedAt}</Text>}
      </View>

      <View style={s.body}>
        {tab === "overview" && (
          <ScrollView contentContainerStyle={s.scroll}>
            <View style={s.kpis}>
              <View style={[s.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[s.kpiLabel, { color: c.muted }]}>Operational</Text>
                <Text testID="kpi-operational" style={[s.kpiVal, { color: "#16a34a" }]}>
                  {data ? String(data.summary.operational) : "—"}
                </Text>
              </View>
              <View style={[s.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[s.kpiLabel, { color: c.muted }]}>Degraded</Text>
                <Text testID="kpi-degraded" style={[s.kpiVal, { color: "#d97706" }]}>
                  {data ? String(data.summary.degraded) : "—"}
                </Text>
              </View>
              <View style={[s.kpi, { backgroundColor: c.card, borderColor: c.border }]}>
                <Text style={[s.kpiLabel, { color: c.muted }]}>Maintenance</Text>
                <Text testID="kpi-maintenance" style={[s.kpiVal, { color: "#2563eb" }]}>
                  {data ? String(data.summary.maintenance) : "—"}
                </Text>
              </View>
            </View>

            <View style={s.chips}>
              {REGIONS.map((r) => {
                const active = filter === r;
                const tid =
                  r === "All"
                    ? "filter-region-all"
                    : r === "us-west-2"
                    ? "filter-region-us-west-2"
                    : `filter-region-${r}`;
                return (
                  <Pressable
                    key={r}
                    testID={tid}
                    accessibilityRole="button"
                    onPress={() => changeFilter(r)}
                    style={[
                      s.chip,
                      {
                        backgroundColor: active ? "#2563eb" : c.card,
                        borderColor: active ? "#2563eb" : c.border,
                      },
                    ]}
                  >
                    <Text style={[s.chipT, { color: active ? "#ffffff" : c.text }]}>{r}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              testID="btn-refresh"
              accessibilityRole="button"
              onPress={() => fetchStatus(true)}
              style={s.refresh}
            >
              <Text style={s.refreshT}>{loading ? "Refreshing…" : "Refresh Status"}</Text>
              {loading && <ActivityIndicator size="small" color="#fff" style={{ marginLeft: 8 }} />}
            </Pressable>
            {error && <Text style={s.err}>Error: {error}</Text>}

            <View testID="service-list" style={s.list}>
              {filtered.map((it) => (
                <View
                  key={it.id}
                  testID={`service-row-${it.id}`}
                  style={[
                    s.card,
                    { backgroundColor: c.card, borderColor: c.border, padding: rowPad },
                  ]}
                >
                  <View style={s.rowTop}>
                    <Text style={[s.svc, { color: c.text }]}>{it.service}</Text>
                    <View
                      style={[
                        s.pill,
                        it.state === "operational"
                          ? s.pillOp
                          : it.state === "degraded"
                          ? s.pillDeg
                          : s.pillMaint,
                      ]}
                    >
                      <Text style={s.pillT}>{it.state}</Text>
                    </View>
                  </View>
                  <View style={s.rowMeta}>
                    <Text style={[s.badge, { color: c.muted }]}>{it.region}</Text>
                    <Text style={[s.meta, { color: c.text }]}>{it.latencyMs} ms</Text>
                    <Text style={[s.meta, { color: c.text }]}>{it.uptimePct}%</Text>
                  </View>
                  <Text style={[s.ts, { color: c.muted }]}>{it.updatedAt}</Text>
                </View>
              ))}
              {!loading && filtered.length === 0 && (
                <Text style={[s.sub, { color: c.muted }]}>No services in this region.</Text>
              )}
            </View>
          </ScrollView>
        )}

        {tab === "activity" && (
          <ScrollView contentContainerStyle={s.scroll}>
            <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[s.svc, { color: c.text }]}>Connectivity Probe</Text>
              <Text style={[s.sub, { color: c.muted }]}>
                Tap to measure input-to-paint latency.
              </Text>
              <View style={s.pingRow}>
                <Pressable testID="btn-ping-check" onPress={doPing} style={s.refresh}>
                  <Text style={s.refreshT}>Ping Check</Text>
                </Pressable>
                <Text testID="ping-count" style={[s.pingN, { color: c.text }]}>
                  {String(pingCount)}
                </Text>
              </View>
            </View>
            <Text style={[s.secH, { color: c.text }]}>Interaction Log</Text>
            {log.length === 0 && (
              <Text style={[s.sub, { color: c.muted }]}>No activity yet.</Text>
            )}
            {log.map((e, i) => (
              <View
                key={i}
                style={[s.card, { backgroundColor: c.card, borderColor: c.border, padding: 10 }]}
              >
                <Text style={[s.logT, { color: c.text }]}>{e}</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {tab === "settings" && (
          <ScrollView contentContainerStyle={s.scroll}>
            <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[s.svc, { color: c.text }]}>Appearance</Text>
              <View style={s.setRow}>
                <Text style={[s.setLabel, { color: c.text }]}>
                  {dark ? "Dark mode (on)" : "Light mode (off)"}
                </Text>
                <Switch testID="toggle-theme" value={dark} onValueChange={toggleTheme} />
              </View>
              <View style={s.setRow}>
                <Text style={[s.setLabel, { color: c.text }]}>
                  {compact ? "Compact density (on)" : "Comfortable density (off)"}
                </Text>
                <Switch testID="toggle-density" value={compact} onValueChange={toggleDensity} />
              </View>
            </View>

            <View
              testID="select-default-region"
              style={[s.card, { backgroundColor: c.card, borderColor: c.border }]}
            >
              <Text style={[s.svc, { color: c.text }]}>Default Region</Text>
              <Text style={[s.sub, { color: c.muted }]}>Persisted across relaunch.</Text>
              <View style={s.chips}>
                {REGIONS.map((r) => (
                  <Pressable
                    key={r}
                    accessibilityRole="button"
                    onPress={() => pickDefaultRegion(r)}
                    style={[
                      s.chip,
                      {
                        backgroundColor: filter === r ? "#2563eb" : c.bg,
                        borderColor: filter === r ? "#2563eb" : c.border,
                      },
                    ]}
                  >
                    <Text style={[s.chipT, { color: filter === r ? "#fff" : c.text }]}>{r}</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }]}>
              <Text style={[s.svc, { color: c.text }]}>About / Build Info</Text>
              <Text style={[s.sub, { color: c.muted }]}>AppBench Season</Text>
              <Text testID="about-season" style={[s.svc, { color: c.text }]}>
                {data ? data.seasonId : "loading…"}
              </Text>
              <Text style={[s.sub, { color: c.muted, marginTop: 8 }]}>{baseUrl}</Text>
            </View>
          </ScrollView>
        )}
      </View>

      <View style={[s.tabs, { backgroundColor: c.card, borderColor: c.border }]}>
        <Pressable testID="tab-overview" onPress={() => switchTab("overview")} style={s.tab}>
          <Text style={[s.tabT, { color: tab === "overview" ? "#2563eb" : c.muted }]}>
            Overview
          </Text>
        </Pressable>
        <Pressable testID="tab-activity" onPress={() => switchTab("activity")} style={s.tab}>
          <Text style={[s.tabT, { color: tab === "activity" ? "#2563eb" : c.muted }]}>
            Activity
          </Text>
        </Pressable>
        <Pressable testID="tab-settings" onPress={() => switchTab("settings")} style={s.tab}>
          <Text style={[s.tabT, { color: tab === "settings" ? "#2563eb" : c.muted }]}>
            Settings
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const LC = { bg: "#f1f5f9", card: "#ffffff", border: "#e2e8f0", text: "#0f172a", muted: "#475569" };
const DC = { bg: "#0f172a", card: "#1e293b", border: "#334155", text: "#f1f5f9", muted: "#cbd5e1" };

const s = StyleSheet.create({
  root: { flex: 1 },
  header: { paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1 },
  title: { fontSize: 22, fontWeight: "800" },
  sub: { fontSize: 13, marginTop: 2 },
  body: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 32 },
  kpis: { flexDirection: "row", gap: 8 },
  kpi: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: "center" },
  kpiLabel: { fontSize: 12, fontWeight: "600" },
  kpiVal: { fontSize: 26, fontWeight: "800", marginTop: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  chipT: { fontSize: 13, fontWeight: "700" },
  refresh: {
    backgroundColor: "#2563eb",
    borderRadius: 10,
    paddingHorizontal: 16,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    marginTop: 12,
    alignSelf: "flex-start",
  },
  refreshT: { color: "#fff", fontWeight: "800", fontSize: 15 },
  err: { color: "#dc2626", marginTop: 8, fontSize: 13 },
  list: { marginTop: 12, gap: 10 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16 },
  rowTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  svc: { fontSize: 16, fontWeight: "700", flex: 1, flexWrap: "wrap" },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  pillOp: { backgroundColor: "#16a34a" },
  pillDeg: { backgroundColor: "#b45309" },
  pillMaint: { backgroundColor: "#1d4ed8" },
  pillT: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
  rowMeta: { flexDirection: "row", gap: 12, marginTop: 8, alignItems: "center" },
  badge: { fontSize: 13, fontWeight: "600" },
  meta: { fontSize: 13, fontWeight: "600" },
  ts: { fontSize: 11, marginTop: 6 },
  pingRow: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 8 },
  pingN: { fontSize: 28, fontWeight: "800" },
  secH: { fontSize: 16, fontWeight: "800", marginTop: 16, marginBottom: 8 },
  logT: { fontSize: 13 },
  setRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    minHeight: 48,
    marginTop: 8,
  },
  setLabel: { fontSize: 15, fontWeight: "600", flex: 1 },
  tabs: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingBottom: 20,
    paddingTop: 6,
  },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" },
  tabT: { fontSize: 15, fontWeight: "800" },
});
