import { StatusBar } from 'expo-status-bar';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

type State = 'operational' | 'degraded' | 'maintenance';
type Item = { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[] };
type Tab = 'overview' | 'activity' | 'settings';
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type Colors = typeof PALETTE.light;

const REGIONS = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
const STATES: State[] = ['operational', 'degraded', 'maintenance'];
const params = typeof window !== 'undefined' && window.location ? new URLSearchParams(window.location.search) : null;
const BASE_URL = (params?.get('fixtureBaseUrl') || 'http://127.0.0.1:4747').replace(/\/$/, '');
const RUN_NONCE = params?.get('runNonce') || 'dev-local';

const store = {
  get(k: string): string | null {
    try { return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(k) : null; } catch { return null; }
  },
  set(k: string, v: string) {
    try { if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(k, v); } catch { /* ignore */ }
  },
};

const fetchStatus = async (): Promise<Payload> => {
  const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': RUN_NONCE } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Payload;
};
// Kick off the launch request at module evaluation (before React mounts) — exactly once.
let initialRequest: Promise<Payload> | null = fetchStatus();
initialRequest.catch(() => {});

const PALETTE = {
  light: { bg: '#F2F4F8', card: '#FFFFFF', text: '#0F172A', sub: '#475569', border: '#E2E8F0', accent: '#2563EB', accentText: '#FFFFFF', chip: '#E8EDF5', tabBar: '#FFFFFF' },
  dark: { bg: '#0B1120', card: '#162033', text: '#F1F5F9', sub: '#A7B4C8', border: '#26324A', accent: '#60A5FA', accentText: '#0B1120', chip: '#1E2A40', tabBar: '#111A2B' },
};
const PILL = {
  light: { operational: ['#DCFCE7', '#166534'], degraded: ['#FEF3C7', '#92400E'], maintenance: ['#DBEAFE', '#1E40AF'] },
  dark: { operational: ['#14532D', '#BBF7D0'], degraded: ['#78350F', '#FDE68A'], maintenance: ['#1E3A8A', '#BFDBFE'] },
};

const fmtTs = (iso?: string) => (iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : '—');
const regionLabel = (r: string) => (r === 'all' ? 'All' : r);
const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
const initialTheme: Theme = store.get('pl.theme') === 'dark' ? 'dark' : 'light';
const initialDensity: Density = store.get('pl.density') === 'compact' ? 'compact' : 'comfortable';
const storedRegion = store.get('pl.region');
const initialRegion = storedRegion && REGIONS.includes(storedRegion) ? storedRegion : 'all';

// Precomputed per-theme/density row styles to avoid per-render style allocation.
const rowStyleCache = new Map<string, any>();
const rowStyles = (theme: Theme, density: Density, state: State) => {
  const key = `${theme}|${density}|${state}`;
  let v = rowStyleCache.get(key);
  if (!v) {
    const c = PALETTE[theme];
    const [pb, pf] = PILL[theme][state] ?? PILL[theme].maintenance;
    v = {
      card: [s.card, { backgroundColor: c.card, borderColor: c.border, padding: density === 'compact' ? 8 : 18 }],
      title: [s.rowTitle, { color: c.text, flex: 1 }],
      pill: [s.pill, { backgroundColor: pb }],
      pillText: [s.pillText, { color: pf }],
      meta: [s.rowMeta, { marginTop: density === 'compact' ? 4 : 10 }],
      badge: [s.badge, { backgroundColor: c.chip }],
      badgeText: [s.badgeText, { color: c.text }],
      metric: [s.metric, { color: c.text }],
      upd: [s.small, { color: c.sub, marginTop: 8 }],
    };
    rowStyleCache.set(key, v);
  }
  return v;
};

const ServiceRow = memo(({ item, theme, density }: { item: Item; theme: Theme; density: Density }) => {
  const st = rowStyles(theme, density, item.state);
  return (
    <View testID={`service-row-${item.id}`} style={st.card}>
      <View style={s.rowTop}>
        <Text style={st.title}>{item.service}</Text>
        <View style={st.pill}><Text style={st.pillText}>{item.state}</Text></View>
      </View>
      <View style={st.meta}>
        <View style={st.badge}><Text style={st.badgeText}>{item.region}</Text></View>
        <Text style={st.metric}>{item.latencyMs} ms</Text>
        <Text style={st.metric}>{item.uptimePct}%</Text>
      </View>
      {density === 'comfortable' ? <Text style={st.upd}>Updated {fmtTs(item.updatedAt)}</Text> : null}
    </View>
  );
});

