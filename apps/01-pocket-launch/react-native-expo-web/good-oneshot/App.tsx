import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

// ---------- Config ----------
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
const BASE_URL = (params?.get('fixtureBaseUrl') || 'http://127.0.0.1:4747').replace(/\/$/, '');
const NONCE = params?.get('runNonce') || 'dev-local';
const REGIONS = ['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'] as const;
const PREFS_KEY = 'pocketlaunch.prefs.v1';

type ThemeName = 'light' | 'dark';
type Density = 'comfortable' | 'compact';
type Region = 'all' | (typeof REGIONS)[number];
type Tab = 'overview' | 'activity' | 'settings';
type State = 'operational' | 'degraded' | 'maintenance';
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface Payload { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[]; }
interface Prefs { theme: ThemeName; density: Density; defaultRegion: Region; }
interface LogEntry { seq: number; text: string; }

const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;

function loadPrefs(): Prefs {
  const fallback: Prefs = { theme: 'light', density: 'comfortable', defaultRegion: 'all' };
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw);
    return {
      theme: p.theme === 'dark' ? 'dark' : 'light',
      density: p.density === 'compact' ? 'compact' : 'comfortable',
      defaultRegion: p.defaultRegion === 'all' || REGIONS.includes(p.defaultRegion) ? p.defaultRegion : 'all',
    };
  } catch {
    return fallback;
  }
}

