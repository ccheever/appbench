import { root, useState, useEffect, useMemo, useCallback, useRef, memo } from '@lynx-js/react';

type State = 'operational' | 'degraded' | 'maintenance';
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface Payload { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[]; }
type Tab = 'overview' | 'activity' | 'settings';
type Theme = 'light' | 'dark';

function env() {
  const gp = (globalThis as any).lynx?.__globalProps ?? {};
  return { base: (gp.fixtureBaseUrl as string) || 'http://127.0.0.1:4747', nonce: (gp.runNonce as string) || 'dev-local' };
}
const REGIONS = ['all', 'us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1'];
const K_THEME = 'pocketlaunch.theme';
const K_REGION = 'pocketlaunch.region';
const rl = (r: string) => (r === 'all' ? 'All' : r);

const store = {
  get(k: string): string | null {
    try { if (typeof localStorage !== 'undefined') return localStorage.getItem(k); } catch { /* ignore */ }
    return null;
  },
  set(k: string, v: string) {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, v); } catch { /* ignore */ }
  },
};

const PALETTE = {
  light: {
    bg: '#F2F4F8', card: '#FFFFFF', text: '#111827', sub: '#4B5563', border: '#E2E8F0',
    accent: '#2563EB', accentText: '#FFFFFF', chip: '#E5E7EB', tabBar: '#FFFFFF', badge: '#EEF2FF', badgeText: '#3730A3',
    pill: { operational: ['#DCFCE7', '#166534'], degraded: ['#FEF3C7', '#92400E'], maintenance: ['#DBEAFE', '#1E40AF'] },
    error: '#B91C1C',
  },
  dark: {
    bg: '#0B1120', card: '#1E293B', text: '#F1F5F9', sub: '#CBD5E1', border: '#334155',
    accent: '#3B82F6', accentText: '#FFFFFF', chip: '#334155', tabBar: '#111827', badge: '#312E81', badgeText: '#E0E7FF',
    pill: { operational: ['#14532D', '#BBF7D0'], degraded: ['#78350F', '#FDE68A'], maintenance: ['#1E3A8A', '#BFDBFE'] },
    error: '#FCA5A5',
  },
};
type Pal = typeof PALETTE.light;

function fmtTs(ts?: string): string {
  if (!ts) return '—';
  const m = ts.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2})?/);
  return m ? `${m[1]} ${m[2]} UTC` : ts;
}

const cardS = (c: Pal) => ({ backgroundColor: c.card, borderRadius: '14px', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border });
const titleS = (c: Pal) => ({ fontSize: '28px', fontWeight: 'bold', color: c.text });
const labelS = (c: Pal) => ({ fontSize: '13px', color: c.sub });

const Chip = memo((p: { prefix: string; r: string; active: boolean; c: Pal; onPick: (r: string) => void }) => (
  <view data-testid={`${p.prefix}-${p.r}`} bindtap={() => p.onPick(p.r)} accessibility-element={true} accessibility-label={rl(p.r)}
    style={{ minHeight: '44px', paddingLeft: '14px', paddingRight: '14px', marginRight: '8px', marginBottom: '8px',
      borderRadius: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundColor: p.active ? p.c.accent : p.c.chip }}>
    <text style={{ fontSize: '14px', fontWeight: p.active ? 'bold' : 'normal', color: p.active ? p.c.accentText : p.c.text }}>{rl(p.r)}</text>
  </view>
));

const Switch = memo((p: { id: string; on: boolean; onTap: () => void; label: string; hint: string; c: Pal }) => (
  <view data-testid={p.id} bindtap={p.onTap} accessibility-element={true} accessibility-label={`${p.label}: ${p.hint}`}
    style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', minHeight: '56px', padding: '12px 16px' }}>
    <view style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <text style={{ fontSize: '16px', color: p.c.text, fontWeight: 'bold' }}>{p.label}</text>
      <text style={{ ...labelS(p.c), marginTop: '2px' }}>{p.hint}</text>
    </view>
    <view style={{ width: '52px', height: '32px', borderRadius: '16px', padding: '3px', display: 'flex', flexDirection: 'row',
      justifyContent: p.on ? 'flex-end' : 'flex-start', backgroundColor: p.on ? p.c.accent : p.c.chip }}>
      <view style={{ width: '26px', height: '26px', borderRadius: '13px', backgroundColor: '#FFFFFF' }} />
    </view>
  </view>
));

