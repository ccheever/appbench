import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, ScrollViewContent, TapGestureRecognizer, useSafeAreaInsets, useColorScheme } from "nitro-ui-renderer";

const G = globalThis as any;
const FIXTURE_BASE_URL: string = G.APPBENCH_FIXTURE_BASE_URL || G.process?.env?.APPBENCH_FIXTURE_BASE_URL || "http://127.0.0.1:4747";
const RUN_NONCE: string = G.APPBENCH_RUN_NONCE || G.process?.env?.APPBENCH_RUN_NONCE || "ios-nitroui";
const STATUS_URL = `${FIXTURE_BASE_URL}/api/v1/pocket/status`;
const HEADERS = { headers: { "X-AppBench-Run-Nonce": RUN_NONCE } };
const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

type Theme = "light" | "dark";
type Density = "comfortable" | "compact";
type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

// ---------- Networking (kicked off at module eval for fastest first API) ----------
async function fetchStatus(): Promise<Payload> {
  const res = await fetch(STATUS_URL, HEADERS);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Payload;
}
let initialRequest: Promise<Payload> | null = fetchStatus();
initialRequest.catch(() => {});

// ---------- Persistence ----------
const memStore: Record<string, string> = {};
const storage = {
  get(key: string): string | null {
    try {
      if (G.localStorage) return G.localStorage.getItem(key);
    } catch {}
    return memStore[key] ?? null;
  },
  set(key: string, value: string) {
    memStore[key] = value;
    try {
      if (G.localStorage) G.localStorage.setItem(key, value);
    } catch {}
  },
};

// ---------- Theme ----------
const PALETTES = {
  light: {
    bg: "#e8edf3", card: "#ffffff", border: "#cbd5e1", text: "#0f172a", sub: "#475569",
    accent: "#1d4ed8", accentText: "#ffffff", chip: "#dde3ea", tabBar: "#ffffff",
    pill: {
      operational: { bg: "#dcfce7", fg: "#166534" },
      degraded: { bg: "#fef3c7", fg: "#92400e" },
      maintenance: { bg: "#dbeafe", fg: "#1e40af" },
    } as Record<string, { bg: string; fg: string }>,
    error: "#b91c1c",
  },
  dark: {
    bg: "#0b1120", card: "#1e293b", border: "#334155", text: "#f8fafc", sub: "#cbd5e1",
    accent: "#60a5fa", accentText: "#0b1120", chip: "#334155", tabBar: "#111827",
    pill: {
      operational: { bg: "#14532d", fg: "#bbf7d0" },
      degraded: { bg: "#78350f", fg: "#fde68a" },
      maintenance: { bg: "#1e3a8a", fg: "#bfdbfe" },
    } as Record<string, { bg: string; fg: string }>,
    error: "#fca5a5",
  },
};
type Palette = typeof PALETTES.light;

const tidCache: Record<string, any> = {};
const tid = (id: string) => (tidCache[id] ??= { testID: id, accessibilityIdentifier: id, accessibilityLabel: id });

const TapButton = memo(function TapButton({ onPress, children, style, layout, testId }: { onPress: () => void; children: React.ReactNode; style?: any; layout?: any; testId?: string }) {
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => onPressRef.current();
    return [tap];
  }, []);
  return (
    <View {...(testId ? tid(testId) : null)} layout={layout} style={style} gestureRecognizers={recognizers}>
      {children}
    </View>
  );
});

const CHIP_LAYOUT = { minHeight: 44, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" } as const;
const Chip = memo(function Chip({ value, active, onSelect, p, testId }: { value: string; active: boolean; onSelect: (v: string) => void; p: Palette; testId: string }) {
  return (
    <TapButton testId={testId} onPress={() => onSelect(value)} layout={CHIP_LAYOUT} style={{ background: active ? p.accent : p.chip, cornerRadius: 22 }}>
      <Text fontSize={14} fontWeight="bold" color={active ? p.accentText : p.text} numberOfLines={1}>{value}</Text>
    </TapButton>
  );
});

function RegionChips({ p, selected, onSelect, prefix }: { p: Palette; selected: string; onSelect: (r: string) => void; prefix: string }) {
  return (
    <>
      {REGIONS.map((r) => (
        <Chip key={r} p={p} value={r} active={selected === r} onSelect={onSelect} testId={`${prefix}${r === "All" ? "all" : r}`} />
      ))}
    </>
  );
}

function Card({ p, children, layout }: { p: Palette; children: React.ReactNode; layout?: any }) {
  return (
    <View layout={{ padding: 16, gap: 10, ...layout }} style={{ background: p.card, cornerRadius: 14 }}>
      {children}
    </View>
  );
}

function SwitchRow({ label, value, onPress, p, testId, valueLabel }: { label: string; value: boolean; onPress: () => void; p: Palette; testId: string; valueLabel: string }) {
  return (
    <TapButton testId={testId} onPress={onPress} layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, gap: 12 }}>
      <View layout={{ flex: 1, gap: 2 }}>
        <Text fontSize={16} fontWeight="bold" color={p.text}>{label}</Text>
        <Text fontSize={13} color={p.sub}>{valueLabel}</Text>
      </View>
      <View layout={{ width: 52, height: 32, padding: 3, justifyContent: "center", alignItems: value ? "flex-end" : "flex-start" }} style={{ background: value ? p.accent : p.chip, cornerRadius: 16 }}>
        <View layout={{ width: 26, height: 26 }} style={{ background: "#ffffff", cornerRadius: 13 }} />
      </View>
    </TapButton>
  );
}

