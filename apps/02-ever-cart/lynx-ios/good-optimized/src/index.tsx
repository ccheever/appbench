import { root, useState, useEffect, useMemo, useRef, useCallback, memo } from '@lynx-js/react';

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge?: string | null; summary?: string; description?: string; specs?: Spec[];
  imageUrl?: string; galleryUrls?: string[]; accentHex?: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; discountCode: string; discountPct: number;
  categories: string[]; featuredCategory?: string;
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};
type Line = { p: Product; qty: number };
type Order = { orderId: string; totalCents: number; promoApplied: boolean };

let ENV: { base: string; nonce: string } | null = null;
function env() {
  if (ENV) return ENV;
  const gp = (globalThis as any).lynx?.__globalProps ?? {};
  ENV = {
    base: String(gp.fixtureBaseUrl || 'http://127.0.0.1:4747').replace(/\/$/, ''),
    nonce: String(gp.runNonce || 'dev-local'),
  };
  return ENV;
}
function api(path: string, init: any = {}) {
  const { base, nonce } = env();
  return fetch(base + path, {
    ...init,
    headers: { 'X-AppBench-Run-Nonce': nonce, ...(init.headers || {}) },
  }).then((r: any) => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
}
function asset(path: string) {
  const { base, nonce } = env();
  return `${base}${path}${path.includes('?') ? '&' : '?'}nonce=${encodeURIComponent(nonce)}`;
}
const bmp = (id: string, name: string, size: number) => asset(`/assets/product/${id}/${name}.bmp?size=${size}`);
function fmt(cents: number) {
  const s = (Math.max(0, cents) / 100).toFixed(2);
  const [i, d] = s.split('.');
  return '$' + i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + d;
}

const SORTS = [
  { key: 'featured', label: 'Featured' },
  { key: 'price_asc', label: 'Price: Low→High' },
  { key: 'price_desc', label: 'Price: High→Low' },
  { key: 'rating', label: 'Rating' },
];
const DEFAULT_CATS = ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
const BADGE: Record<string, string> = { Featured: '#2563EB', New: '#16A34A', 'Best Seller': '#C2410C' };

const THEMES = {
  light: { bg: '#F4F6FB', surface: '#FFFFFF', text: '#0F172A', sub: '#5B6478', border: '#E2E8F0', primary: '#2563EB', soft: '#E8EEFF', ph: '#E5E9F2', scrim: 'rgba(15,23,42,0.45)', ok: '#15803D', star: '#B45309' },
  dark: { bg: '#0A0F1C', surface: '#141B2D', text: '#F1F5F9', sub: '#A3AEC4', border: '#263149', primary: '#3B82F6', soft: '#1D2A4A', ph: '#1E2740', scrim: 'rgba(0,0,0,0.6)', ok: '#4ADE80', star: '#FBBF24' },
};
type Theme = typeof THEMES.light;

function loadTheme(): 'light' | 'dark' {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('evercart-theme') === 'dark') return 'dark';
  } catch {}
  return 'light';
}
function saveTheme(v: string) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem('evercart-theme', v); } catch {}
}

const INFO_H = 134;
const ROW = { display: 'flex', flexDirection: 'row', alignItems: 'center' };
const CENTER = { display: 'flex', alignItems: 'center', justifyContent: 'center' };

function Btn(props: { id?: string; label: string; onTap: () => void; t: Theme; primary?: boolean; disabled?: boolean; style?: any }) {
  const { t, primary, disabled } = props;
  return (
    <view
      data-testid={props.id}
      accessibility-element={true}
      accessibility-label={props.label}
      bindtap={() => !disabled && props.onTap()}
      style={{
        ...ROW, justifyContent: 'center',
        height: '44px', padding: '0px 16px', borderRadius: '12px',
        backgroundColor: primary ? t.primary : t.soft, opacity: disabled ? 0.5 : 1, ...props.style,
      }}
    >
      <text style={{ color: primary ? '#FFFFFF' : t.text, fontSize: '15px', fontWeight: '700' }}>{props.label}</text>
    </view>
  );
}