const Card = ({ c, children, style }: { c: Colors; children: React.ReactNode; style?: any }) => (
  <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>
);

const Chip = memo(({ id, value, active, c, onSelect }: { id: string; value: string; active: boolean; c: Colors; onSelect: (r: string) => void }) => (
  <Pressable testID={id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onSelect(value)}
    style={[s.chip, { backgroundColor: active ? c.accent : c.chip, borderColor: active ? c.accent : c.border }]}>
    <Text style={[s.chipText, { color: active ? c.accentText : c.text }]}>{regionLabel(value)}</Text>
  </Pressable>
));

const SwitchRow = memo(({ id, label, hint, on, c, onPress }: { id: string; label: string; hint: string; on: boolean; c: Colors; onPress: () => void }) => (
  <Pressable testID={id} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress} style={s.settingRow}>
    <View style={{ flex: 1, paddingRight: 12 }}>
      <Text style={[s.rowTitle, { color: c.text }]}>{label}</Text>
      <Text style={[s.small, { color: c.sub }]}>{hint}</Text>
    </View>
    <View style={[s.track, { backgroundColor: on ? c.accent : c.chip, borderColor: c.border }]}>
      <View style={[s.thumb, { alignSelf: on ? 'flex-end' : 'flex-start' }]} />
    </View>
  </Pressable>
));

const LogRow = memo(({ seq, msg, first, c }: { seq: number; msg: string; first: boolean; c: Colors }) => (
  <View testID={`activity-entry-${seq}`} style={[s.logRow, { borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, borderColor: c.border }]}>
    <Text style={[s.logSeq, { color: c.sub }]}>#{seq}</Text>
    <Text style={[s.body, { color: c.text, flex: 1 }]}>{msg}</Text>
  </View>
));

const TABS: { id: Tab; label: string; glyph: string }[] = [
  { id: 'overview', label: 'Overview', glyph: '◉' },
  { id: 'activity', label: 'Activity', glyph: '≋' },
  { id: 'settings', label: 'Settings', glyph: '⚙' },
];

const TabButton = memo(({ t, active, c, onSelect }: { t: (typeof TABS)[number]; active: boolean; c: Colors; onSelect: (t: Tab) => void }) => (
  <Pressable testID={`tab-${t.id}`} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: active }}
    onPress={() => onSelect(t.id)} style={s.tab}>
    <Text style={[s.tabGlyph, { color: active ? c.accent : c.sub }]}>{t.glyph}</Text>
    <Text style={[s.tabLabel, { color: active ? c.accent : c.sub, fontWeight: active ? '700' : '500' }]}>{t.label}</Text>
  </Pressable>
));

