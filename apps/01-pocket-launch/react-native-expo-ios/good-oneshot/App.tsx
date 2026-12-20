import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

type State = 'operational' | 'degraded' | 'maintenance';
type Item = { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[] };
type Tab = 'overview' | 'activity' | 'settings';
type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

const REGIONS = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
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

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [theme, setTheme] = useState<Theme>(() => (store.get('pl.theme') === 'dark' ? 'dark' : 'light'));
  const [density, setDensity] = useState<Density>(() => (store.get('pl.density') === 'compact' ? 'compact' : 'comfortable'));
  const [defaultRegion, setDefaultRegion] = useState<string>(() => {
    const r = store.get('pl.region');
    return r && REGIONS.includes(r) ? r : 'all';
  });
  const [region, setRegion] = useState<string>(defaultRegion);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pingCount, setPingCount] = useState(0);
  const [log, setLog] = useState<{ seq: number; msg: string }[]>([]);
  const seq = useRef(0);

  const c = PALETTE[theme];
  const addLog = useCallback((msg: string) => {
    seq.current += 1;
    const entry = { seq: seq.current, msg };
    setLog((l) => [entry, ...l].slice(0, 200));
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': RUN_NONCE } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as Payload);
    } catch (e: any) {
      setError(e?.message || 'Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const switchTab = (t: Tab) => {
    if (t === tab) return;
    setTab(t);
    addLog(`Switched to ${t[0].toUpperCase() + t.slice(1)} tab`);
  };
  const chooseRegion = (r: string) => {
    if (r === region) return;
    setRegion(r);
    addLog(`Region filter → ${regionLabel(r)}`);
  };
  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    store.set('pl.theme', next);
    addLog(`Theme → ${next}`);
  };
  const toggleDensity = () => {
    const next: Density = density === 'compact' ? 'comfortable' : 'compact';
    setDensity(next);
    store.set('pl.density', next);
    addLog(`Density → ${next}`);
  };
  const chooseDefaultRegion = (r: string) => {
    setDefaultRegion(r);
    store.set('pl.region', r);
    setRegion(r);
    addLog(`Default region → ${regionLabel(r)}`);
  };
  const refresh = () => {
    addLog('Manual refresh');
    load();
  };
  const ping = () => {
    setPingCount((n) => {
      const next = n + 1;
      addLog(`Ping check #${next}`);
      return next;
    });
  };

  const items = (data?.items ?? []).filter((i) => region === 'all' || i.region === region);
  const pad = density === 'compact' ? 8 : 18;

  const Card = ({ children, style }: { children: React.ReactNode; style?: any }) => (
    <View style={[s.card, { backgroundColor: c.card, borderColor: c.border }, style]}>{children}</View>
  );

  const SwitchRow = ({ id, label, hint, on, onPress }: { id: string; label: string; hint: string; on: boolean; onPress: () => void }) => (
    <Pressable testID={id} accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onPress} style={s.settingRow}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={[s.rowTitle, { color: c.text }]}>{label}</Text>
        <Text style={[s.small, { color: c.sub }]}>{hint}</Text>
      </View>
      <View style={[s.track, { backgroundColor: on ? c.accent : c.chip, borderColor: c.border }]}>
        <View style={[s.thumb, { alignSelf: on ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );

  const Chip = ({ id, label, active, onPress }: { id: string; label: string; active: boolean; onPress: () => void }) => (
    <Pressable testID={id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress}
      style={[s.chip, { backgroundColor: active ? c.accent : c.chip, borderColor: active ? c.accent : c.border }]}>
      <Text style={[s.chipText, { color: active ? c.accentText : c.text }]}>{label}</Text>
    </Pressable>
  );

  const overview = (
    <ScrollView contentContainerStyle={s.scroll}>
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
        <Card style={{ borderColor: '#DC2626' }}>
          <Text style={[s.rowTitle, { color: theme === 'dark' ? '#FCA5A5' : '#B91C1C' }]}>Could not load status: {error}</Text>
        </Card>
      ) : null}
      <View style={s.kpis}>
        {(['operational', 'degraded', 'maintenance'] as State[]).map((k) => (
          <Card key={k} style={s.kpi}>
            <View style={[s.dot, { backgroundColor: PILL[theme][k][theme === 'dark' ? 1 : 1] }]} />
            <Text testID={`kpi-${k}`} style={[s.kpiValue, { color: c.text }]}>{data ? data.summary[k] : '–'}</Text>
            <Text style={[s.small, { color: c.sub }]} numberOfLines={1} adjustsFontSizeToFit>{k[0].toUpperCase() + k.slice(1)}</Text>
          </Card>
        ))}
      </View>
      <Text style={[s.section, { color: c.sub }]}>REGION</Text>
      <View style={s.chips}>
        {REGIONS.map((r) => <Chip key={r} id={`filter-region-${r}`} label={regionLabel(r)} active={region === r} onPress={() => chooseRegion(r)} />)}
      </View>
      <Text style={[s.section, { color: c.sub }]}>SERVICES · {items.length}</Text>
      <View testID="service-list" accessibilityRole="list" style={{ gap: density === 'compact' ? 6 : 12 }}>
        {items.map((i) => {
          const [pb, pf] = PILL[theme][i.state] ?? PILL[theme].maintenance;
          return (
            <View key={i.id} testID={`service-row-${i.id}`} style={[s.card, { backgroundColor: c.card, borderColor: c.border, padding: pad }]}>
              <View style={s.rowTop}>
                <Text style={[s.rowTitle, { color: c.text, flex: 1 }]}>{i.service}</Text>
                <View style={[s.pill, { backgroundColor: pb }]}><Text style={[s.pillText, { color: pf }]}>{i.state}</Text></View>
              </View>
              <View style={[s.rowMeta, { marginTop: density === 'compact' ? 4 : 10 }]}>
                <View style={[s.badge, { backgroundColor: c.chip }]}><Text style={[s.badgeText, { color: c.text }]}>{i.region}</Text></View>
                <Text style={[s.metric, { color: c.text }]}>{i.latencyMs} ms</Text>
                <Text style={[s.metric, { color: c.text }]}>{i.uptimePct}%</Text>
              </View>
              {density === 'comfortable' ? <Text style={[s.small, { color: c.sub, marginTop: 8 }]}>Updated {fmtTs(i.updatedAt)}</Text> : null}
            </View>
          );
        })}
        {data && items.length === 0 ? <Text style={[s.small, { color: c.sub }]}>No services in this region.</Text> : null}
        {!data && loading ? <ActivityIndicator color={c.accent} /> : null}
      </View>
    </ScrollView>
  );

  const activity = (
    <ScrollView contentContainerStyle={s.scroll}>
      <Text accessibilityRole="header" style={[s.title, { color: c.text }]}>Activity</Text>
      <Card style={s.pingCard}>
        <View style={{ flex: 1 }}>
          <Text style={[s.small, { color: c.sub }]}>Ping checks</Text>
          <Text testID="ping-count" style={[s.kpiValue, { color: c.text }]}>{pingCount}</Text>
        </View>
        <Pressable testID="btn-ping-check" accessibilityRole="button" accessibilityLabel="Ping Check" onPress={ping} style={[s.refresh, { backgroundColor: c.accent }]}>
          <Text style={[s.refreshText, { color: c.accentText }]}>Ping Check</Text>
        </Pressable>
      </Card>
      <Text style={[s.section, { color: c.sub }]}>SESSION LOG · {log.length}</Text>
      <Card style={{ padding: 0 }}>
        <View testID="activity-log" accessibilityRole="list">
          {log.length === 0 ? <Text style={[s.small, { color: c.sub, padding: 16 }]}>No actions yet this session.</Text> : null}
          {log.map((e, idx) => (
            <View key={e.seq} testID={`activity-entry-${e.seq}`} style={[s.logRow, { borderTopWidth: idx ? StyleSheet.hairlineWidth : 0, borderColor: c.border }]}>
              <Text style={[s.logSeq, { color: c.sub }]}>#{e.seq}</Text>
              <Text style={[s.body, { color: c.text, flex: 1 }]}>{e.msg}</Text>
            </View>
          ))}
        </View>
      </Card>
    </ScrollView>
  );

  const settings = (
    <ScrollView contentContainerStyle={s.scroll}>
      <Text accessibilityRole="header" style={[s.title, { color: c.text }]}>Settings</Text>
      <Text style={[s.section, { color: c.sub }]}>APPEARANCE</Text>
      <Card style={{ paddingVertical: 4 }}>
        <SwitchRow id="toggle-theme" label="Dark Mode" hint={theme === 'dark' ? 'Dark theme active' : 'Light theme active'} on={theme === 'dark'} onPress={toggleTheme} />
        <View style={[s.divider, { backgroundColor: c.border }]} />
        <SwitchRow id="toggle-density" label="Compact Rows" hint={density === 'compact' ? 'Compact density' : 'Comfortable density'} on={density === 'compact'} onPress={toggleDensity} />
      </Card>
      <Text style={[s.section, { color: c.sub }]}>DEFAULT REGION</Text>
      <Card>
        <View testID="select-default-region" accessibilityRole="radiogroup" style={s.chips}>
          {REGIONS.map((r) => <Chip key={r} id={`select-default-region-${r}`} label={regionLabel(r)} active={defaultRegion === r} onPress={() => chooseDefaultRegion(r)} />)}
        </View>
      </Card>
      <Text style={[s.section, { color: c.sub }]}>ABOUT / BUILD INFO</Text>
      <Card style={{ gap: 12 }}>
        <View><Text style={[s.small, { color: c.sub }]}>AppBench Season</Text><Text testID="about-season" style={[s.rowTitle, { color: c.text }]}>{data?.seasonId ?? (loading ? 'Loading…' : 'Unavailable')}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Fixture URL</Text><Text testID="about-fixture-url" style={[s.body, { color: c.text }]}>{BASE_URL}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Data generated</Text><Text style={[s.body, { color: c.text }]}>{fmtTs(data?.generatedAt)}</Text></View>
        <View><Text style={[s.small, { color: c.sub }]}>Version</Text><Text style={[s.body, { color: c.text }]}>PocketLaunch 1.0.0 · spec 1.0.0</Text></View>
      </Card>
    </ScrollView>
  );

  const TABS: { id: Tab; label: string; glyph: string }[] = [
    { id: 'overview', label: 'Overview', glyph: '◉' },
    { id: 'activity', label: 'Activity', glyph: '≋' },
    { id: 'settings', label: 'Settings', glyph: '⚙' },
  ];

  return (
    <SafeAreaView testID="app-root" style={[s.root, { backgroundColor: c.bg }]}>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <View style={{ flex: 1 }}>{tab === 'overview' ? overview : tab === 'activity' ? activity : settings}</View>
      <View accessibilityRole="tablist" style={[s.tabBar, { backgroundColor: c.tabBar, borderColor: c.border }]}>
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <Pressable key={t.id} testID={`tab-${t.id}`} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: active }}
              onPress={() => switchTab(t.id)} style={s.tab}>
              <Text style={[s.tabGlyph, { color: active ? c.accent : c.sub }]}>{t.glyph}</Text>
              <Text style={[s.tabLabel, { color: active ? c.accent : c.sub, fontWeight: active ? '700' : '500' }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  scroll: { padding: 16, paddingBottom: 32, gap: 12, width: '100%', maxWidth: 760, alignSelf: 'center' },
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