const Card = memo(function Card({ p, w, t, onOpen, onAdd }: { p: Product; w: number; t: Theme; onOpen: (p: Product) => void; onAdd: (p: Product, n: number) => void }) {
  return (
    <view
      data-testid={`product-card-${p.id}`}
      bindtap={() => onOpen(p)}
      style={{ width: `${w}px`, height: `${w + INFO_H + 2}px`, display: 'flex', flexDirection: 'column', backgroundColor: t.surface, borderRadius: '14px', borderWidth: '1px', borderStyle: 'solid', borderColor: t.border, overflow: 'hidden' }}
    >
      <view style={{ width: `${w}px`, height: `${w}px`, backgroundColor: t.ph, position: 'relative' }}>
        <image src={bmp(p.id, 'main', 256)} mode="aspectFill" style={{ width: `${w}px`, height: `${w}px` }} />
        {p.badge ? (
          <view style={{ position: 'absolute', top: '8px', left: '8px', padding: '3px 8px', borderRadius: '8px', backgroundColor: BADGE[p.badge] || '#334155' }}>
            <text style={{ color: '#FFFFFF', fontSize: '11px', fontWeight: '700' }}>{p.badge}</text>
          </view>
        ) : null}
      </view>
      <view style={{ display: 'flex', flexDirection: 'column', padding: '10px', gap: '4px', height: `${INFO_H}px`, overflow: 'hidden' }}>
        <text style={{ color: t.sub, fontSize: '11px', fontWeight: '600' }}>{p.brand.toUpperCase()}</text>
        <text text-maxline="2" style={{ color: t.text, fontSize: '14px', fontWeight: '600', lineHeight: '19px', height: '38px' }}>{p.title}</text>
        <text style={{ color: t.star, fontSize: '12px' }}>{`★ ${p.rating.toFixed(1)}  `}<text style={{ color: t.sub }}>{`(${p.reviewCount})`}</text></text>
        <view style={{ ...ROW, justifyContent: 'space-between', marginTop: '4px' }}>
          <text style={{ color: t.text, fontSize: '16px', fontWeight: '800' }}>{fmt(p.priceCents)}</text>
          <view data-testid={`btn-quick-add-${p.id}`} catchtap={() => onAdd(p, 1)} style={{ padding: '6px 12px', borderRadius: '10px', backgroundColor: t.primary }}>
            <text style={{ color: '#FFFFFF', fontSize: '13px', fontWeight: '700' }}>Add</text>
          </view>
        </view>
      </view>
    </view>
  );
});