function savePrefs(p: Prefs) {
  try { storage?.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

const fmtTime = (iso?: string) => (iso ? iso.replace('T', ' ').replace(/\.\d+/, '').replace('Z', ' UTC') : '—');

// ---------- Theme ----------
const THEMES = {
  light: {
    bg: '#F4F6FA', card: '#FFFFFF', text: '#0F172A', muted: '#475569', border: '#E2E8F0',
    accent: '#4338CA', onAccent: '#FFFFFF', chip: '#EEF0F6', danger: '#B91C1C',
    pill: {
      operational: { bg: '#DCFCE7', fg: '#166534' },
      degraded: { bg: '#FEF3C7', fg: '#92400E' },
      maintenance: { bg: '#DBEAFE', fg: '#1E40AF' },
    },
  },
  dark: {
    bg: '#0B1120', card: '#151E2E', text: '#F1F5F9', muted: '#A5B4C8', border: '#263247',
    accent: '#A5B4FC', onAccent: '#0B1120', chip: '#1E293B', danger: '#FCA5A5',
    pill: {
      operational: { bg: '#14532D', fg: '#BBF7D0' },
      degraded: { bg: '#78350F', fg: '#FDE68A' },
      maintenance: { bg: '#1E3A8A', fg: '#BFDBFE' },
    },
  },
};
type Theme = typeof THEMES.light;

// ---------- App ----------
export default function App() {
  const initial = useRef(loadPrefs()).current;
  const [prefs, setPrefs] = useState<Prefs>(initial);
  const [tab, setTab] = useState<Tab>('overview');
  const [filter, setFilter] = useState<Region>(initial.defaultRegion);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);
  const seq = useRef(0);
  const t = THEMES[prefs.theme];

  const addLog = useCallback((text: string) => {
    seq.current += 1;
    const entry = { seq: seq.current, text };
    setLog((l) => [entry, ...l].slice(0, 200));
  }, []);

  const updatePrefs = useCallback((patch: Partial<Prefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  const load = useCallback(async (manual: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': NONCE } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Payload;
      setData(json);
      if (manual) addLog(`Manual refresh completed (${json.items?.length ?? 0} services, generated ${fmtTime(json.generatedAt)})`);
    } catch (e: any) {
      setError(e?.message || 'Network error');
      if (manual) addLog('Manual refresh failed');
    } finally {
      setLoading(false);
    }
  }, [addLog]);

  useEffect(() => { load(false); }, [load]);

  const switchTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    addLog(`Switched to ${next[0].toUpperCase() + next.slice(1)} tab`);
  };

  const changeFilter = (r: Region) => {
    if (r === filter) return;
    setFilter(r);
    addLog(`Region filter set to ${r === 'all' ? 'All' : r}`);
  };

  const toggleTheme = () => {
    const next: ThemeName = prefs.theme === 'dark' ? 'light' : 'dark';
    updatePrefs({ theme: next });
    addLog(`Theme changed to ${next === 'dark' ? 'Dark' : 'Light'}`);
  };

  const toggleDensity = () => {
    const next: Density = prefs.density === 'compact' ? 'comfortable' : 'compact';
    updatePrefs({ density: next });
    addLog(`Density changed to ${next === 'compact' ? 'Compact' : 'Comfortable'}`);
  };

  const setDefaultRegion = (r: Region) => {
    if (r === prefs.defaultRegion) return;
    updatePrefs({ defaultRegion: r });
    setFilter(r);
    addLog(`Default region set to ${r === 'all' ? 'All' : r}`);
  };

  const ping = () => {
    setPings((n) => n + 1);
    addLog(`Ping check #${pings + 1} executed`);
  };

  const visible = useMemo(
    () => (data?.items ?? []).filter((i) => filter === 'all' || i.region === filter),
    [data, filter],
  );

  return (
    <SafeAreaView style={[s.flex, { backgroundColor: t.bg }]}>
      <View testID="app-root" style={[s.flex, { backgroundColor: t.bg }]}>
        <View style={[s.header, { backgroundColor: t.card, borderBottomColor: t.border }]}>
          <View style={s.headerInner}>
            <View style={s.brandRow}>
              <View style={[s.logo, { backgroundColor: t.accent }]}>
                <Text style={[s.logoText, { color: t.onAccent }]}>PL</Text>
              </View>
              <View style={s.flexShrink}>
                <Text accessibilityRole="header" style={[s.title, { color: t.text }]}>PocketLaunch</Text>
                <Text style={[s.small, { color: t.muted }]}>Service status at a glance</Text>
              </View>
            </View>
            <View accessibilityRole="tablist" style={[s.segment, { backgroundColor: t.chip }]}>
              {(['overview', 'activity', 'settings'] as Tab[]).map((k) => {
                const active = tab === k;
                return (
                  <Pressable
                    key={k}
                    testID={`tab-${k}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    aria-selected={active}
                    onPress={() => switchTab(k)}
                    style={[s.segBtn, active && { backgroundColor: t.accent }]}
                  >
                    <Text style={[s.segText, { color: active ? t.onAccent : t.text }]}>
                      {k[0].toUpperCase() + k.slice(1)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>

        <ScrollView style={s.flex} contentContainerStyle={s.scroll}>
          <View style={s.container}>
            {tab === 'overview' && (
              <Overview
                t={t} data={data} loading={loading} error={error} items={visible}
                filter={filter} onFilter={changeFilter} onRefresh={() => load(true)} density={prefs.density}
              />
            )}
            {tab === 'activity' && <Activity t={t} pings={pings} log={log} onPing={ping} />}
            {tab === 'settings' && (
              <Settings
                t={t} prefs={prefs} seasonId={data?.seasonId} generatedAt={data?.generatedAt}
                onTheme={toggleTheme} onDensity={toggleDensity} onRegion={setDefaultRegion}
              />
            )}
          </View>
        </ScrollView>
      </View>
      <StatusBar style={prefs.theme === 'dark' ? 'light' : 'dark'} />
    </SafeAreaView>
  );
}

// ---------- Overview ----------
function Overview(p: {
  t: Theme; data: Payload | null; loading: boolean; error: string | null; items: Item[];
  filter: Region; onFilter: (r: Region) => void; onRefresh: () => void; density: Density;
}) {
  const { t, data } = p;
  const pad = p.density === 'compact' ? 8 : 18;
  const kpis: { key: State; label: string }[] = [
    { key: 'operational', label: 'Operational' },
    { key: 'degraded', label: 'Degraded' },
    { key: 'maintenance', label: 'Maintenance' },
  ];
  return (
    <View>
      <View style={s.rowBetween}>
        <View style={s.flexShrink}>
          <Text style={[s.h2, { color: t.text }]}>Overview</Text>
          <Text style={[s.small, { color: t.muted }]}>Generated {fmtTime(data?.generatedAt)}</Text>
        </View>
        <Pressable
          testID="btn-refresh"
          accessibilityRole="button"
          accessibilityLabel="Refresh status"
          accessibilityState={{ busy: p.loading }}
          onPress={p.onRefresh}
          disabled={p.loading}
          style={({ pressed }) => [s.btn, { backgroundColor: t.accent, opacity: pressed ? 0.8 : 1 }]}
        >
          {p.loading && <ActivityIndicator size="small" color={t.onAccent} style={s.mr8} />}
          <Text style={[s.btnText, { color: t.onAccent }]}>{p.loading ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      </View>

      <View style={s.kpiRow}>
        {kpis.map((k) => (
          <View key={k.key} style={[s.card, s.kpi, { backgroundColor: t.card, borderColor: t.border }]}>
            <View style={[s.dot, { backgroundColor: t.pill[k.key].fg }]} />
            <Text style={[s.small, { color: t.muted }]}>{k.label}</Text>
            <Text testID={`kpi-${k.key}`} style={[s.kpiValue, { color: t.text }]}>
              {data ? String(data.summary?.[k.key] ?? 0) : '–'}
            </Text>
          </View>
        ))}
      </View>

      <Text style={[s.label, { color: t.muted }]}>REGION</Text>
      <View style={s.chips}>
        {(['all', ...REGIONS] as Region[]).map((r) => (
          <Chip key={r} t={t} testID={`filter-region-${r}`} label={r === 'all' ? 'All' : r}
            active={p.filter === r} onPress={() => p.onFilter(r)} />
        ))}
      </View>

      {p.error && (
        <View style={[s.card, { backgroundColor: t.card, borderColor: t.danger }]}>
          <Text style={[s.body, { color: t.danger }]}>Couldn't load status: {p.error}. Tap Refresh to retry.</Text>
        </View>
      )}

      <View testID="service-list" accessibilityRole="list" style={s.list}>
        {!data && p.loading && (
          <View style={s.center}><ActivityIndicator color={t.accent} /><Text style={[s.small, { color: t.muted }]}>Loading services…</Text></View>
        )}
        {data && p.items.length === 0 && (
          <Text style={[s.body, s.center, { color: t.muted }]}>No services in this region.</Text>
        )}
        {p.items.map((i) => {
          const pill = t.pill[i.state] ?? t.pill.maintenance;
          return (
            <View key={i.id} testID={`service-row-${i.id}`} accessibilityRole="listitem"
              style={[s.card, s.rowItem, { padding: pad, backgroundColor: t.card, borderColor: t.border }]}>
              <View style={s.rowMain}>
                <Text style={[s.service, { color: t.text }]}>{i.service}</Text>
                <View style={s.badgeRow}>
                  <View style={[s.badge, { backgroundColor: t.chip, borderColor: t.border }]}>
                    <Text style={[s.badgeText, { color: t.text }]}>{i.region}</Text>
                  </View>
                  <Text style={[s.small, { color: t.muted }]}>Updated {fmtTime(i.updatedAt)}</Text>
                </View>
              </View>
              <View style={s.rowMeta}>
                <View style={[s.pill, { backgroundColor: pill.bg }]}>
                  <Text style={[s.pillText, { color: pill.fg }]}>{i.state}</Text>
                </View>
                <Text style={[s.metric, { color: t.text }]}>{i.latencyMs} ms</Text>
                <Text style={[s.metric, { color: t.muted }]}>{i.uptimePct}%</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

// ---------- Activity ----------
function Activity(p: { t: Theme; pings: number; log: LogEntry[]; onPing: () => void }) {
  const { t } = p;
  return (
    <View>
      <Text style={[s.h2, { color: t.text }]}>Activity</Text>
      <View style={[s.card, s.rowBetween, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={s.flexShrink}>
          <Text style={[s.small, { color: t.muted }]}>Ping checks</Text>
          <Text testID="ping-count" style={[s.kpiValue, { color: t.text }]}>{String(p.pings)}</Text>
        </View>
        <Pressable testID="btn-ping-check" accessibilityRole="button" accessibilityLabel="Ping Check" onPress={p.onPing}
          style={({ pressed }) => [s.btn, { backgroundColor: t.accent, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.btnText, { color: t.onAccent }]}>Ping Check</Text>
        </Pressable>
      </View>
      <Text style={[s.label, { color: t.muted }]}>SESSION LOG</Text>
      <View testID="activity-log" accessibilityRole="list" style={[s.card, { backgroundColor: t.card, borderColor: t.border, padding: 0 }]}>
        {p.log.length === 0 ? (
          <Text style={[s.body, { color: t.muted, padding: 16 }]}>No interactions yet. Switch tabs, filter, or run a ping check.</Text>
        ) : (
          p.log.map((e, idx) => (
            <View key={e.seq} testID={`log-entry-${e.seq}`} accessibilityRole="listitem"
              style={[s.logRow, idx > 0 && { borderTopWidth: 1, borderTopColor: t.border }]}>
              <Text style={[s.logSeq, { color: t.accent }]}>#{e.seq}</Text>
              <Text style={[s.body, s.flexShrink, { color: t.text }]}>{e.text}</Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

// ---------- Settings ----------
function Settings(p: {
  t: Theme; prefs: Prefs; seasonId?: string; generatedAt?: string;
  onTheme: () => void; onDensity: () => void; onRegion: (r: Region) => void;
}) {
  const { t, prefs } = p;
  return (
    <View>
      <Text style={[s.h2, { color: t.text }]}>Settings</Text>
      <View style={[s.card, { backgroundColor: t.card, borderColor: t.border, paddingVertical: 4 }]}>
        <ToggleRow t={t} testID="toggle-theme" title="Dark theme"
          subtitle={prefs.theme === 'dark' ? 'Dark' : 'Light'} on={prefs.theme === 'dark'} onPress={p.onTheme} />
        <View style={[s.divider, { backgroundColor: t.border }]} />
        <ToggleRow t={t} testID="toggle-density" title="Compact density"
          subtitle={prefs.density === 'compact' ? 'Compact' : 'Comfortable'} on={prefs.density === 'compact'} onPress={p.onDensity} />
      </View>

      <Text style={[s.label, { color: t.muted }]}>DEFAULT REGION</Text>
      <View testID="select-default-region" accessibilityRole="radiogroup" style={s.chips}>
        {(['all', ...REGIONS] as Region[]).map((r) => (
          <Chip key={r} t={t} testID={`default-region-${r}`} label={r === 'all' ? 'All' : r}
            active={prefs.defaultRegion === r} onPress={() => p.onRegion(r)} role="radio" />
        ))}
      </View>

      <Text style={[s.label, { color: t.muted }]}>ABOUT / BUILD INFO</Text>
      <View style={[s.card, { backgroundColor: t.card, borderColor: t.border }]}>
        <InfoRow t={t} label="AppBench Season" value={p.seasonId ?? 'Loading…'} testID="about-season" />
        <InfoRow t={t} label="Fixture URL" value={BASE_URL} testID="about-fixture-url" />
        <InfoRow t={t} label="Data generated" value={fmtTime(p.generatedAt)} />
        <InfoRow t={t} label="Spec version" value="1.0.0" />
      </View>
    </View>
  );
}

// ---------- Shared ----------
function Chip(p: { t: Theme; testID: string; label: string; active: boolean; onPress: () => void; role?: 'button' | 'radio' }) {
  const { t } = p;
  return (
    <Pressable testID={p.testID} accessibilityRole={p.role ?? 'button'}
      accessibilityState={{ selected: p.active, checked: p.role === 'radio' ? p.active : undefined }}
      onPress={p.onPress}
      style={[s.chip, { backgroundColor: p.active ? t.accent : t.chip, borderColor: p.active ? t.accent : t.border }]}>
      <Text style={[s.chipText, { color: p.active ? t.onAccent : t.text }]}>{p.label}</Text>
    </Pressable>
  );
}

function ToggleRow(p: { t: Theme; testID: string; title: string; subtitle: string; on: boolean; onPress: () => void }) {
  const { t } = p;
  return (
    <Pressable testID={p.testID} accessibilityRole="switch" accessibilityLabel={p.title}
      accessibilityState={{ checked: p.on }} aria-checked={p.on} onPress={p.onPress} style={s.toggleRow}>
      <View style={s.flexShrink}>
        <Text style={[s.body, s.bold, { color: t.text }]}>{p.title}</Text>
        <Text style={[s.small, { color: t.muted }]}>{p.subtitle}</Text>
      </View>
      <View style={[s.track, { backgroundColor: p.on ? t.accent : t.border }]}>
        <View style={[s.thumb, { backgroundColor: p.on ? t.onAccent : '#FFFFFF', alignSelf: p.on ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

function InfoRow(p: { t: Theme; label: string; value: string; testID?: string }) {
  return (
    <View style={s.infoRow}>
      <Text style={[s.small, { color: p.t.muted }]}>{p.label}</Text>
      <Text testID={p.testID} selectable style={[s.body, s.bold, s.flexShrink, { color: p.t.text }]}>{p.value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  header: { borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  headerInner: { width: '100%', maxWidth: 960, alignSelf: 'center', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  logo: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  logoText: { fontWeight: '800', fontSize: 15 },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 4, gap: 4, flexWrap: 'wrap' },
  segBtn: { minHeight: 44, minWidth: 92, paddingHorizontal: 14, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 15, fontWeight: '600' },
  scroll: { padding: 16, paddingBottom: 40 },
  container: { width: '100%', maxWidth: 960, alignSelf: 'center' },
  h2: { fontSize: 26, fontWeight: '800', marginBottom: 4 },
  body: { fontSize: 15, lineHeight: 21 },
  bold: { fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 18 },
  label: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, marginTop: 22, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  btn: { minHeight: 44, paddingHorizontal: 18, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 15, fontWeight: '700' },
  mr8: { marginRight: 8 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, marginTop: 12 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  kpi: { flexGrow: 1, flexBasis: 160, minWidth: 140 },
  dot: { width: 10, height: 10, borderRadius: 5, marginBottom: 8 },
  kpiValue: { fontSize: 34, fontWeight: '800', marginTop: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  list: { marginTop: 4 },
  center: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  rowItem: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 10 },
  rowMain: { flexGrow: 1, flexShrink: 1, flexBasis: 220, gap: 6 },
  service: { fontSize: 17, fontWeight: '700' },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  badge: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  rowMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  pill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  pillText: { fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  metric: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  logRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'flex-start' },
  logSeq: { fontSize: 14, fontWeight: '700', minWidth: 36 },
  toggleRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
  track: { width: 52, height: 30, borderRadius: 15, padding: 3, justifyContent: 'center' },
  thumb: { width: 24, height: 24, borderRadius: 12 },
  divider: { height: 1 },
  infoRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingVertical: 8 },
});
