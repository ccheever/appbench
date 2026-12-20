import { root, useState, useEffect, useMemo } from '@lynx-js/react';

type State = 'operational' | 'degraded' | 'maintenance';
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface Payload { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[]; }
interface Settings { theme: 'light' | 'dark'; region: string; density: 'comfortable' | 'compact'; }
type Tab = 'overview' | 'activity' | 'settings';

const gp = (globalThis as any).lynx?.__globalProps ?? {};
const fixtureBaseUrl: string = gp.fixtureBaseUrl || 'http://127.0.0.1:4747';
const runNonce: string = gp.runNonce || 'dev-local';
const REGIONS = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
const KEY = 'pocketlaunch.settings.v1';
const DEFAULTS: Settings = { theme: 'light', region: 'all', density: 'comfortable' };

// ---------- Persistence (localStorage when available, IndexedDB fallback in workers) ----------
function lsGet(): string | null {
  try { if (typeof localStorage !== 'undefined') return localStorage.getItem(KEY); } catch {}
  return null;
}
function lsSet(v: string) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, v); } catch {}
}
function idbOpen(): Promise<any> {
  return new Promise((resolve, reject) => {
    try {
      const idb = (globalThis as any).indexedDB;
      if (!idb) return reject(new Error('no idb'));
      const req = idb.open('pocketlaunch', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  });
}
async function idbGet(): Promise<string | null> {
  try {
    const db = await idbOpen();
    return await new Promise((res) => {
      const r = db.transaction('kv', 'readonly').objectStore('kv').get(KEY);
      r.onsuccess = () => res(r.result ?? null);
      r.onerror = () => res(null);
    });
  } catch { return null; }
}
async function idbSet(v: string) {
  try { const db = await idbOpen(); db.transaction('kv', 'readwrite').objectStore('kv').put(v, KEY); } catch {}
}
function parseSettings(raw: string | null): Settings | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    return {
      theme: p.theme === 'dark' ? 'dark' : 'light',
      region: REGIONS.includes(p.region) ? p.region : 'all',
      density: p.density === 'compact' ? 'compact' : 'comfortable',
    };
  } catch { return null; }
}

// ---------- Theme ----------
const PALETTES = {
  light: {
    bg: '#F3F5F9', card: '#FFFFFF', border: '#DDE2EA', text: '#111827', sub: '#4B5563',
    accent: '#1D4ED8', accentText: '#FFFFFF', chip: '#E8ECF3', tabBg: '#E4E8EF',
    pill: {
      operational: { bg: '#DCFCE7', fg: '#14532D' },
      degraded: { bg: '#FEF3C7', fg: '#78350F' },
      maintenance: { bg: '#DBEAFE', fg: '#1E3A8A' },
    },
    error: '#B91C1C',
  },
  dark: {
    bg: '#0B1120', card: '#151E2E', border: '#2A3548', text: '#F1F5F9', sub: '#A8B3C4',
    accent: '#60A5FA', accentText: '#0B1120', chip: '#1F2A3C', tabBg: '#121A29',
    pill: {
      operational: { bg: '#14532D', fg: '#DCFCE7' },
      degraded: { bg: '#713F12', fg: '#FEF3C7' },
      maintenance: { bg: '#1E3A8A', fg: '#DBEAFE' },
    },
    error: '#FCA5A5',
  },
};
type Pal = typeof PALETTES.light;

function fmtTs(ts?: string) {
  if (!ts) return '—';
  return ts.replace('T', ' ').replace(/:\d\d(\.\d+)?Z$/, ' UTC').replace(/Z$/, ' UTC');
}