const ServiceRow = memo(function ServiceRow({ i, p, compact }: { i: Item; p: Palette; compact: boolean }) {
  const c = p.pill[i.state] ?? { bg: p.chip, fg: p.text };
  return (
    <View {...tid(`service-row-${i.id}`)} layout={{ padding: compact ? 8 : 16, paddingHorizontal: 16, gap: compact ? 4 : 10 }} style={{ background: p.card, cornerRadius: 12 }}>
      <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Text fontSize={16} fontWeight="bold" color={p.text} layout={{ flex: 1 }}>{i.service}</Text>
        <View layout={{ paddingHorizontal: 10, paddingVertical: 4 }} style={{ background: c.bg, cornerRadius: 10 }}>
          <Text fontSize={12} fontWeight="bold" color={c.fg}>{i.state}</Text>
        </View>
      </View>
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <View layout={{ paddingHorizontal: 8, paddingVertical: 3 }} style={{ background: p.chip, cornerRadius: 6 }}>
          <Text fontSize={12} color={p.text}>{i.region}</Text>
        </View>
        <Text fontSize={13} color={p.sub}>{`${i.latencyMs} ms`}</Text>
        <Text fontSize={13} color={p.sub}>{`${i.uptimePct}%`}</Text>
      </View>
      {compact ? null : <Text fontSize={11} color={p.sub}>{`Updated ${i.updatedAt}`}</Text>}
    </View>
  );
});

const KPIS: [string, string, "operational" | "degraded" | "maintenance"][] = [
  ["Operational", "kpi-operational", "operational"],
  ["Degraded", "kpi-degraded", "degraded"],
  ["Maintenance", "kpi-maintenance", "maintenance"],
];

// ---------- Screens ----------
const Overview = memo(function Overview({ p, data, loading, error, region, setRegion, refresh, density }: {
  p: Palette; data: Payload | null; loading: boolean; error: string | null; region: string;
  setRegion: (r: string) => void; refresh: () => void; density: Density;
}) {
  const items = useMemo(() => {
    const all = data?.items ?? [];
    return region === "All" ? all : all.filter((i) => i.region === region);
  }, [data, region]);
  const compact = density === "compact";
  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent layout={{ padding: 16, gap: 14 }}>
        <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <View layout={{ flex: 1, gap: 2 }}>
            <Text fontSize={30} fontWeight="bold" color={p.text}>PocketLaunch</Text>
            <Text fontSize={13} color={p.sub}>{data ? `Generated ${data.generatedAt}` : loading ? "Loading status…" : "No data"}</Text>
          </View>
          <TapButton testId="btn-refresh" onPress={refresh} layout={{ minHeight: 44, minWidth: 44, paddingHorizontal: 16, justifyContent: "center", alignItems: "center" }} style={{ background: p.accent, cornerRadius: 12 }}>
            <Text fontSize={15} fontWeight="bold" color={p.accentText}>{loading ? "Loading…" : "Refresh"}</Text>
          </TapButton>
        </View>
        {loading ? <Text fontSize={13} fontWeight="bold" color={p.accent}>⟳ Fetching latest status…</Text> : null}
        {error ? <Text fontSize={14} color={p.error}>Error: {error}</Text> : null}
        <View layout={{ flexDirection: "row", gap: 10 }}>
          {KPIS.map(([label, id, key]) => (
            <View key={id} layout={{ flex: 1, padding: 12, gap: 4 }} style={{ background: p.card, cornerRadius: 14 }}>
              <View layout={{ width: 24, height: 4 }} style={{ background: p.pill[key].fg, cornerRadius: 2 }} />
              <Text {...tid(id)} fontSize={28} fontWeight="bold" color={p.text}>{data ? String(data.summary[key]) : "–"}</Text>
              <Text fontSize={12} color={p.sub} numberOfLines={1}>{label}</Text>
            </View>
          ))}
        </View>
        <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <RegionChips p={p} selected={region} onSelect={setRegion} prefix="filter-region-" />
        </View>
        <Text fontSize={13} fontWeight="bold" color={p.sub}>{`${items.length} SERVICES`}</Text>
        <View {...tid("service-list")} layout={{ gap: compact ? 6 : 12 }}>
          {items.map((i) => <ServiceRow key={i.id} i={i} p={p} compact={compact} />)}
          {data && items.length === 0 ? <Text fontSize={14} color={p.sub}>No services in this region.</Text> : null}
        </View>
      </ScrollViewContent>
    </ScrollView>
  );
});

