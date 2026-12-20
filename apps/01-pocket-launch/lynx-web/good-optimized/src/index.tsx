import { root, useState, useEffect, useMemo, memo } from '@lynx-js/react';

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

// ---------- Network (kicked off at module load for fastest first data) ----------
function fetchStatus(): Promise<Payload> {
  return fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': runNonce } })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
}
let initialFetch: Promise<Payload> | null = fetchStatus();
initialFetch.catch(() => {});

// ---------- Persistence: localStorage when available, IndexedDB fallback ----------
const hasLS = (() => { try { return typeof localStorage !== 'undefined' && !!localStorage; } catch { return false; } })();
function lsGet(): string | null { try { return hasLS ? localStorage.getItem(KEY) : null; } catch { return null; } }
function lsSet(v: string) { try { if (hasLS) localStorage.setItem(KEY, v); } catch {} }
let dbP: Promise<any> | null = null;
function idb(): Promise<any> {
  if (!dbP) dbP = new Promise((resolve, reject) => {
    try {
      const f = (globalThis as any).indexedDB;
      if (!f) return reject(new Error('no idb'));
      const req = f.open('pocketlaunch', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (e) { reject(e); }
  });
  return dbP;
}
function idbGet(): Promise<string | null> {
  return idb().then((db) => new Promise<string | null>((res) => {
    try {
      const r = db.transaction('kv', 'readonly').objectStore('kv').get(KEY);
      r.onsuccess = () => res(r.result ?? null);
      r.onerror = () => res(null);
    } catch { res(null); }
  })).catch(() => null);
}
function persist(s: Settings) {
  const v = JSON.stringify(s);
  lsSet(v);
  idb().then((db) => {
    const tx = db.transaction('kv', 'readwrite', { durability: 'strict' } as any);
    tx.objectStore('kv').put(v, KEY);
    (tx as any).commit?.();
  }).catch(() => {});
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
const lsInitial = parseSettings(lsGet());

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

const ROW = { display: 'flex', flexDirection: 'row' as const };
const COL = { display: 'flex', flexDirection: 'column' as const };
const cardStyle = (p: Pal) => ({ backgroundColor: p.card, borderRadius: '14px', borderWidth: '1px', borderStyle: 'solid', borderColor: p.border });
const btnStyle = (p: Pal, primary: boolean) => ({
  ...ROW, alignItems: 'center', justifyContent: 'center',
  minHeight: '44px', paddingLeft: '18px', paddingRight: '18px', borderRadius: '10px',
  backgroundColor: primary ? p.accent : p.chip,
});

function T(props: { c: string; s?: any; tid?: string; children: any }) {
  return <text data-testid={props.tid} style={{ color: props.c, fontSize: '15px', ...props.s }}>{props.children}</text>;
}

function Chip(props: { p: Pal; r: string; active: boolean; tid: string; onTap: (r: string) => void }) {
  const { p, r, active } = props;
  return (
    <view data-testid={props.tid} accessibility-element accessibility-label={r} bindtap={() => props.onTap(r)}
      style={{ ...btnStyle(p, active), paddingLeft: '14px', paddingRight: '14px', borderRadius: '22px', marginRight: '8px', marginBottom: '8px' }}>
      <T c={active ? p.accentText : p.text} s={{ fontSize: '14px', fontWeight: '600' }}>{r === 'all' ? 'All' : r}</T>
    </view>
  );
}

function Section(props: { p: Pal; title: string; children: any }) {
  const { p } = props;
  return (
    <view style={{ ...cardStyle(p), ...COL, padding: '16px', marginBottom: '14px' }}>
      <T c={p.sub} s={{ fontSize: '13px', fontWeight: '700', marginBottom: '10px', letterSpacing: '0.5px' }}>{props.title.toUpperCase()}</T>
      {props.children}
    </view>
  );
}

function Toggle(props: { p: Pal; tid: string; label: string; value: string; on: boolean; onTap: () => void }) {
  const { p, on } = props;
  return (
    <view data-testid={props.tid} accessibility-element accessibility-label={`${props.label}: ${props.value}`} bindtap={props.onTap}
      style={{ ...ROW, alignItems: 'center', justifyContent: 'space-between', minHeight: '48px' }}>
      <view style={{ ...COL, flexShrink: 1 }}>
        <T c={p.text} s={{ fontWeight: '600' }}>{props.label}</T>
        <T c={p.sub} s={{ fontSize: '13px' }}>{props.value}</T>
      </view>
      <view style={{ ...ROW, width: '50px', height: '30px', borderRadius: '15px', padding: '3px', backgroundColor: on ? p.accent : p.border, justifyContent: on ? 'flex-end' : 'flex-start' }}>
        <view style={{ width: '24px', height: '24px', borderRadius: '12px', backgroundColor: '#FFFFFF' }} />
      </view>
    </view>
  );
}

const Row = memo(function Row(props: { it: Item; p: Pal; compact: boolean }) {
  const { it, p, compact } = props;
  const pill = p.pill[it.state];
  return (
    <view data-testid={`service-row-${it.id}`}
      style={{ ...cardStyle(p), ...COL, padding: compact ? '8px 12px' : '18px 16px', marginBottom: compact ? '6px' : '12px' }}>
      <view style={{ ...ROW, alignItems: 'center', justifyContent: 'space-between' }}>
        <T c={p.text} s={{ fontSize: '16px', fontWeight: '700', flexShrink: 1, marginRight: '8px' }}>{it.service}</T>
        <view style={{ padding: '3px 10px', borderRadius: '12px', backgroundColor: pill?.bg ?? p.chip }}>
          <T c={pill?.fg ?? p.text} s={{ fontSize: '12px', fontWeight: '700' }}>{it.state}</T>
        </view>
      </view>
      <view style={{ ...ROW, alignItems: 'center', flexWrap: 'wrap', marginTop: compact ? '4px' : '10px' }}>
        <view style={{ padding: '2px 8px', borderRadius: '6px', backgroundColor: p.chip, marginRight: '12px' }}>
          <T c={p.sub} s={{ fontSize: '12px', fontWeight: '600' }}>{it.region}</T>
        </view>
        <T c={p.sub} s={{ fontSize: '13px', marginRight: '12px' }}>{`${it.latencyMs} ms`}</T>
        <T c={p.sub} s={{ fontSize: '13px', marginRight: '12px' }}>{`${it.uptimePct}%`}</T>
        <T c={p.sub} s={{ fontSize: '12px' }}>{fmtTs(it.updatedAt)}</T>
      </view>
    </view>
  );
});

const KPIS: { key: State; label: string }[] = [
  { key: 'operational', label: 'Operational' },
  { key: 'degraded', label: 'Degraded' },
  { key: 'maintenance', label: 'Maintenance' },
];
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'activity', label: 'Activity' },
  { id: 'settings', label: 'Settings' },
];
const FILL = { flex: 1, minHeight: '0px', height: '100%' };

function App() {
  const [settings, setSettings] = useState<Settings>(lsInitial ?? DEFAULTS);
  const [hydrated, setHydrated] = useState(!!lsInitial || hasLS);
  const [tab, setTab] = useState<Tab>('overview');
  const [filter, setFilter] = useState<string>(settings.region);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<string[]>(['Session started']);

  const p: Pal = PALETTES[settings.theme];
  const compact = settings.density === 'compact';
  const addLog = (m: string) => setLog((l) => [...l, m]);

  const load = () => {
    setLoading(true);
    setError(null);
    const req = initialFetch ?? fetchStatus();
    initialFetch = null;
    req.then((j) => setData(j))
      .catch((e) => setError(String(e?.message ?? e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    if (!hydrated) {
      idbGet().then((raw) => {
        const s = parseSettings(raw);
        if (s) { setSettings(s); setFilter(s.region); }
        setHydrated(true);
      });
    }
  }, []);

  const update = (patch: Partial<Settings>) => setSettings((s) => { const n = { ...s, ...patch }; persist(n); return n; });

  const items = useMemo(() => {
    const all = data?.items ?? [];
    return filter === 'all' ? all : all.filter((i) => i.region === filter);
  }, [data, filter]);

  if (!hydrated) return <view style={{ height: '100%' }} />;

  const goTab = (t: Tab) => { if (t !== tab) { setTab(t); addLog(`Switched to ${t} tab`); } };
  const pickFilter = (r: string) => { if (r !== filter) { setFilter(r); addLog(`Filter set to ${r === 'all' ? 'All' : r}`); } };
  const toggleTheme = () => {
    const next = settings.theme === 'dark' ? 'light' : 'dark';
    update({ theme: next });
    addLog(`Theme changed to ${next}`);
  };
  const toggleDensity = () => {
    const next = compact ? 'comfortable' : 'compact';
    update({ density: next });
    addLog(`Density changed to ${next}`);
  };
  const pickDefault = (r: string) => {
    update({ region: r });
    setFilter(r);
    addLog(`Default region set to ${r === 'all' ? 'All' : r}`);
  };
  const refresh = () => { addLog('Manual refresh'); load(); };
  const ping = () => { setPings((n) => n + 1); addLog(`Ping check #${pings + 1}`); };
  const card = cardStyle(p);

  let body;
  if (tab === 'overview') {
    body = (
      <view style={{ ...COL, flex: 1, minHeight: '0px' }}>
        <view style={{ ...ROW, marginBottom: '14px' }}>
          {KPIS.map((k, i) => (
            <view key={k.key} style={{ ...card, ...COL, flex: 1, padding: '14px', marginLeft: i ? '10px' : '0px' }}>
              <T tid={`kpi-${k.key}`} c={p.text} s={{ fontSize: '28px', fontWeight: '800' }}>{data ? String(data.summary[k.key]) : '–'}</T>
              <view style={{ ...ROW, alignItems: 'center', marginTop: '4px' }}>
                <view style={{ width: '8px', height: '8px', borderRadius: '4px', marginRight: '6px', backgroundColor: p.pill[k.key].bg, borderWidth: '1px', borderStyle: 'solid', borderColor: p.pill[k.key].fg }} />
                <T c={p.sub} s={{ fontSize: '13px' }}>{k.label}</T>
              </view>
            </view>
          ))}
        </view>
        <view style={{ ...ROW, flexWrap: 'wrap' }}>
          {REGIONS.map((r) => <Chip key={r} p={p} r={r} active={filter === r} tid={`filter-region-${r}`} onTap={pickFilter} />)}
        </view>
        <view style={{ ...ROW, alignItems: 'center', justifyContent: 'space-between', marginTop: '6px', marginBottom: '10px' }}>
          <view style={{ ...COL, flexShrink: 1 }}>
            <T c={p.text} s={{ fontWeight: '700' }}>{`${items.length} services`}</T>
            <T c={p.sub} s={{ fontSize: '12px' }}>{`Generated ${fmtTs(data?.generatedAt)}`}</T>
          </view>
          <view data-testid="btn-refresh" accessibility-element accessibility-label="Refresh" bindtap={refresh} style={btnStyle(p, true)}>
            <T c={p.accentText} s={{ fontWeight: '700' }}>{loading ? 'Refreshing…' : 'Refresh'}</T>
          </view>
        </view>
        {loading && <T tid="loading-indicator" c={p.accent} s={{ marginBottom: '8px', fontWeight: '600' }}>Loading live status…</T>}
        {error && <T tid="error-state" c={p.error} s={{ marginBottom: '8px' }}>{`Could not load status: ${error}`}</T>}
        <scroll-view data-testid="service-list" scroll-y style={FILL}>
          {items.map((it) => <Row key={it.id} it={it} p={p} compact={compact} />)}
          {data && items.length === 0 && <T c={p.sub} s={{ padding: '16px' }}>No services in this region.</T>}
        </scroll-view>
      </view>
    );
  } else if (tab === 'activity') {
    const n = log.length;
    body = (
      <scroll-view scroll-y style={FILL}>
        <Section p={p} title="Ping Check">
          <view style={{ ...ROW, alignItems: 'center', justifyContent: 'space-between' }}>
            <view style={COL}>
              <T tid="ping-count" c={p.text} s={{ fontSize: '32px', fontWeight: '800' }}>{String(pings)}</T>
              <T c={p.sub} s={{ fontSize: '13px' }}>checks this session</T>
            </view>
            <view data-testid="btn-ping-check" accessibility-element accessibility-label="Ping Check" bindtap={ping} style={btnStyle(p, true)}>
              <T c={p.accentText} s={{ fontWeight: '700' }}>Ping Check</T>
            </view>
          </view>
        </Section>
        <Section p={p} title={`Activity Log (${n})`}>
          <view data-testid="activity-log" style={COL}>
            {log.map((_, i) => {
              const idx = n - 1 - i;
              return (
                <view key={idx} style={{ ...ROW, paddingTop: '8px', paddingBottom: '8px', borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: p.border }}>
                  <T c={p.sub} s={{ fontSize: '13px', width: '40px' }}>{`#${idx + 1}`}</T>
                  <T c={p.text} s={{ fontSize: '14px', flex: 1 }}>{log[idx]}</T>
                </view>
              );
            })}
          </view>
        </Section>
      </scroll-view>
    );
  } else {
    body = (
      <scroll-view scroll-y style={FILL}>
        <Section p={p} title="Appearance">
          <view style={COL}>
            <Toggle p={p} tid="toggle-theme" label="Dark Mode" value={settings.theme === 'dark' ? 'Dark' : 'Light'} on={settings.theme === 'dark'} onTap={toggleTheme} />
            <Toggle p={p} tid="toggle-density" label="Compact Rows" value={compact ? 'Compact' : 'Comfortable'} on={compact} onTap={toggleDensity} />
          </view>
        </Section>
        <Section p={p} title="Default Region">
          <view data-testid="select-default-region" style={{ ...ROW, flexWrap: 'wrap' }}>
            {REGIONS.map((r) => <Chip key={r} p={p} r={r} active={settings.region === r} tid={`select-default-region-${r}`} onTap={pickDefault} />)}
          </view>
        </Section>
        <Section p={p} title="About / Build Info">
          <view style={COL}>
            <T c={p.sub} s={{ fontSize: '13px' }}>AppBench Season</T>
            <T tid="about-season" c={p.text} s={{ fontWeight: '700', marginBottom: '10px' }}>{data?.seasonId ?? (loading ? 'Loading…' : 'Unavailable')}</T>
            <T c={p.sub} s={{ fontSize: '13px' }}>Fixture URL</T>
            <T tid="about-fixture-url" c={p.text} s={{ fontWeight: '600', marginBottom: '10px' }}>{fixtureBaseUrl}</T>
            <T c={p.sub} s={{ fontSize: '13px' }}>Spec Version</T>
            <T c={p.text} s={{ fontWeight: '600' }}>01-pocket-launch · 1.0.0</T>
          </view>
        </Section>
      </scroll-view>
    );
  }

  return (
    <view data-testid="app-root" data-theme={settings.theme} accessibility-label={`PocketLaunch ${settings.theme} theme`}
      style={{ ...COL, height: '100%', minHeight: '100vh', backgroundColor: p.bg, padding: '20px', boxSizing: 'border-box' }}>
      <view style={{ ...COL, marginBottom: '14px' }}>
        <T tid="app-title" c={p.text} s={{ fontSize: '26px', fontWeight: '800' }}>PocketLaunch</T>
        <T c={p.sub} s={{ fontSize: '13px' }}>{`Live service status · ${settings.theme === 'dark' ? 'Dark' : 'Light'} theme`}</T>
      </view>
      <view style={{ ...ROW, backgroundColor: p.tabBg, borderRadius: '12px', padding: '4px', marginBottom: '16px' }}>
        {TABS.map((t) => (
          <view key={t.id} data-testid={`tab-${t.id}`} accessibility-element accessibility-label={t.label} bindtap={() => goTab(t.id)}
            style={{ ...ROW, flex: 1, minHeight: '44px', borderRadius: '9px', alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t.id ? p.card : 'transparent' }}>
            <T c={tab === t.id ? p.accent : p.sub} s={{ fontWeight: '700' }}>{t.label}</T>
          </view>
        ))}
      </view>
      {body}
    </view>
  );
}

root.render(<App />);