function App() {
  const [settings, setSettings] = useState<Settings>(() => parseSettings(lsGet()) ?? DEFAULTS);
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [filter, setFilter] = useState<string>(settings.region);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<string[]>(['Session started']);

  const p: Pal = PALETTES[settings.theme];
  const compact = settings.density === 'compact';
  const addLog = (m: string) => setLog((l) => [...l, m]);

  const load = () => {
    setLoading(true);
    setError(null);
    fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': runNonce } })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j: Payload) => setData(j))
      .catch((e) => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    if (lsGet()) { setHydrated(true); return; }
    idbGet().then((raw) => {
      const s = parseSettings(raw);
      if (s) { setSettings(s); setFilter(s.region); }
      setHydrated(true);
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const v = JSON.stringify(settings);
    lsSet(v);
    idbSet(v);
  }, [settings, hydrated]);

  const items = useMemo(() => {
    const all = data?.items ?? [];
    return filter === 'all' ? all : all.filter((i) => i.region === filter);
  }, [data, filter]);

  const goTab = (t: Tab) => { if (t !== tab) { setTab(t); addLog(`Switched to ${t} tab`); } };
  const pickFilter = (r: string) => { if (r !== filter) { setFilter(r); addLog(`Filter set to ${r === 'all' ? 'All' : r}`); } };
  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    setSettings((s) => ({ ...s, theme: next }));
    addLog(`Theme changed to ${next}`);
  };
  const toggleDensity = () => {
    const next = compact ? 'comfortable' : 'compact';
    setSettings((s) => ({ ...s, density: next }));
    addLog(`Density changed to ${next}`);
  };
  const pickDefault = (r: string) => {
    setSettings((s) => ({ ...s, region: r }));
    setFilter(r);
    addLog(`Default region set to ${r === 'all' ? 'All' : r}`);
  };
  const refresh = () => { addLog('Manual refresh'); load(); };
  const ping = () => { setPings((n) => n + 1); addLog(`Ping check #${pings + 1}`); };

  const card = { backgroundColor: p.card, borderRadius: '14px', borderWidth: '1px', borderStyle: 'solid', borderColor: p.border };
  const btn = (primary: boolean) => ({
    display: 'flex', flexDirection: 'row' as const, alignItems: 'center', justifyContent: 'center',
    minHeight: '44px', paddingLeft: '18px', paddingRight: '18px', borderRadius: '10px',
    backgroundColor: primary ? p.accent : p.chip,
  });
  const T = (props: { s?: any; c?: string; tid?: string; children: any }) => (
    <text data-testid={props.tid} style={{ color: props.c ?? p.text, fontSize: '15px', ...props.s }}>{props.children}</text>
  );
  const Chip = (r: string, active: boolean, onTap: () => void, tid: string) => (
    <view key={r} data-testid={tid} accessibility-element accessibility-label={r} bindtap={onTap}
      style={{ ...btn(active), minHeight: '44px', paddingLeft: '14px', paddingRight: '14px', borderRadius: '22px', marginRight: '8px', marginBottom: '8px' }}>
      <T c={active ? p.accentText : p.text} s={{ fontSize: '14px', fontWeight: '600' }}>{r === 'all' ? 'All' : r}</T>
    </view>
  );
  const Section = (title: string, children: any) => (
    <view style={{ ...card, padding: '16px', marginBottom: '14px', display: 'flex', flexDirection: 'column' }}>
      <T s={{ fontSize: '13px', fontWeight: '700', marginBottom: '10px', letterSpacing: '0.5px' }} c={p.sub}>{title.toUpperCase()}</T>
      {children}
    </view>
  );

  const kpis: { key: State; label: string }[] = [
    { key: 'operational', label: 'Operational' },
    { key: 'degraded', label: 'Degraded' },
    { key: 'maintenance', label: 'Maintenance' },
  ];

  const overview = (
    <view style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: '0px' }}>
      <view style={{ display: 'flex', flexDirection: 'row', marginBottom: '14px' }}>
        {kpis.map((k, i) => (
          <view key={k.key} style={{ ...card, flex: 1, padding: '14px', marginLeft: i ? '10px' : '0px', display: 'flex', flexDirection: 'column' }}>
            <T tid={`kpi-${k.key}`} s={{ fontSize: '28px', fontWeight: '800' }}>{data ? String(data.summary[k.key]) : '–'}</T>
            <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '4px' }}>
              <view style={{ width: '8px', height: '8px', borderRadius: '4px', marginRight: '6px', backgroundColor: p.pill[k.key].bg, borderWidth: '1px', borderStyle: 'solid', borderColor: p.pill[k.key].fg }} />
              <T c={p.sub} s={{ fontSize: '13px' }}>{k.label}</T>
            </view>
          </view>
        ))}
      </view>
      <view style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap' }}>
        {REGIONS.map((r) => Chip(r, filter === r, () => pickFilter(r), `filter-region-${r}`))}
      </view>
      <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: '6px', marginBottom: '10px' }}>
        <view style={{ display: 'flex', flexDirection: 'column', flexShrink: 1 }}>
          <T s={{ fontWeight: '700' }}>{`${items.length} services`}</T>
          <T c={p.sub} s={{ fontSize: '12px' }}>{`Generated ${fmtTs(data?.generatedAt)}`}</T>
        </view>
        <view data-testid="btn-refresh" accessibility-element accessibility-label="Refresh" bindtap={refresh} style={btn(true)}>
          <T c={p.accentText} s={{ fontWeight: '700' }}>{loading ? 'Refreshing…' : 'Refresh'}</T>
        </view>
      </view>
      {loading && <T tid="loading-indicator" c={p.accent} s={{ marginBottom: '8px', fontWeight: '600' }}>Loading live status…</T>}
      {error && <T tid="error-state" c={p.error} s={{ marginBottom: '8px' }}>{`Could not load status: ${error}`}</T>}
      <scroll-view data-testid="service-list" scroll-y style={{ flex: 1, minHeight: '0px', height: '100%' }}>
        {items.map((it) => (
          <view key={it.id} data-testid={`service-row-${it.id}`}
            style={{ ...card, padding: compact ? '8px 12px' : '18px 16px', marginBottom: compact ? '6px' : '12px', display: 'flex', flexDirection: 'column' }}>
            <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T s={{ fontSize: '16px', fontWeight: '700', flexShrink: 1, marginRight: '8px' }}>{it.service}</T>
              <view style={{ paddingLeft: '10px', paddingRight: '10px', paddingTop: '3px', paddingBottom: '3px', borderRadius: '12px', backgroundColor: p.pill[it.state]?.bg ?? p.chip }}>
                <T c={p.pill[it.state]?.fg ?? p.text} s={{ fontSize: '12px', fontWeight: '700' }}>{it.state}</T>
              </view>
            </view>
            <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: compact ? '4px' : '10px' }}>
              <view style={{ paddingLeft: '8px', paddingRight: '8px', paddingTop: '2px', paddingBottom: '2px', borderRadius: '6px', backgroundColor: p.chip, marginRight: '12px' }}>
                <T c={p.sub} s={{ fontSize: '12px', fontWeight: '600' }}>{it.region}</T>
              </view>
              <T c={p.sub} s={{ fontSize: '13px', marginRight: '12px' }}>{`${it.latencyMs} ms`}</T>
              <T c={p.sub} s={{ fontSize: '13px', marginRight: '12px' }}>{`${it.uptimePct}%`}</T>
              <T c={p.sub} s={{ fontSize: '12px' }}>{fmtTs(it.updatedAt)}</T>
            </view>
          </view>
        ))}
        {data && items.length === 0 && <T c={p.sub} s={{ padding: '16px' }}>No services in this region.</T>}
      </scroll-view>
    </view>
  );

  const activity = (
    <scroll-view scroll-y style={{ flex: 1, minHeight: '0px', height: '100%' }}>
      {Section('Ping Check', (
        <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <view style={{ display: 'flex', flexDirection: 'column' }}>
            <T tid="ping-count" s={{ fontSize: '32px', fontWeight: '800' }}>{String(pings)}</T>
            <T c={p.sub} s={{ fontSize: '13px' }}>checks this session</T>
          </view>
          <view data-testid="btn-ping-check" accessibility-element accessibility-label="Ping Check" bindtap={ping} style={btn(true)}>
            <T c={p.accentText} s={{ fontWeight: '700' }}>Ping Check</T>
          </view>
        </view>
      ))}
      {Section(`Activity Log (${log.length})`, (
        <view data-testid="activity-log" style={{ display: 'flex', flexDirection: 'column' }}>
          {log.slice().reverse().map((m, i) => (
            <view key={log.length - i} style={{ display: 'flex', flexDirection: 'row', paddingTop: '8px', paddingBottom: '8px', borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: p.border }}>
              <T c={p.sub} s={{ fontSize: '13px', width: '40px' }}>{`#${log.length - i}`}</T>
              <T s={{ fontSize: '14px', flex: 1 }}>{m}</T>
            </view>
          ))}
        </view>
      ))}
    </scroll-view>
  );

  const Toggle = (tid: string, label: string, valueLabel: string, on: boolean, onTap: () => void) => (
    <view data-testid={tid} accessibility-element accessibility-label={`${label}: ${valueLabel}`} bindtap={onTap}
      style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: '48px' }}>
      <view style={{ display: 'flex', flexDirection: 'column', flexShrink: 1 }}>
        <T s={{ fontWeight: '600' }}>{label}</T>
        <T c={p.sub} s={{ fontSize: '13px' }}>{valueLabel}</T>
      </view>
      <view style={{ width: '50px', height: '30px', borderRadius: '15px', padding: '3px', backgroundColor: on ? p.accent : p.border, display: 'flex', flexDirection: 'row', justifyContent: on ? 'flex-end' : 'flex-start' }}>
        <view style={{ width: '24px', height: '24px', borderRadius: '12px', backgroundColor: '#FFFFFF' }} />
      </view>
    </view>
  );

  const settingsView = (
    <scroll-view scroll-y style={{ flex: 1, minHeight: '0px', height: '100%' }}>
      {Section('Appearance', (
        <view style={{ display: 'flex', flexDirection: 'column' }}>
          {Toggle('toggle-theme', 'Dark Mode', settings.theme === 'dark' ? 'Dark' : 'Light', settings.theme === 'dark', toggleTheme)}
          {Toggle('toggle-density', 'Compact Rows', compact ? 'Compact' : 'Comfortable', compact, toggleDensity)}
        </view>
      ))}
      {Section('Default Region', (
        <view data-testid="select-default-region" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap' }}>
          {REGIONS.map((r) => Chip(r, settings.region === r, () => pickDefault(r), `select-default-region-${r}`))}
        </view>
      ))}
      {Section('About / Build Info', (
        <view style={{ display: 'flex', flexDirection: 'column' }}>
          <T c={p.sub} s={{ fontSize: '13px' }}>AppBench Season</T>
          <T tid="about-season" s={{ fontWeight: '700', marginBottom: '10px' }}>{data?.seasonId ?? (loading ? 'Loading…' : 'Unavailable')}</T>
          <T c={p.sub} s={{ fontSize: '13px' }}>Fixture URL</T>
          <T tid="about-fixture-url" s={{ fontWeight: '600', marginBottom: '10px' }}>{fixtureBaseUrl}</T>
          <T c={p.sub} s={{ fontSize: '13px' }}>Spec Version</T>
          <T s={{ fontWeight: '600' }}>01-pocket-launch · 1.0.0</T>
        </view>
      ))}
    </scroll-view>
  );

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'activity', label: 'Activity' },
    { id: 'settings', label: 'Settings' },
  ];

  return (
    <view data-testid="app-root" data-theme={settings.theme} accessibility-label={`PocketLaunch ${settings.theme} theme`}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '100vh', backgroundColor: p.bg, padding: '20px', boxSizing: 'border-box' }}>
      <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
        <view style={{ display: 'flex', flexDirection: 'column' }}>
          <T tid="app-title" s={{ fontSize: '26px', fontWeight: '800' }}>PocketLaunch</T>
          <T c={p.sub} s={{ fontSize: '13px' }}>{`Live service status · ${settings.theme === 'dark' ? 'Dark' : 'Light'} theme`}</T>
        </view>
      </view>
      <view style={{ display: 'flex', flexDirection: 'row', backgroundColor: p.tabBg, borderRadius: '12px', padding: '4px', marginBottom: '16px' }}>
        {tabs.map((t) => (
          <view key={t.id} data-testid={`tab-${t.id}`} accessibility-element accessibility-label={t.label} bindtap={() => goTab(t.id)}
            style={{ flex: 1, minHeight: '44px', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t.id ? p.card : 'transparent' }}>
            <T c={tab === t.id ? p.accent : p.sub} s={{ fontWeight: '700' }}>{t.label}</T>
          </view>
        ))}
      </view>
      {tab === 'overview' ? overview : tab === 'activity' ? activity : settingsView}
    </view>
  );
}

root.render(<App />);