const Kpi = memo((p: { id: string; name: string; value: number | undefined; st: State; c: Pal }) => (
  <view style={{ ...cardS(p.c), flex: 1, padding: '12px', marginRight: p.st === 'maintenance' ? '0px' : '8px', display: 'flex', flexDirection: 'column' }}>
    <view style={{ width: '24px', height: '4px', borderRadius: '2px', backgroundColor: p.c.pill[p.st][1], marginBottom: '8px' }} />
    <text data-testid={p.id} style={{ fontSize: '26px', fontWeight: 'bold', color: p.c.text }}>{p.value === undefined ? '–' : String(p.value)}</text>
    <text style={{ ...labelS(p.c), marginTop: '2px' }}>{p.name}</text>
  </view>
));

const Row = memo((p: { i: Item; c: Pal; compact: boolean }) => {
  const { i, c, compact } = p;
  const pill = c.pill[i.state];
  return (
    <view data-testid={`service-row-${i.id}`}
      style={{ ...cardS(c), padding: compact ? '8px 12px' : '16px', marginBottom: compact ? '6px' : '12px', display: 'flex', flexDirection: 'column' }}>
      <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
        <text style={{ flex: 1, fontSize: '16px', fontWeight: 'bold', color: c.text }}>{i.service}</text>
        <view style={{ backgroundColor: pill?.[0] ?? c.chip, borderRadius: '12px', padding: '4px 10px' }}>
          <text style={{ fontSize: '12px', fontWeight: 'bold', color: pill?.[1] ?? c.text }}>{i.state}</text>
        </view>
      </view>
      <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: compact ? '4px' : '10px' }}>
        <view style={{ backgroundColor: c.badge, borderRadius: '6px', padding: '2px 8px', marginRight: '12px' }}>
          <text style={{ fontSize: '12px', color: c.badgeText }}>{i.region}</text>
        </view>
        <text style={{ fontSize: '13px', color: c.sub, marginRight: '12px' }}>{`${i.latencyMs} ms`}</text>
        <text style={{ fontSize: '13px', color: c.sub, marginRight: '12px' }}>{`${i.uptimePct}%`}</text>
        {compact ? null : <text style={{ fontSize: '12px', color: c.sub }}>{fmtTs(i.updatedAt)}</text>}
      </view>
    </view>
  );
});

const LogRow = memo((p: { n: number; msg: string; c: Pal }) => (
  <view style={{ ...cardS(p.c), padding: '12px', marginBottom: '8px', display: 'flex', flexDirection: 'row' }}>
    <text style={{ fontSize: '13px', color: p.c.sub, width: '40px' }}>{`#${p.n}`}</text>
    <text style={{ fontSize: '14px', color: p.c.text, flex: 1 }}>{p.msg}</text>
  </view>
));