function Activity({ p, log, pings, ping }: { p: Palette; log: string[]; pings: number; ping: () => void }) {
  const n = log.length;
  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent layout={{ padding: 16, gap: 14 }}>
        <Text fontSize={30} fontWeight="bold" color={p.text}>Activity</Text>
        <Card p={p} layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View layout={{ gap: 2 }}>
            <Text fontSize={13} color={p.sub}>Ping checks</Text>
            <Text {...tid("ping-count")} fontSize={34} fontWeight="bold" color={p.text}>{String(pings)}</Text>
          </View>
          <TapButton testId="btn-ping-check" onPress={ping} layout={{ minHeight: 48, paddingHorizontal: 20, justifyContent: "center", alignItems: "center" }} style={{ background: p.accent, cornerRadius: 12 }}>
            <Text fontSize={16} fontWeight="bold" color={p.accentText}>Ping Check</Text>
          </TapButton>
        </Card>
        <Text fontSize={13} fontWeight="bold" color={p.sub}>SESSION LOG</Text>
        <Card p={p}>
          {n === 0 ? <Text fontSize={14} color={p.sub}>No activity yet.</Text> : null}
          {log.map((_, idx) => {
            const k = n - idx;
            return (
              <View key={k} layout={{ flexDirection: "row", gap: 10 }}>
                <Text fontSize={13} fontWeight="bold" color={p.accent}>{`#${k}`}</Text>
                <Text fontSize={14} color={p.text} layout={{ flex: 1 }}>{log[k - 1]}</Text>
              </View>
            );
          })}
        </Card>
      </ScrollViewContent>
    </ScrollView>
  );
}