const keyOf = (i: Item) => i.id;

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [density, setDensity] = useState<Density>(initialDensity);
  const [defaultRegion, setDefaultRegion] = useState<string>(initialRegion);
  const [region, setRegion] = useState<string>(initialRegion);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<{ seq: number; msg: string }[]>([]);
  const seq = useRef(0);
  const pings = useRef(0);
  const reqId = useRef(0);
  const tabRef = useRef(tab); tabRef.current = tab;
  const regionRef = useRef(region); regionRef.current = region;

  const c = PALETTE[theme];
  const addLog = useCallback((msg: string) => {
    seq.current += 1;
    const entry = { seq: seq.current, msg };
    setLog((l) => (l.length >= 200 ? [entry, ...l.slice(0, 199)] : [entry, ...l]));
  }, []);

  const run = useCallback((p: Promise<Payload>) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    p.then((d) => { if (id === reqId.current) setData(d); })
      .catch((e: any) => { if (id === reqId.current) setError(e?.message || 'Network error'); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, []);

  useEffect(() => {
    if (initialRequest) { const p = initialRequest; initialRequest = null; run(p); }
  }, [run]);

  const switchTab = useCallback((t: Tab) => {
    if (t === tabRef.current) return;
    setTab(t);
    addLog(`Switched to ${cap(t)} tab`);
  }, [addLog]);
  const chooseRegion = useCallback((r: string) => {
    if (r === regionRef.current) return;
    setRegion(r);
    addLog(`Region filter → ${regionLabel(r)}`);
  }, [addLog]);
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === 'dark' ? 'light' : 'dark';
      store.set('pl.theme', next);
      return next;
    });
    addLog(`Theme → ${theme === 'dark' ? 'light' : 'dark'}`);
  }, [addLog, theme]);
  const toggleDensity = useCallback(() => {
    const next: Density = density === 'compact' ? 'comfortable' : 'compact';
    setDensity(next);
    store.set('pl.density', next);
    addLog(`Density → ${next}`);
  }, [addLog, density]);
  const chooseDefaultRegion = useCallback((r: string) => {
    setDefaultRegion(r);
    store.set('pl.region', r);
    setRegion(r);
    addLog(`Default region → ${regionLabel(r)}`);
  }, [addLog]);
  const refresh = useCallback(() => {
    addLog('Manual refresh');
    run(fetchStatus());
  }, [addLog, run]);
  const ping = useCallback(() => {
    pings.current += 1;
    setPingCount(pings.current);
    addLog(`Ping check #${pings.current}`);
  }, [addLog]);

  const items = useMemo(() => (data?.items ?? []).filter((i) => region === 'all' || i.region === region), [data, region]);
  const renderItem = useCallback(({ item }: { item: Item }) => <ServiceRow item={item} theme={theme} density={density} />, [theme, density]);
  const Sep = useMemo(() => {
    const h = density === 'compact' ? 6 : 12;
    return () => <View style={{ height: h }} />;
  }, [density]);

  const header = useMemo(() => (
    <View style={s.headerWrap}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[s.title, { color: c.text }]}>PocketLaunch</Text>
          <Text style={[s.small, { color: c.sub }]}>Updated {fmtTs(data?.generatedAt)}</Text>
        </View>
        <Pressable testID="btn-refresh" accessibilityRole="button" accessibilityLabel="Refresh status" onPress={refresh} disabled={loading}
          style={[s.refresh, { backgroundColor: c.accent, opacity: loading ? 0.75 : 1 }]}>
          {loading ? <ActivityIndicator testID="loading-indicator" color={c.accentText} size="small" /> : null}
          <Text style={[s.refreshText, { color: c.accentText }]}>{loading ? 'Loading' : 'Refresh'}</Text>
        </Pressable>
      </View>
      {error ? (
        <Card c={c} style={{ borderColor: '#DC2626' }}>
          <Text style={[s.rowTitle, { color: theme === 'dark' ? '#FCA5A5' : '#B91C1C' }]}>Could not load status: {error}</Text>
        </Card>
      ) : null}
      <View style={s.kpis}>
        {STATES.map((k) => (
          <Card key={k} c={c} style={s.kpi}>
            <View style={[s.dot, { backgroundColor: PILL[theme][k][1] }]} />
            <Text testID={`kpi-${k}`} style={[s.kpiValue, { color: c.text }]}>{data ? data.summary[k] : '–'}</Text>
            <Text style={[s.small, { color: c.sub }]} numberOfLines={1} adjustsFontSizeToFit>{cap(k)}</Text>
          </Card>
        ))}
      </View>
      <Text style={[s.section, { color: c.sub }]}>REGION</Text>
      <View style={s.chips}>
        {REGIONS.map((r) => <Chip key={r} id={`filter-region-${r}`} value={r} active={region === r} c={c} onSelect={chooseRegion} />)}
      </View>
      <Text style={[s.section, { color: c.sub }]}>SERVICES · {items.length}</Text>
    </View>
  ), [c, theme, data, loading, error, region, items.length, refresh, chooseRegion]);

  const footer = data && items.length === 0
    ? <Text style={[s.small, { color: c.sub }]}>No services in this region.</Text>
    : !data && loading ? <ActivityIndicator color={c.accent} /> : null;

  const overview = (
    <FlatList
      testID="service-list"
      accessibilityRole="list"
      data={items}
      keyExtractor={keyOf}
      renderItem={renderItem}
      ItemSeparatorComponent={Sep}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      contentContainerStyle={s.scroll}
      initialNumToRender={10}
      maxToRenderPerBatch={10}
      windowSize={7}
      removeClippedSubviews
    />
  );

  const activity = tab === 'activity' ? (
    <ScrollView contentContainerStyle={[s.scroll, s.gap]}>
      <Text accessibilityRole="header" style={[s.title, { color: c.text }]}>Activity</Text>
      <Card c={c} style={s.pingCard}>
        <View style={{ flex: 1 }}>
          <Text style={[s.small, { color: c.sub }]}>Ping checks</Text>
          <Text testID="ping-count" style={[s.kpiValue, { color: c.text }]}>{pingCount}</Text>
        </View>
        <Pressable testID="btn-ping-check" accessibilityRole="button" accessibilityLabel="Ping Check" onPress={ping} style={[s.refresh, { backgroundColor: c.accent }]}>
          <Text style={[s.refreshText, { color: c.accentText }]}>Ping Check</Text>
        </Pressable>
      </Card>
      <Text style={[s.section, { color: c.sub }]}>SESSION LOG · {log.length}</Text>
      <Card c={c} style={{ padding: 0 }}>
        <View testID="activity-log" accessibilityRole="list">
          {log.length === 0 ? <Text style={[s.small, { color: c.sub, padding: 16 }]}>No actions yet this session.</Text> : null}
          {log.map((e, idx) => <LogRow key={e.seq} seq={e.seq} msg={e.msg} first={idx === 0} c={c} />)}
        </View>
      </Card>
    </ScrollView>
  ) : null;

  const settings = tab === 'settings' ? (
    <ScrollView contentContainerStyle={[s.scroll, s.gap]}>
      <Text accessibilityRole="header" style={[s.title, { color: c.text }]}>Settings</Text>
      <Text style={[s.section, { color: c.sub }]}>APPEARANCE</Text>
      <Card c={c} style={{ paddingVertical: 4 }}>
        <SwitchRow id="toggle-theme" label="Dark Mode" hint={theme === 'dark' ? 'Dark theme active' : 'Light theme active'} on={theme === 'dark'} c={c} onPress={toggleTheme} />
        <View style={[s.divider, { backgroundColor: c.border }]} />
        <SwitchRow id="toggle-density" label="Compact Rows" hint={density === 'compact' ? 'Compact density' : 'Comfortable density'} on={density === 'compact'} c={c} onPress={toggleDensity} />
      </Card>
      <Text style={[s.section, { color: c.sub }]}>DEFAULT REGION</Text>
      <Card c={c}>
        <View testID="select-default-region" accessibilityRole="radiogroup" style={s.chips}>
          {REGIONS.map((r) => <Chip key={r} id={`select-default-region-${r}`} value={r} active={defaultRegion === r} c={c} onSelect={chooseDefaultRegion} />)}
        </View>
      </Card>
      <Text style={[s.section, { color: c.sub }]}>ABOUT / BUILD INFO</Text>
      <Card c={c} style={{ gap: 12 }}>
        <View><Text style={[s.small, { color: c.sub }]}>AppBench Season</Text><Text testID="about-season" style={[s.rowTitle, { color: c.text }]}>{data?.seasonId ?? (loading ? 'Loading…' : 'Unavailable')}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Fixture URL</Text><Text testID="about-fixture-url" style={[s.body, { color: c.text }]}>{BASE_URL}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Data generated</Text><Text style={[s.body, { color: c.text }]}>{fmtTs(data?.generatedAt)}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Version</Text><Text style={[s.body, { color: c.text }]}>PocketLaunch 1.0.0 · spec 1.0.0</Text></View>
      </Card>
    </ScrollView>
  ) : null;

  return (
    <SafeAreaView testID="app-root" style={[s.root, { backgroundColor: c.bg }]}>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <View style={s.root}>{tab === 'overview' ? overview : tab === 'activity' ? activity : settings}</View>
      <View accessibilityRole="tablist" style={[s.tabBar, { backgroundColor: c.tabBar, borderColor: c.border }]}>
        {TABS.map((t) => <TabButton key={t.id} t={t} active={tab === t.id} c={c} onSelect={switchTab} />)}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 32, width: '100%', maxWidth: 760, alignSelf: 'center' },
  gap: { gap: 12 },
  headerWrap: { gap: 12, marginBottom: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  title: { fontSize: 30, fontWeight: '800', letterSpacing: -0.5 },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1, marginTop: 8 },
  small: { fontSize: 13 },
  body: { fontSize: 15 },
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  kpis: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  kpi: { flex: 1, minWidth: 96, gap: 2 },
  dot: { width: 10, height: 10, borderRadius: 5, marginBottom: 6 },
  kpiValue: { fontSize: 30, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  refresh: { minHeight: 44, minWidth: 104, paddingHorizontal: 16, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  refreshText: { fontSize: 15, fontWeight: '700' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  rowTitle: { fontSize: 16, fontWeight: '700' },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700', textTransform: 'capitalize' },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  metric: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pingCard: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  logRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'flex-start' },
  logSeq: { fontSize: 13, fontWeight: '700', minWidth: 32, fontVariant: ['tabular-nums'] },
  settingRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  divider: { height: StyleSheet.hairlineWidth },
  track: { width: 52, height: 32, borderRadius: 16, padding: 3, borderWidth: 1, justifyContent: 'center' },
  thumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 2, shadowOffset: { width: 0, height: 1 } },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingVertical: 6 },
  tabGlyph: { fontSize: 18 },
  tabLabel: { fontSize: 12, marginTop: 2 },
});