const TabBtn = memo((p: { id: Tab; text: string; icon: string; active: boolean; c: Pal; onGo: (t: Tab) => void }) => (
  <view data-testid={`tab-${p.id}`} bindtap={() => p.onGo(p.id)} accessibility-element={true} accessibility-label={p.text}
    style={{ flex: 1, minHeight: '56px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
    <text style={{ fontSize: '18px', color: p.active ? p.c.accent : p.c.sub }}>{p.icon}</text>
    <text style={{ fontSize: '12px', fontWeight: p.active ? 'bold' : 'normal', color: p.active ? p.c.accent : p.c.sub, marginTop: '2px' }}>{p.text}</text>
  </view>
));

function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [theme, setTheme] = useState<Theme>('light');
  const [defaultRegion, setDefaultRegion] = useState('all');
  const [region, setRegion] = useState('all');
  const [compact, setCompact] = useState(false);
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pings, setPings] = useState(0);
  const [log, setLog] = useState<{ n: number; msg: string }[]>([]);
  const s = useRef({ tab: 'overview' as Tab, region: 'all', theme: 'light' as Theme, compact: false, pings: 0, busy: false });

  const c = PALETTE[theme];
  const addLog = useCallback((msg: string) => setLog((l) => [{ n: l.length + 1, msg }, ...l]), []);

  const load = useCallback((manual: boolean) => {
    if (s.current.busy) return;
    s.current.busy = true;
    setLoading(true);
    setError(null);
    if (manual) addLog('Manual refresh requested');
    const { base, nonce } = env();
    const g: any = globalThis as any;
    const f = typeof fetch !== 'undefined' ? fetch : g.lynx?.fetch;
    Promise.resolve()
      .then(() => f(`${base}/api/v1/pocket/status`, { headers: { 'X-AppBench-Run-Nonce': nonce } }))
      .then((r: any) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((j: Payload) => { s.current.busy = false; setData(j); setLoading(false); })
      .catch((e: any) => { s.current.busy = false; setError(String(e?.message || e)); setLoading(false); });
  }, [addLog]);

  useEffect(() => {
    load(false);
    const t = store.get(K_THEME);
    if (t === 'dark' || t === 'light') { s.current.theme = t; setTheme(t); }
    const r = store.get(K_REGION);
    if (r && REGIONS.includes(r)) { s.current.region = r; setDefaultRegion(r); setRegion(r); }
  }, []);

  const items = useMemo(
    () => (data?.items ?? []).filter((i) => region === 'all' || i.region === region),
    [data, region],
  );

  const go = useCallback((t: Tab) => {
    if (t !== s.current.tab) { s.current.tab = t; setTab(t); addLog(`Switched to ${t} tab`); }
  }, [addLog]);
  const pickRegion = useCallback((r: string) => {
    if (r !== s.current.region) { s.current.region = r; setRegion(r); addLog(`Filter changed to ${rl(r)}`); }
  }, [addLog]);
  const toggleTheme = useCallback(() => {
    const next: Theme = s.current.theme === 'light' ? 'dark' : 'light';
    s.current.theme = next; setTheme(next); store.set(K_THEME, next); addLog(`Theme set to ${next}`);
  }, [addLog]);
  const pickDefault = useCallback((r: string) => {
    s.current.region = r; setDefaultRegion(r); store.set(K_REGION, r); setRegion(r); addLog(`Default region set to ${rl(r)}`);
  }, [addLog]);
  const toggleDensity = useCallback(() => {
    const next = !s.current.compact; s.current.compact = next; setCompact(next);
    addLog(`Density set to ${next ? 'compact' : 'comfortable'}`);
  }, [addLog]);
  const ping = useCallback(() => {
    const n = s.current.pings + 1; s.current.pings = n; setPings(n); addLog(`Ping check #${n}`);
  }, [addLog]);

  const card = cardS(c);
  const title = titleS(c);
  const label = labelS(c);

  let body;
  if (tab === 'overview') {
    body = (
      <view style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
        <view style={{ padding: '16px 16px 4px 16px', display: 'flex', flexDirection: 'column' }}>
          <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
            <view style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <text style={title}>PocketLaunch</text>
              <text style={{ ...label, marginTop: '2px' }}>{data ? `Updated ${fmtTs(data.generatedAt)}` : loading ? 'Loading status…' : 'No data'}</text>
            </view>
            <view data-testid="btn-refresh" bindtap={() => load(true)} accessibility-element={true} accessibility-label="Refresh"
              style={{ minHeight: '44px', minWidth: '88px', paddingLeft: '14px', paddingRight: '14px', borderRadius: '22px',
                backgroundColor: loading ? c.chip : c.accent, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <text data-testid="loading-indicator" style={{ fontSize: '14px', fontWeight: 'bold', color: loading ? c.text : c.accentText }}>
                {loading ? 'Loading…' : '↻ Refresh'}
              </text>
            </view>
          </view>
          <view style={{ display: 'flex', flexDirection: 'row', marginTop: '14px' }}>
            <Kpi id="kpi-operational" name="Operational" value={data?.summary?.operational} st="operational" c={c} />
            <Kpi id="kpi-degraded" name="Degraded" value={data?.summary?.degraded} st="degraded" c={c} />
            <Kpi id="kpi-maintenance" name="Maintenance" value={data?.summary?.maintenance} st="maintenance" c={c} />
          </view>
          <view style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap', marginTop: '14px' }}>
            {REGIONS.map((r) => <Chip key={r} prefix="filter-region" r={r} active={region === r} c={c} onPick={pickRegion} />)}
          </view>
          {error ? <text style={{ fontSize: '14px', color: c.error, marginTop: '4px' }}>{`Failed to load status: ${error}`}</text> : null}
        </view>
        <scroll-view data-testid="service-list" scroll-y style={{ flex: 1, paddingLeft: '16px', paddingRight: '16px' }}>
          {items.map((i) => <Row key={i.id} i={i} c={c} compact={compact} />)}
          {data && items.length === 0 ? <text style={{ ...label, padding: '16px' }}>No services in this region.</text> : null}
          <view style={{ height: '16px' }} />
        </scroll-view>
      </view>
    );
  } else if (tab === 'activity') {
    body = (
      <view style={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '16px' }}>
        <text style={title}>Activity</text>
        <view style={{ ...card, padding: '16px', marginTop: '14px', display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
          <view style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <text style={label}>Ping checks</text>
            <text data-testid="ping-count" style={{ fontSize: '32px', fontWeight: 'bold', color: c.text }}>{String(pings)}</text>
          </view>
          <view data-testid="btn-ping-check" bindtap={ping} accessibility-element={true} accessibility-label="Ping Check"
            style={{ minHeight: '48px', paddingLeft: '20px', paddingRight: '20px', borderRadius: '24px', backgroundColor: c.accent,
              display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <text style={{ fontSize: '15px', fontWeight: 'bold', color: c.accentText }}>Ping Check</text>
          </view>
        </view>
        <text style={{ ...label, marginTop: '18px', marginBottom: '8px' }}>SESSION LOG</text>
        <scroll-view data-testid="activity-log" scroll-y style={{ flex: 1 }}>
          {log.length === 0 ? <text style={{ ...label, padding: '8px' }}>No interactions yet this session.</text> : null}
          {log.map((e) => <LogRow key={e.n} n={e.n} msg={e.msg} c={c} />)}
        </scroll-view>
      </view>
    );
  } else {
    body = (
      <scroll-view scroll-y style={{ flex: 1 }}>
        <view style={{ padding: '16px', display: 'flex', flexDirection: 'column' }}>
          <text style={title}>Settings</text>
          <text style={{ ...label, marginTop: '18px', marginBottom: '8px' }}>APPEARANCE</text>
          <view style={{ ...card, display: 'flex', flexDirection: 'column' }}>
            <Switch id="toggle-theme" on={theme === 'dark'} onTap={toggleTheme} label="Dark Mode" c={c}
              hint={theme === 'dark' ? 'Dark theme active' : 'Light theme active'} />
            <view style={{ height: '1px', backgroundColor: c.border, marginLeft: '16px' }} />
            <Switch id="toggle-density" on={compact} onTap={toggleDensity} label="Compact Rows" c={c}
              hint={compact ? 'Compact density' : 'Comfortable density'} />
          </view>
          <text style={{ ...label, marginTop: '18px', marginBottom: '8px' }}>DEFAULT REGION</text>
          <view data-testid="select-default-region" style={{ ...card, padding: '12px 12px 4px 12px', display: 'flex', flexDirection: 'row', flexWrap: 'wrap' }}>
            {REGIONS.map((r) => <Chip key={r} prefix="default-region" r={r} active={defaultRegion === r} c={c} onPick={pickDefault} />)}
          </view>
          <text style={{ ...label, marginTop: '18px', marginBottom: '8px' }}>ABOUT / BUILD INFO</text>
          <view style={{ ...card, padding: '16px', display: 'flex', flexDirection: 'column' }}>
            <text style={label}>AppBench Season</text>
            <text data-testid="about-season" style={{ fontSize: '16px', fontWeight: 'bold', color: c.text, marginTop: '2px' }}>
              {data?.seasonId ?? (loading ? 'Loading…' : 'Unavailable')}
            </text>
            <text style={{ ...label, marginTop: '12px' }}>Fixture URL</text>
            <text data-testid="about-fixture-url" style={{ fontSize: '14px', color: c.text, marginTop: '2px' }}>{env().base}</text>
            <text style={{ ...label, marginTop: '12px' }}>Data generated</text>
            <text style={{ fontSize: '14px', color: c.text, marginTop: '2px' }}>{fmtTs(data?.generatedAt)}</text>
          </view>
        </view>
      </scroll-view>
    );
  }

  return (
    <view data-testid="app-root" data-theme={theme}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', backgroundColor: c.bg }}>
      <view style={{ flex: 1, display: 'flex', flexDirection: 'column', paddingTop: '8px' }}>{body}</view>
      <view style={{ display: 'flex', flexDirection: 'row', backgroundColor: c.tabBar, borderTopWidth: '1px', borderTopStyle: 'solid',
        borderTopColor: c.border, paddingBottom: '8px' }}>
        <TabBtn id="overview" text="Overview" icon="◉" active={tab === 'overview'} c={c} onGo={go} />
        <TabBtn id="activity" text="Activity" icon="≡" active={tab === 'activity'} c={c} onGo={go} />
        <TabBtn id="settings" text="Settings" icon="⚙" active={tab === 'settings'} c={c} onGo={go} />
      </view>
    </view>
  );
}

root.render(<App />);