function Settings({ p, theme, toggleTheme, density, toggleDensity, defaultRegion, setDefaultRegion, season }: {
  p: Palette; theme: Theme; toggleTheme: () => void; density: Density; toggleDensity: () => void;
  defaultRegion: string; setDefaultRegion: (r: string) => void; season: string;
}) {
  return (
    <ScrollView layout={{ flex: 1 }}>
      <ScrollViewContent layout={{ padding: 16, gap: 14 }}>
        <Text fontSize={30} fontWeight="bold" color={p.text}>Settings</Text>
        <Card p={p}>
          <SwitchRow p={p} testId="toggle-theme" label="Dark Mode" value={theme === "dark"} valueLabel={theme === "dark" ? "Dark" : "Light"} onPress={toggleTheme} />
          <View layout={{ height: 1 }} style={{ background: p.border }} />
          <SwitchRow p={p} testId="toggle-density" label="Compact Rows" value={density === "compact"} valueLabel={density === "compact" ? "Compact" : "Comfortable"} onPress={toggleDensity} />
        </Card>
        <Text fontSize={13} fontWeight="bold" color={p.sub}>DEFAULT REGION</Text>
        <Card p={p}>
          <View {...tid("select-default-region")} layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <RegionChips p={p} selected={defaultRegion} onSelect={setDefaultRegion} prefix="default-region-" />
          </View>
        </Card>
        <Text fontSize={13} fontWeight="bold" color={p.sub}>ABOUT / BUILD INFO</Text>
        <Card p={p}>
          <View layout={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
            <Text fontSize={15} color={p.sub}>AppBench Season</Text>
            <Text {...tid("about-season")} fontSize={15} fontWeight="bold" color={p.text}>{season}</Text>
          </View>
          <View layout={{ height: 1 }} style={{ background: p.border }} />
          <View layout={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
            <Text fontSize={15} color={p.sub}>Fixture URL</Text>
            <Text fontSize={15} fontWeight="bold" color={p.text} layout={{ flexShrink: 1 }}>{FIXTURE_BASE_URL}</Text>
          </View>
        </Card>
      </ScrollViewContent>
    </ScrollView>
  );
}

// ---------- App ----------
type Tab = "overview" | "activity" | "settings";
const TABS: [Tab, string, string][] = [
  ["overview", "Overview", "◉"],
  ["activity", "Activity", "≋"],
  ["settings", "Settings", "⚙"],
];

export function App() {
  const system = useColorScheme();
  const insets = useSafeAreaInsets();
  const [theme, setTheme] = useState<Theme>(() => {
    const s = storage.get("pl.theme");
    return s === "dark" || s === "light" ? s : system === "dark" ? "dark" : "light";
  });
  const [defaultRegion, setDefaultRegionState] = useState<string>(() => {
    const s = storage.get("pl.region");
    return s && REGIONS.includes(s) ? s : "All";
  });
  const [density, setDensity] = useState<Density>(() => (storage.get("pl.density") === "compact" ? "compact" : "comfortable"));
  const [region, setRegionState] = useState<string>(defaultRegion);
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [pings, setPings] = useState(0);
  const p = PALETTES[theme];

  const st = useRef({ theme, density, pings, tab, inFlight: false });
  st.current.theme = theme;
  st.current.density = density;
  st.current.tab = tab;

  const addLog = useCallback((e: string) => setLog((l) => [...l, e]), []);

  const load = useCallback(async (req?: Promise<Payload>) => {
    if (st.current.inFlight) return;
    st.current.inFlight = true;
    setLoading(true);
    setError(null);
    try {
      setData(await (req ?? fetchStatus()));
    } catch (e: any) {
      setError(e?.message ?? "Request failed");
    } finally {
      st.current.inFlight = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const req = initialRequest;
    initialRequest = null;
    load(req ?? undefined);
  }, []);

  const switchTab = useCallback((t: Tab) => {
    if (t === st.current.tab) return;
    st.current.tab = t;
    setTab(t);
    addLog(`Switched to ${t} tab`);
  }, []);
  const setRegion = useCallback((r: string) => {
    setRegionState(r);
    addLog(`Filter set to ${r}`);
  }, []);
  const refresh = useCallback(() => {
    addLog("Manual refresh");
    load();
  }, []);
  const toggleTheme = useCallback(() => {
    const next: Theme = st.current.theme === "dark" ? "light" : "dark";
    st.current.theme = next;
    setTheme(next);
    storage.set("pl.theme", next);
    addLog(`Theme changed to ${next}`);
  }, []);
  const toggleDensity = useCallback(() => {
    const next: Density = st.current.density === "compact" ? "comfortable" : "compact";
    st.current.density = next;
    setDensity(next);
    storage.set("pl.density", next);
    addLog(`Density changed to ${next}`);
  }, []);
  const setDefaultRegion = useCallback((r: string) => {
    setDefaultRegionState(r);
    setRegionState(r);
    storage.set("pl.region", r);
    addLog(`Default region set to ${r}`);
  }, []);
  const ping = useCallback(() => {
    const next = ++st.current.pings;
    setPings(next);
    addLog(`Ping check #${next}`);
  }, []);

  return (
    <View {...tid("app-root")} layout={{ flex: 1, paddingTop: insets.top }} style={{ background: p.bg }}>
      <View layout={{ flex: 1 }}>
        {tab === "overview" ? (
          <Overview p={p} data={data} loading={loading} error={error} region={region} setRegion={setRegion} refresh={refresh} density={density} />
        ) : tab === "activity" ? (
          <Activity p={p} log={log} pings={pings} ping={ping} />
        ) : (
          <Settings p={p} theme={theme} toggleTheme={toggleTheme} density={density} toggleDensity={toggleDensity} defaultRegion={defaultRegion} setDefaultRegion={setDefaultRegion} season={data?.seasonId ?? (loading ? "Loading…" : "Unavailable")} />
        )}
      </View>
      <View layout={{ height: 1 }} style={{ background: p.border }} />
      <View layout={{ flexDirection: "row", paddingBottom: Math.max(insets.bottom, 8), paddingTop: 6 }} style={{ background: p.tabBar }}>
        {TABS.map(([id, label, icon]) => {
          const active = tab === id;
          return (
            <TapButton key={id} testId={`tab-${id}`} onPress={() => switchTab(id)} layout={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center", gap: 2 }}>
              <Text fontSize={18} color={active ? p.accent : p.sub}>{icon}</Text>
              <Text fontSize={12} fontWeight={active ? "bold" : undefined} color={active ? p.accent : p.sub}>{label}</Text>
            </TapButton>
          );
        })}
      </View>
    </View>
  );
}