function App() {
  const sys = (globalThis as any).SystemInfo;
  const W = sys?.pixelWidth ? sys.pixelWidth / (sys.pixelRatio || 1) : 390;
  const H = sys?.pixelHeight ? sys.pixelHeight / (sys.pixelRatio || 1) : 844;
  const cols = W >= 1200 ? 4 : W >= 900 ? 3 : 2;
  const pad = 16, gap = 12;
  const cardW = Math.floor((W - pad * 2 - gap * (cols - 1)) / cols);
  const stride = cardW + INFO_H + 2 + gap;
  const heroH = Math.min(260, Math.round((W - pad * 2) * 0.45));
  const headH = pad + heroH + gap + 40 + gap + 18 + gap;
  const winRows = Math.ceil(H / stride) + 5;

  const [mode, setMode] = useState<'light' | 'dark'>(loadTheme);
  const t = THEMES[mode];
  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cat, setCat] = useState('All');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('featured');
  const [sortOpen, setSortOpen] = useState(false);
  const [gridKey, setGridKey] = useState(0);
  const [win, setWin] = useState(0);

  const [pdp, setPdp] = useState<Product | null>(null);
  const [gIdx, setGIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [toast, setToast] = useState('');

  const [cart, setCart] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState('');
  const [promoMsg, setPromoMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [checkoutErr, setCheckoutErr] = useState('');

  const genRef = useRef(0);
  const loadingRef = useRef(false);
  const nextRef = useRef(0);
  const moreRef = useRef(true);
  const winRef = useRef(0);
  const firstRef = useRef(true);
  const toastRef = useRef<any>(null);
  const filtersRef = useRef({ cat, q, sort });
  filtersRef.current = { cat, q, sort };

  useEffect(() => {
    api('/api/v1/evercart/config').then((c: Config) => setConfig(c)).catch(() => setError('Could not load store config'));
    return () => { if (toastRef.current) clearTimeout(toastRef.current); };
  }, []);

  const fetchPage = (reset: boolean) => {
    if (!reset && (loadingRef.current || !moreRef.current)) return;
    const gen = reset ? ++genRef.current : genRef.current;
    const offset = reset ? 0 : nextRef.current;
    const f = filtersRef.current;
    let qs = `offset=${offset}&limit=40`;
    if (f.cat !== 'All') qs += `&category=${encodeURIComponent(f.cat)}`;
    if (f.q) qs += `&q=${encodeURIComponent(f.q)}`;
    qs += `&sort=${encodeURIComponent(f.sort)}`;
    loadingRef.current = true;
    setLoading(true);
    setError('');
    api(`/api/v1/evercart/products?${qs}`)
      .then((d: any) => {
        if (gen !== genRef.current) return;
        const got: Product[] = d.items || [];
        setItems((prev) => {
          const baseList = reset ? [] : prev;
          const seen = new Set(baseList.map((i) => i.id));
          return baseList.concat(got.filter((i) => !seen.has(i.id)));
        });
        nextRef.current = offset + got.length;
        moreRef.current = !!d.hasMore && got.length > 0;
        setHasMore(moreRef.current);
        setTotal(d.total || 0);
      })
      .catch(() => { if (gen === genRef.current) setError('Could not load products'); })
      .finally(() => {
        if (gen === genRef.current) { loadingRef.current = false; setLoading(false); }
      });
  };

  useEffect(() => {
    const v = qInput.trim();
    if (v === q) return;
    const id = setTimeout(() => setQ(v), 300);
    return () => clearTimeout(id);
  }, [qInput]);

  useEffect(() => {
    moreRef.current = true;
    if (firstRef.current) firstRef.current = false;
    else { setItems([]); setGridKey((k) => k + 1); winRef.current = 0; setWin(0); }
    fetchPage(true);
  }, [cat, q, sort]);

  const rows = useMemo(() => {
    const out: Product[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols));
    return out;
  }, [items, cols]);

  const addToCart = useCallback((p: Product, n: number) => {
    setOrder(null);
    setCart((prev) => {
      const i = prev.findIndex((l) => l.p.id === p.id);
      if (i < 0) return prev.concat([{ p, qty: n }]);
      const next = prev.slice();
      next[i] = { p: next[i].p, qty: next[i].qty + n };
      return next;
    });
    setToast(`Added ${n} × ${p.title}`);
    if (toastRef.current) clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => { toastRef.current = null; setToast(''); }, 1600);
  }, []);
  const openPdp = useCallback((p: Product) => {
    setPdp(p); setGIdx(0); setQty(1);
    api(`/api/v1/evercart/products/${p.id}`).then((d: Product) => setPdp((cur) => (cur && cur.id === d.id ? d : cur))).catch(() => {});
  }, []);
  const changeQty = (id: string, d: number) =>
    setCart((prev) => prev.map((l) => (l.p.id === id ? { p: l.p, qty: l.qty + d } : l)).filter((l) => l.qty > 0));
  const removeLine = (id: string) => setCart((prev) => prev.filter((l) => l.p.id !== id));

  const onScroll = (e: any) => {
    const d = e.detail || {};
    const top = d.scrollTop || 0;
    const s = Math.max(0, Math.floor((top - headH) / stride) - 2);
    if (s !== winRef.current) { winRef.current = s; setWin(s); }
    const contentH = d.scrollHeight || headH + rows.length * stride + 120;
    if (contentH - top - H < 1400) fetchPage(false);
  };

  const count = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = cart.reduce((s, l) => s + l.qty * l.p.priceCents, 0);
  const discount = promo && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0));
  const grand = subtotal - discount + tax;

  const applyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (config && code && code === config.discountCode.toUpperCase()) {
      setPromo(config.discountCode); setPromoMsg(`${config.discountCode} applied — ${config.discountPct}% off`);
    } else {
      setPromo(''); setPromoMsg('Invalid promo code');
    }
  };
  const checkout = () => {
    if (!cart.length || busy) return;
    setBusy(true); setCheckoutErr('');
    const body: any = { items: cart.map((l) => ({ productId: l.p.id, quantity: l.qty })) };
    if (promo) body.promoCode = promo;
    api('/api/v1/evercart/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r: any) => {
        setOrder({ orderId: r.orderId, totalCents: r.totalCents, promoApplied: !!r.promoApplied });
        setCart([]); setPromo(''); setPromoMsg('');
      })
      .catch(() => setCheckoutErr('Checkout failed. Please try again.'))
      .finally(() => setBusy(false));
  };

  const cats = config?.categories?.length ? config.categories : DEFAULT_CATS;
  const sortLabel = SORTS.find((s) => s.key === sort)?.label || 'Featured';
  const toggleTheme = () => { const m = mode === 'light' ? 'dark' : 'light'; setMode(m); saveTheme(m); };
  const pdpW = Math.min(W, 720);
  const galW = pdpW - pad * 2;
  const gallery = pdp ? [bmp(pdp.id, 'main', 512), bmp(pdp.id, 'angle-2', 512), bmp(pdp.id, 'angle-3', 512)] : [];
  const border = { borderWidth: '1px', borderStyle: 'solid', borderColor: t.border };
  const wEnd = Math.min(rows.length, win + winRows);
  const wStart = Math.min(win, wEnd);

  return (
    <view style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', backgroundColor: t.bg, position: 'relative' }}>
      <view data-testid="screen-storefront" style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%' }}>
        <view style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: `12px ${pad}px`, backgroundColor: t.surface, borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: t.border }}>
          <view style={{ ...ROW, justifyContent: 'space-between' }}>
            <text style={{ color: t.text, fontSize: '24px', fontWeight: '800' }}>Ever<text style={{ color: t.primary }}>Cart</text></text>
            <view style={{ ...ROW, gap: '8px' }}>
              <view data-testid="btn-theme" bindtap={toggleTheme} style={{ width: '40px', height: '40px', borderRadius: '20px', backgroundColor: t.soft, ...CENTER }}>
                <text style={{ fontSize: '18px', color: t.text }}>{mode === 'light' ? '☾' : '☀'}</text>
              </view>
              <view data-testid="btn-open-cart" accessibility-element={true} accessibility-label="Open cart" bindtap={() => setCartOpen(true)}
                style={{ height: '40px', padding: '0px 12px', borderRadius: '20px', backgroundColor: t.primary, ...ROW, gap: '6px' }}>
                <text style={{ color: '#FFFFFF', fontSize: '15px', fontWeight: '700' }}>🛒 Cart</text>
                <view style={{ minWidth: '22px', height: '22px', borderRadius: '11px', backgroundColor: '#FFFFFF', ...CENTER, padding: '0px 6px' }}>
                  <text data-testid="cart-badge" style={{ color: mode === 'light' ? '#1D4ED8' : '#1E40AF', fontSize: '12px', fontWeight: '800' }}>{String(count)}</text>
                </view>
              </view>
            </view>
          </view>
          <view style={{ ...ROW, gap: '8px' }}>
            <view style={{ flex: 1, height: '40px', borderRadius: '12px', backgroundColor: t.bg, ...border, ...ROW, padding: '0px 12px' }}>
              <text style={{ color: t.sub, fontSize: '14px', marginRight: '6px' }}>⌕</text>
              <input data-testid="input-search" placeholder="Search products" bindinput={(e: any) => setQInput(e.detail.value)}
                style={{ flex: 1, height: '38px', fontSize: '15px', color: t.text }} />
            </view>
            <view data-testid="select-sort" accessibility-element={true} accessibility-label={`Sort: ${sortLabel}`} bindtap={() => setSortOpen(!sortOpen)}
              style={{ height: '40px', padding: '0px 12px', borderRadius: '12px', backgroundColor: t.soft, ...ROW }}>
              <text style={{ color: t.text, fontSize: '13px', fontWeight: '600' }}>{`${sortLabel} ▾`}</text>
            </view>
          </view>
          {sortOpen ? (
            <view style={{ display: 'flex', flexDirection: 'column', borderRadius: '12px', backgroundColor: t.bg, ...border, overflow: 'hidden' }}>
              {SORTS.map((s) => (
                <view key={s.key} data-testid={`sort-option-${s.key}`} bindtap={() => { setSort(s.key); setSortOpen(false); }}
                  style={{ padding: '12px 14px', backgroundColor: s.key === sort ? t.soft : 'transparent' }}>
                  <text style={{ color: s.key === sort ? t.primary : t.text, fontSize: '14px', fontWeight: '600' }}>{s.label}</text>
                </view>
              ))}
            </view>
          ) : null}
        </view>

        <scroll-view key={`grid-${gridKey}`} data-testid="product-grid" scroll-y lower-threshold={900} scroll-event-throttle={32}
          bindscrolltolower={() => fetchPage(false)} bindscroll={onScroll}
          style={{ flex: 1, height: '100%' }}>
          <view style={{ display: 'flex', flexDirection: 'column', padding: `${pad}px` }}>
            <view data-testid="hero-banner" style={{ height: `${heroH}px`, marginBottom: `${gap}px`, borderRadius: '18px', overflow: 'hidden', position: 'relative', backgroundColor: t.ph }}>
              {config ? <image src={asset(config.heroBanner.imageUrl)} mode="aspectFill" style={{ width: '100%', height: `${heroH}px` }} /> : null}
              <view style={{ position: 'absolute', left: '0px', right: '0px', bottom: '0px', padding: '16px', backgroundColor: 'rgba(2,6,23,0.55)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <text style={{ color: '#FFFFFF', fontSize: '20px', fontWeight: '800' }}>{config?.heroBanner.title || 'Loading…'}</text>
                <text text-maxline="2" style={{ color: '#E2E8F0', fontSize: '13px' }}>{config?.heroBanner.subtitle || ''}</text>
              </view>
            </view>
            <scroll-view scroll-x style={{ width: '100%', height: '40px', marginBottom: `${gap}px` }}>
              <view style={{ display: 'flex', flexDirection: 'row', gap: '8px' }}>
                {cats.map((c) => (
                  <view key={c} data-testid={`cat-chip-${c.toLowerCase()}`} accessibility-element={true} accessibility-label={c} bindtap={() => setCat(c)}
                    style={{ height: '36px', padding: '0px 16px', borderRadius: '18px', ...CENTER, backgroundColor: c === cat ? t.primary : t.surface, ...border, borderColor: c === cat ? t.primary : t.border }}>
                    <text style={{ color: c === cat ? '#FFFFFF' : t.text, fontSize: '14px', fontWeight: '600' }}>{c}</text>
                  </view>
                ))}
              </view>
            </scroll-view>
            <text style={{ color: t.sub, fontSize: '13px', height: '18px', marginBottom: `${gap}px` }}>{loading && !items.length ? 'Loading products…' : `${total} products${cat !== 'All' ? ` in ${cat}` : ''}${q ? ` for “${q}”` : ''}`}</text>
            {wStart > 0 ? <view style={{ height: `${wStart * stride}px` }} /> : null}
            {rows.slice(wStart, wEnd).map((r, i) => (
              <view key={`row-${wStart + i}`} style={{ display: 'flex', flexDirection: 'row', gap: `${gap}px`, height: `${stride - gap}px`, marginBottom: `${gap}px` }}>
                {r.map((p) => <Card key={p.id} p={p} w={cardW} t={t} onOpen={openPdp} onAdd={addToCart} />)}
              </view>
            ))}
            {wEnd < rows.length ? <view style={{ height: `${(rows.length - wEnd) * stride}px` }} /> : null}
            {error ? <Btn id="btn-retry" label={`${error} — Retry`} t={t} onTap={() => fetchPage(!items.length)} /> : null}
            {!loading && !error && !items.length ? <text style={{ color: t.sub, fontSize: '15px', textAlign: 'center', padding: '24px' }}>No products match your filters.</text> : null}
            {hasMore && items.length ? (
              <Btn id="btn-load-more" label={loading ? 'Loading…' : 'Load more'} t={t} onTap={() => fetchPage(false)} />
            ) : items.length ? <text style={{ color: t.sub, fontSize: '13px', textAlign: 'center', padding: '12px' }}>You've reached the end</text> : null}
          </view>
        </scroll-view>
      </view>

      {pdp ? (
        <view data-testid="screen-pdp" style={{ position: 'absolute', top: '0px', left: '0px', right: '0px', bottom: '0px', backgroundColor: t.bg, display: 'flex', flexDirection: 'column' }}>
          <view style={{ ...ROW, justifyContent: 'space-between', padding: `10px ${pad}px`, backgroundColor: t.surface, borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: t.border }}>
            <Btn id="btn-pdp-back" label="‹ Back" t={t} onTap={() => setPdp(null)} />
            <view bindtap={() => setCartOpen(true)} style={{ padding: '8px 12px', borderRadius: '12px', backgroundColor: t.soft }}>
              <text style={{ color: t.text, fontSize: '14px', fontWeight: '700' }}>{`🛒 ${count}`}</text>
            </view>
          </view>
          <scroll-view scroll-y style={{ flex: 1, height: '100%' }}>
            <view style={{ display: 'flex', flexDirection: 'column', gap: '14px', padding: `${pad}px`, width: `${pdpW}px`, alignSelf: 'center' }}>
              <view style={{ width: `${galW}px`, height: `${galW}px`, borderRadius: '18px', overflow: 'hidden', backgroundColor: t.ph }}>
                <image key={gallery[gIdx]} data-testid="pdp-main-image" src={gallery[gIdx]} mode="aspectFill" style={{ width: `${galW}px`, height: `${galW}px` }} />
              </view>
              <view style={{ display: 'flex', flexDirection: 'row', gap: '10px' }}>
                {gallery.map((g, i) => (
                  <view key={g} data-testid={`pdp-thumb-${i}`} accessibility-element={true} accessibility-label={`Image ${i + 1}`} bindtap={() => setGIdx(i)}
                    style={{ width: '72px', height: '72px', borderRadius: '12px', overflow: 'hidden', backgroundColor: t.ph, borderWidth: '2px', borderStyle: 'solid', borderColor: i === gIdx ? t.primary : t.border }}>
                    <image src={g} mode="aspectFill" style={{ width: '68px', height: '68px' }} />
                  </view>
                ))}
              </view>
              <view style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <text style={{ color: t.sub, fontSize: '12px', fontWeight: '700' }}>{`${pdp.brand.toUpperCase()} · ${pdp.category}`}</text>
                <text style={{ color: t.text, fontSize: '24px', fontWeight: '800' }}>{pdp.title}</text>
                <text style={{ color: t.sub, fontSize: '13px' }}>{`SKU ${pdp.sku}`}</text>
                <view style={{ ...ROW, gap: '12px' }}>
                  <text style={{ color: t.text, fontSize: '26px', fontWeight: '800' }}>{fmt(pdp.priceCents)}</text>
                  <text style={{ color: t.star, fontSize: '14px' }}>{`★ ${pdp.rating.toFixed(1)} (${pdp.reviewCount})`}</text>
                </view>
                <text style={{ color: pdp.inStock ? t.ok : '#DC2626', fontSize: '14px', fontWeight: '700' }}>{pdp.inStock ? '● In stock' : '● Out of stock'}</text>
              </view>
              <text style={{ color: t.text, fontSize: '15px', lineHeight: '22px' }}>{pdp.description || pdp.summary || ''}</text>
              {pdp.specs && pdp.specs.length ? (
                <view style={{ display: 'flex', flexDirection: 'column', borderRadius: '12px', backgroundColor: t.surface, ...border }}>
                  {pdp.specs.map((s, i) => (
                    <view key={`${s.label}-${i}`} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', padding: '10px 14px', borderTopWidth: i ? '1px' : '0px', borderTopStyle: 'solid', borderTopColor: t.border }}>
                      <text style={{ color: t.sub, fontSize: '14px' }}>{s.label}</text>
                      <text style={{ color: t.text, fontSize: '14px', fontWeight: '600' }}>{s.value}</text>
                    </view>
                  ))}
                </view>
              ) : null}
              <view style={{ ...ROW, gap: '12px' }}>
                <view style={{ ...ROW, borderRadius: '12px', backgroundColor: t.surface, ...border }}>
                  <view data-testid="pdp-qty-dec" bindtap={() => setQty((v) => Math.max(1, v - 1))} style={{ width: '44px', height: '44px', ...CENTER }}>
                    <text style={{ color: t.text, fontSize: '20px', fontWeight: '700' }}>−</text>
                  </view>
                  <text data-testid="pdp-qty-value" style={{ color: t.text, fontSize: '16px', fontWeight: '700', width: '32px', textAlign: 'center' }}>{String(qty)}</text>
                  <view data-testid="pdp-qty-inc" bindtap={() => setQty((v) => Math.min(99, v + 1))} style={{ width: '44px', height: '44px', ...CENTER }}>
                    <text style={{ color: t.text, fontSize: '20px', fontWeight: '700' }}>+</text>
                  </view>
                </view>
                <Btn id="btn-pdp-add-cart" label="Add to Cart" primary t={t} disabled={!pdp.inStock} onTap={() => addToCart(pdp, qty)} style={{ flex: 1 }} />
              </view>
            </view>
          </scroll-view>
        </view>
      ) : null}

      {toast ? (
        <view style={{ position: 'absolute', left: '16px', right: '16px', bottom: '24px', padding: '12px 16px', borderRadius: '12px', backgroundColor: '#0F172A' }}>
          <text text-maxline="1" style={{ color: '#FFFFFF', fontSize: '14px', fontWeight: '600' }}>{toast}</text>
        </view>
      ) : null}

      {cartOpen ? (
        <view style={{ position: 'absolute', top: '0px', left: '0px', right: '0px', bottom: '0px', backgroundColor: t.scrim, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
          <view bindtap={() => setCartOpen(false)} style={{ flex: 1, width: '100%' }} />
          <view data-testid="drawer-cart" style={{ width: `${Math.min(W, 640)}px`, maxHeight: `${Math.round(H * 0.88)}px`, backgroundColor: t.surface, borderTopLeftRadius: '22px', borderTopRightRadius: '22px', display: 'flex', flexDirection: 'column', padding: `14px ${pad}px 20px ${pad}px`, gap: '12px' }}>
            <view style={{ ...ROW, justifyContent: 'space-between' }}>
              <text style={{ color: t.text, fontSize: '20px', fontWeight: '800' }}>{`Your Cart (${count})`}</text>
              <view data-testid="btn-close-cart" bindtap={() => setCartOpen(false)} style={{ width: '36px', height: '36px', borderRadius: '18px', backgroundColor: t.soft, ...CENTER }}>
                <text style={{ color: t.text, fontSize: '16px' }}>✕</text>
              </view>
            </view>
            {order ? (
              <view data-testid="order-confirmation" style={{ padding: '12px', borderRadius: '12px', backgroundColor: mode === 'light' ? '#DCFCE7' : '#14381F', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <text style={{ color: t.ok, fontSize: '15px', fontWeight: '800' }}>Order confirmed ✓</text>
                <text data-testid="order-confirmation-id" style={{ color: t.text, fontSize: '15px', fontWeight: '700' }}>{order.orderId}</text>
                <text style={{ color: t.sub, fontSize: '13px' }}>{`Charged ${fmt(order.totalCents)}${order.promoApplied ? ' · promo applied' : ''}`}</text>
              </view>
            ) : null}
            <scroll-view scroll-y style={{ maxHeight: `${Math.round(H * 0.38)}px` }}>
              <view style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {!cart.length ? <text style={{ color: t.sub, fontSize: '14px', padding: '12px 0px' }}>Your cart is empty.</text> : null}
                {cart.map((l) => (
                  <view key={l.p.id} data-testid={`cart-line-${l.p.id}`} style={{ ...ROW, gap: '10px' }}>
                    <view style={{ width: '56px', height: '56px', borderRadius: '10px', overflow: 'hidden', backgroundColor: t.ph }}>
                      <image src={bmp(l.p.id, 'main', 256)} mode="aspectFill" style={{ width: '56px', height: '56px' }} />
                    </view>
                    <view style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <text text-maxline="1" style={{ color: t.text, fontSize: '14px', fontWeight: '600' }}>{l.p.title}</text>
                      <text style={{ color: t.sub, fontSize: '13px' }}>{fmt(l.p.priceCents)}</text>
                    </view>
                    <view style={{ ...ROW, gap: '6px' }}>
                      <view data-testid={`cart-dec-${l.p.id}`} bindtap={() => changeQty(l.p.id, -1)} style={{ width: '30px', height: '30px', borderRadius: '8px', backgroundColor: t.soft, ...CENTER }}><text style={{ color: t.text, fontSize: '16px' }}>−</text></view>
                      <text style={{ color: t.text, fontSize: '14px', fontWeight: '700', width: '22px', textAlign: 'center' }}>{String(l.qty)}</text>
                      <view data-testid={`cart-inc-${l.p.id}`} bindtap={() => changeQty(l.p.id, 1)} style={{ width: '30px', height: '30px', borderRadius: '8px', backgroundColor: t.soft, ...CENTER }}><text style={{ color: t.text, fontSize: '16px' }}>+</text></view>
                      <view data-testid={`cart-remove-${l.p.id}`} bindtap={() => removeLine(l.p.id)} style={{ padding: '6px' }}><text style={{ color: '#DC2626', fontSize: '13px', fontWeight: '700' }}>Remove</text></view>
                    </view>
                  </view>
                ))}
              </view>
            </scroll-view>
            <view style={{ ...ROW, gap: '8px' }}>
              <view style={{ flex: 1, height: '44px', borderRadius: '12px', backgroundColor: t.bg, ...border, padding: '0px 12px', display: 'flex', justifyContent: 'center' }}>
                <input data-testid="input-promo" placeholder="Promo code" bindinput={(e: any) => setPromoInput(e.detail.value)} style={{ height: '42px', fontSize: '15px', color: t.text }} />
              </view>
              <Btn id="btn-apply-promo" label="Apply" t={t} onTap={applyPromo} />
            </view>
            {promoMsg ? <text data-testid="promo-message" style={{ color: promo ? t.ok : '#DC2626', fontSize: '13px', fontWeight: '600' }}>{promoMsg}</text> : null}
            <view style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: t.border }}>
              {[
                ['Subtotal', fmt(subtotal), 'cart-subtotal'],
                ...(discount ? [[`Discount (${promo})`, `−${fmt(discount)}`, 'cart-discount']] : []),
                [`Tax (${((config?.taxRate ?? 0) * 100).toFixed(2)}%)`, fmt(tax), 'cart-tax'],
              ].map(([k, v, id]) => (
                <view key={id} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between' }}>
                  <text style={{ color: t.sub, fontSize: '14px' }}>{k}</text>
                  <text data-testid={id} style={{ color: id === 'cart-discount' ? t.ok : t.text, fontSize: '14px', fontWeight: '600' }}>{v}</text>
                </view>
              ))}
              <view style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', marginTop: '4px' }}>
                <text style={{ color: t.text, fontSize: '17px', fontWeight: '800' }}>Total</text>
                <text data-testid="cart-total" style={{ color: t.text, fontSize: '17px', fontWeight: '800' }}>{fmt(grand)}</text>
              </view>
            </view>
            {checkoutErr ? <text style={{ color: '#DC2626', fontSize: '13px' }}>{checkoutErr}</text> : null}
            <Btn id="btn-checkout" label={busy ? 'Placing order…' : 'Checkout'} primary t={t} disabled={!cart.length || busy} onTap={checkout} />
          </view>
        </view>
      ) : null}
    </view>
  );
}

root.render(<App />);
