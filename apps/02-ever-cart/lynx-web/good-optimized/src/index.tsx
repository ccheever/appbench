import { root, useState, useEffect, useMemo, useRef, useCallback, memo } from '@lynx-js/react';

interface Spec { label: string; value: string }
interface Product {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary?: string;
  description?: string; specs?: Spec[]; imageUrl?: string; galleryUrls?: string[]; accentHex?: string;
}
interface Config {
  currency: string; taxRate: number; featuredCategory: string; discountCode: string; discountPct: number;
  categories: string[]; heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
}
interface Line { item: Product; qty: number }
interface Order {
  orderId: string; acceptedAt: string; promoApplied: boolean; subtotalCents: number;
  discountCents: number; taxCents: number; totalCents: number;
}
type Theme = typeof THEMES.light;

function env() {
  const gp = (globalThis as any).lynx?.__globalProps ?? {};
  return {
    base: String(gp.fixtureBaseUrl || 'http://127.0.0.1:4747').replace(/\/+$/, ''),
    nonce: String(gp.runNonce || 'dev-local'),
  };
}
function api<T>(path: string, init: any = {}): Promise<T> {
  const { base, nonce } = env();
  return fetch(base + path, {
    ...init,
    headers: { ...(init.headers || {}), 'X-AppBench-Run-Nonce': nonce },
  }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });
}
function asset(path: string, size?: number) {
  const { base, nonce } = env();
  const sep = path.includes('?') ? '&' : '?';
  return `${base}${path}${sep}${size ? `size=${size}&` : ''}nonce=${encodeURIComponent(nonce)}`;
}
const pimg = (id: string, view: string, size: number) => asset(`/assets/product/${id}/${view}.bmp`, size);
function money(cents: number) {
  const v = Math.abs(Math.round(cents));
  const d = String(Math.floor(v / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}$${d}.${String(v % 100).padStart(2, '0')}`;
}
const store = {
  get(k: string) { try { return typeof localStorage !== 'undefined' ? localStorage.getItem(k) : null; } catch { return null; } },
  set(k: string, v: string) { try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const SORTS = [
  { key: 'featured', label: 'Featured' },
  { key: 'price_asc', label: 'Price: Low→High' },
  { key: 'price_desc', label: 'Price: High→Low' },
  { key: 'rating', label: 'Rating' },
];
const DEFAULT_CATS = ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
const VIEWS = ['main', 'angle-2', 'angle-3'];
const PAD = 16, GAP = 12, INFO_H = 150, HERO_H = 180, GRID_TOP = PAD + HERO_H + 20, PAGE = 40;
const BADGE: Record<string, string> = { Featured: '#2563EB', New: '#059669', 'Best Seller': '#D97706' };

const THEMES = {
  light: { bg: '#F4F6FB', surface: '#FFFFFF', text: '#0F172A', sub: '#64748B', border: '#E2E8F0', primary: '#2563EB', soft: '#E8EEFF', ph: '#E5E7EB', ok: '#059669', bad: '#DC2626' },
  dark: { bg: '#0B1020', surface: '#151B2E', text: '#F1F5F9', sub: '#94A3B8', border: '#27314B', primary: '#3B82F6', soft: '#1E2A4A', ph: '#1F2937', ok: '#34D399', bad: '#F87171' },
};

const SI = (globalThis as any).SystemInfo;
const INIT_W = SI?.pixelWidth ? SI.pixelWidth / (SI.pixelRatio || 1) : 390;
const INIT_H = SI?.pixelHeight ? SI.pixelHeight / (SI.pixelRatio || 1) : 800;

const txt = (size: number, color: string, weight = '400', extra: any = {}) =>
  ({ fontSize: `${size}px`, color, fontWeight: weight, ...extra });
const btn = (bg: string, extra: any = {}) => ({
  display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  backgroundColor: bg, borderRadius: '10px', ...extra,
});
const FILL = { position: 'absolute', top: '0px', left: '0px', right: '0px', bottom: '0px' };

const ProductCard = memo(function ProductCard({ p, w, c, onOpen, onAdd }: {
  p: Product; w: number; c: Theme; onOpen: (p: Product) => void; onAdd: (p: Product, n: number) => void;
}) {
  return (
    <view data-testid={`product-card-${p.id}`} bindtap={() => onOpen(p)}
      style={{ width: `${w}px`, height: `${w + INFO_H}px`, backgroundColor: c.surface, borderRadius: '14px', overflow: 'hidden', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, display: 'flex', flexDirection: 'column' }}>
      <view style={{ width: `${w}px`, height: `${w}px`, backgroundColor: c.ph, position: 'relative' }}>
        <image src={pimg(p.id, 'main', 256)} mode="aspectFill" style={{ width: `${w}px`, height: `${w}px` }} />
        {p.badge ? (
          <view style={{ position: 'absolute', top: '8px', left: '8px', backgroundColor: BADGE[p.badge] || '#7C3AED', borderRadius: '6px', padding: '3px 8px' }}>
            <text style={txt(11, '#FFFFFF', '700')}>{p.badge}</text>
          </view>
        ) : null}
        {!p.inStock ? (
          <view style={{ position: 'absolute', bottom: '8px', right: '8px', backgroundColor: 'rgba(15,23,42,0.8)', borderRadius: '6px', padding: '3px 8px' }}>
            <text style={txt(11, '#FFFFFF', '600')}>Sold out</text>
          </view>
        ) : null}
      </view>
      <view style={{ padding: '10px', display: 'flex', flexDirection: 'column', flex: 1 }}>
        <text text-maxline="1" style={txt(11, c.sub, '600', { textTransform: 'uppercase', letterSpacing: '0.5px' })}>{p.brand} · {p.category}</text>
        <view style={{ height: '38px', marginTop: '2px' }}>
          <text text-maxline="2" style={txt(14, c.text, '600', { lineHeight: '19px' })}>{p.title}</text>
        </view>
        <text style={txt(12, c.sub, '400', { marginTop: '4px' })}>
          <text style={txt(12, '#F59E0B')}>★ </text>{p.rating.toFixed(1)} ({p.reviewCount})
        </text>
        <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto' }}>
          <text style={txt(16, c.text, '800')}>{money(p.priceCents)}</text>
          <view data-testid={`btn-quick-add-${p.id}`} catchtap={() => p.inStock && onAdd(p, 1)}
            style={btn(p.inStock ? c.primary : c.ph, { padding: '7px 14px' })}>
            <text style={txt(13, p.inStock ? '#FFFFFF' : c.sub, '700')}>{p.inStock ? 'Add' : 'Out'}</text>
          </view>
        </view>
      </view>
    </view>
  );
});

function App() {
  const [dark, setDark] = useState(store.get('evercart-theme') === 'dark');
  const c = dark ? THEMES.dark : THEMES.light;
  const [width, setWidth] = useState(INIT_W);
  const [viewH, setViewH] = useState(INIT_H);
  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('All');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('featured');
  const [sortOpen, setSortOpen] = useState(false);
  const [gridKey, setGridKey] = useState(0);
  const [startRow, setStartRow] = useState(0);
  const [pdp, setPdp] = useState<Product | null>(null);
  const [gIdx, setGIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [cart, setCart] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoMsg, setPromoMsg] = useState('');
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState('');
  const [toast, setToast] = useState('');

  const reqRef = useRef(0);
  const offsetRef = useRef(0);
  const loadingRef = useRef(false);
  const hasMoreRef = useRef(true);
  const itemsRef = useRef<Product[]>([]);
  const startRowRef = useRef(0);
  const firstRunRef = useRef(true);
  const toastTimer = useRef<any>(null);
  const paramsRef = useRef({ category, query, sort });
  paramsRef.current = { category, query, sort };

  const cols = width >= 1200 ? 4 : width >= 900 ? 3 : 2;
  const contentW = Math.min(width, 1280);
  const sidePad = Math.max(0, (width - contentW) / 2);
  const cardW = Math.max(120, Math.floor((contentW - PAD * 2 - GAP * (cols - 1)) / cols));
  const rowH = cardW + INFO_H + GAP;

  useEffect(() => { store.set('evercart-theme', dark ? 'dark' : 'light'); }, [dark]);

  useEffect(() => {
    api<Config>('/api/v1/evercart/config').then(setConfig).catch(() => setError('Could not load store config'));
  }, []);

  useEffect(() => {
    const q = searchText.trim();
    if (q === query) return;
    const t = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const loadPage = (reset: boolean) => {
    if (!reset && (loadingRef.current || !hasMoreRef.current)) return;
    const id = reset ? ++reqRef.current : reqRef.current;
    const offset = reset ? 0 : offsetRef.current;
    const { category: cat, query: q, sort: s } = paramsRef.current;
    const p = [`offset=${offset}`, `limit=${PAGE}`];
    if (cat && cat !== 'All') p.push(`category=${encodeURIComponent(cat)}`);
    if (q) p.push(`q=${encodeURIComponent(q)}`);
    p.push(`sort=${encodeURIComponent(s)}`);
    loadingRef.current = true;
    setLoading(true);
    setError('');
    if (reset) { itemsRef.current = []; setItems([]); hasMoreRef.current = true; setHasMore(true); }
    api<{ total: number; offset: number; hasMore: boolean; items: Product[] }>(`/api/v1/evercart/products?${p.join('&')}`)
      .then((d) => {
        if (id !== reqRef.current) return;
        const got = d.items || [];
        const seen = new Set(itemsRef.current.map((i) => i.id));
        const next = itemsRef.current.concat(got.filter((i) => !seen.has(i.id)));
        itemsRef.current = next;
        offsetRef.current = offset + got.length;
        hasMoreRef.current = !!d.hasMore && got.length > 0;
        setItems(next);
        setHasMore(hasMoreRef.current);
      })
      .catch(() => { if (id === reqRef.current) setError('Could not load products'); })
      .finally(() => {
        if (id === reqRef.current) { loadingRef.current = false; setLoading(false); }
      });
  };

  useEffect(() => {
    loadPage(true);
    if (firstRunRef.current) { firstRunRef.current = false; return; }
    startRowRef.current = 0;
    setStartRow(0);
    setGridKey((k) => k + 1);
  }, [category, query, sort]);

  const rows = useMemo(() => {
    const out: Product[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols));
    return out;
  }, [items, cols]);
  const contentH = GRID_TOP + rows.length * rowH;
  const first = Math.max(0, startRow - 1);
  const last = Math.min(rows.length - 1, startRow + Math.ceil(viewH / rowH) + 2);

  const onScroll = (e: any) => {
    const st = Number(e?.detail?.scrollTop ?? 0);
    const r = Math.max(0, Math.floor((st - GRID_TOP) / rowH));
    if (r !== startRowRef.current) { startRowRef.current = r; setStartRow(r); }
    if (st + viewH > contentH - 1400) loadPage(false);
  };

  const showToast = useCallback((t: string) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => { toastTimer.current = null; setToast(''); }, 1600);
  }, []);
  const addToCart = useCallback((p: Product, n: number) => {
    setCart((prev) => {
      const ex = prev.find((l) => l.item.id === p.id);
      if (ex) return prev.map((l) => (l.item.id === p.id ? { ...l, qty: l.qty + n } : l));
      return prev.concat({ item: p, qty: n });
    });
    setOrder(null);
    showToast(`Added ${n} × ${p.title}`);
  }, []);
  const changeQty = (id: string, d: number) =>
    setCart((prev) => prev.map((l) => (l.item.id === id ? { ...l, qty: l.qty + d } : l)).filter((l) => l.qty > 0));
  const removeLine = (id: string) => setCart((prev) => prev.filter((l) => l.item.id !== id));

  const openPdp = useCallback((p: Product) => {
    setPdp(p); setGIdx(0); setQty(1);
    api<Product>(`/api/v1/evercart/products/${encodeURIComponent(p.id)}`)
      .then((full) => setPdp((cur) => (cur && cur.id === full.id ? { ...cur, ...full } : cur)))
      .catch(() => {});
  }, []);

  const count = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = cart.reduce((s, l) => s + l.qty * l.item.priceCents, 0);
  const discount = promoApplied && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0));
  const summary = order && cart.length === 0
    ? { sub: order.subtotalCents, disc: order.discountCents, tax: order.taxCents, total: order.totalCents }
    : { sub: subtotal, disc: discount, tax, total: subtotal - discount + tax };

  const applyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (config && code && code === config.discountCode.toUpperCase()) {
      setPromoApplied(true); setPromoMsg(`${config.discountCode} applied — ${config.discountPct}% off`);
    } else {
      setPromoApplied(false); setPromoMsg(code ? 'Invalid promo code' : 'Enter a promo code');
    }
  };
  const checkout = () => {
    if (busy || cart.length === 0) return;
    setBusy(true); setCheckoutErr('');
    const body: any = { items: cart.map((l) => ({ productId: l.item.id, quantity: l.qty })) };
    if (promoApplied && config) body.promoCode = config.discountCode;
    api<Order>('/api/v1/evercart/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
      .then((o) => { setOrder(o); setCart([]); setPromoApplied(false); setPromoMsg(''); })
      .catch(() => setCheckoutErr('Checkout failed. Please try again.'))
      .finally(() => setBusy(false));
  };

  const cats = config?.categories?.length ? config.categories : DEFAULT_CATS;
  const sortLabel = SORTS.find((s) => s.key === sort)?.label ?? 'Featured';
  const wide = width >= 900;
  const galleryW = wide ? Math.min(520, Math.floor((contentW - PAD * 3) / 2)) : Math.min(width - PAD * 2, 560);
  const drawerW = Math.min(width, 420);
  const hPad = `${PAD + sidePad}px`;

  return (
    <view bindlayoutchange={(e: any) => { const w = e?.detail?.width; if (w && Math.abs(w - width) > 1) setWidth(w); }}
      style={{ position: 'relative', width: '100%', height: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: c.bg, overflow: 'hidden' }}>
      <view data-testid="screen-storefront" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: '0px', width: '100%' }}>
        <view style={{ backgroundColor: c.surface, borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: c.border, paddingLeft: hPad, paddingRight: hPad, paddingTop: '10px', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
          <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', height: '44px' }}>
            <text style={txt(22, c.text, '800', { flex: 1, letterSpacing: '-0.5px' })}>Ever<text style={txt(22, c.primary, '800')}>Cart</text></text>
            <view data-testid="btn-theme" bindtap={() => setDark(!dark)} style={btn(c.soft, { width: '40px', height: '40px', marginRight: '8px' })}>
              <text style={txt(18, c.text)}>{dark ? '☀' : '☾'}</text>
            </view>
            <view data-testid="btn-open-cart" bindtap={() => setCartOpen(true)} style={btn(c.primary, { height: '40px', padding: '0 14px' })}>
              <text style={txt(15, '#FFFFFF', '700')}>Cart</text>
              <view style={{ marginLeft: '8px', minWidth: '22px', height: '22px', borderRadius: '11px', backgroundColor: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px' }}>
                <text data-testid="cart-badge" style={txt(12, c.primary, '800')}>{String(count)}</text>
              </view>
            </view>
          </view>
          <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '8px' }}>
            <view style={{ flex: 1, height: '40px', borderRadius: '10px', backgroundColor: c.bg, borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: '12px', paddingRight: '12px' }}>
              <text style={txt(14, c.sub, '400', { marginRight: '8px' })}>⌕</text>
              <input data-testid="input-search" placeholder="Search products, brands…" bindinput={(e: any) => setSearchText(e?.detail?.value ?? '')}
                style={{ flex: 1, height: '38px', fontSize: '14px', color: c.text }} />
            </view>
            <view data-testid="select-sort" bindtap={() => setSortOpen(!sortOpen)}
              style={btn(c.soft, { height: '40px', padding: '0 12px', marginLeft: '8px' })}>
              <text style={txt(13, c.text, '600')}>{sortLabel} ▾</text>
            </view>
          </view>
          <scroll-view scroll-x scroll-orientation="horizontal" style={{ width: '100%', height: '52px' }}>
            <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', height: '52px' }}>
              {cats.map((cat) => {
                const on = cat === category;
                return (
                  <view key={cat} data-testid={`cat-chip-${cat.toLowerCase()}`} bindtap={() => setCategory(cat)}
                    style={btn(on ? c.primary : c.soft, { height: '32px', padding: '0 14px', marginRight: '8px', borderRadius: '16px', flexShrink: 0 })}>
                    <text style={txt(13, on ? '#FFFFFF' : c.text, on ? '700' : '500')}>{cat}</text>
                  </view>
                );
              })}
            </view>
          </scroll-view>
        </view>

        <scroll-view key={`grid-${gridKey}`} data-testid="product-grid" scroll-y scroll-orientation="vertical"
          lower-threshold={900} bindscroll={onScroll} bindscrolltolower={() => loadPage(false)}
          bindlayoutchange={(e: any) => { const h = e?.detail?.height; if (h && Math.abs(h - viewH) > 1) setViewH(h); }}
          style={{ flex: 1, minHeight: '0px', width: '100%' }}>
          <view style={{ display: 'flex', flexDirection: 'column', paddingLeft: hPad, paddingRight: hPad, paddingTop: `${PAD}px`, paddingBottom: '40px' }}>
            <view data-testid="hero-banner" style={{ position: 'relative', height: `${HERO_H}px`, borderRadius: '18px', overflow: 'hidden', backgroundColor: c.ph, marginBottom: '20px' }}>
              {config ? <image src={asset(config.heroBanner.imageUrl, wide ? 1024 : 512)} mode="aspectFill" style={{ position: 'absolute', top: '0px', left: '0px', width: '100%', height: `${HERO_H}px` }} /> : null}
              <view style={{ ...FILL, backgroundImage: 'linear-gradient(90deg, rgba(15,23,42,0.85), rgba(15,23,42,0.1))', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '20px' }}>
                <text style={txt(11, '#BFDBFE', '700', { letterSpacing: '1px' })}>FEATURED · {(config?.featuredCategory ?? '').toUpperCase()}</text>
                <text text-maxline="2" style={txt(24, '#FFFFFF', '800', { marginTop: '6px', maxWidth: '520px' })}>{config?.heroBanner.title ?? 'Loading…'}</text>
                <text text-maxline="2" style={txt(14, '#E2E8F0', '400', { marginTop: '4px', maxWidth: '520px' })}>{config?.heroBanner.subtitle ?? ''}</text>
                {config ? (
                  <view bindtap={() => setCategory(config.featuredCategory)} style={btn('#FFFFFF', { alignSelf: 'flex-start', marginTop: '12px', padding: '7px 14px' })}>
                    <text style={txt(13, '#0F172A', '700')}>Shop {config.featuredCategory} →</text>
                  </view>
                ) : null}
              </view>
            </view>

            {first > 0 ? <view style={{ height: `${first * rowH}px` }} /> : null}
            {rows.slice(first, last + 1).map((row, i) => (
              <view key={`r-${first + i}`} style={{ display: 'flex', flexDirection: 'row', height: `${rowH}px` }}>
                {row.map((p, j) => (
                  <view key={p.id} style={{ marginRight: j < cols - 1 ? `${GAP}px` : '0px' }}>
                    <ProductCard p={p} w={cardW} c={c} onOpen={openPdp} onAdd={addToCart} />
                  </view>
                ))}
              </view>
            ))}
            {last < rows.length - 1 ? <view style={{ height: `${(rows.length - 1 - last) * rowH}px` }} /> : null}

            {items.length === 0 && loading ? (
              <view style={{ display: 'flex', flexDirection: 'row', flexWrap: 'wrap' }}>
                {Array.from({ length: cols * 2 }).map((_, i) => (
                  <view key={`sk-${i}`} style={{ width: `${cardW}px`, height: `${cardW + INFO_H}px`, borderRadius: '14px', backgroundColor: c.ph, marginRight: i % cols < cols - 1 ? `${GAP}px` : '0px', marginBottom: `${GAP}px`, opacity: 0.6 }} />
                ))}
              </view>
            ) : null}
            {items.length === 0 && !loading && !error ? (
              <text style={txt(15, c.sub, '500', { textAlign: 'center', padding: '40px' })}>No products match your filters.</text>
            ) : null}
            {error ? (
              <view bindtap={() => loadPage(items.length === 0)} style={btn(c.soft, { padding: '14px', marginTop: '12px' })}>
                <text style={txt(14, c.bad, '600')}>{error} · Tap to retry</text>
              </view>
            ) : null}
            {items.length > 0 ? (
              <text style={txt(13, c.sub, '500', { textAlign: 'center', padding: '16px' })}>
                {loading ? 'Loading more…' : hasMore ? '' : `Showing all ${items.length} products`}
              </text>
            ) : null}
          </view>
        </scroll-view>
      </view>

      {sortOpen ? (
        <view bindtap={() => setSortOpen(false)} style={{ ...FILL, zIndex: 30 }}>
          <view style={{ position: 'absolute', top: '112px', right: hPad, width: '200px', backgroundColor: c.surface, borderRadius: '12px', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, boxShadow: '0 10px 30px rgba(0,0,0,0.2)', padding: '6px', display: 'flex', flexDirection: 'column' }}>
            {SORTS.map((s) => (
              <view key={s.key} data-testid={`sort-opt-${s.key}`} catchtap={() => { setSort(s.key); setSortOpen(false); }}
                style={{ padding: '10px 12px', borderRadius: '8px', backgroundColor: s.key === sort ? c.soft : 'transparent' }}>
                <text style={txt(14, c.text, s.key === sort ? '700' : '500')}>{s.label}</text>
              </view>
            ))}
          </view>
        </view>
      ) : null}

      {pdp ? (
        <view data-testid="screen-pdp" style={{ ...FILL, zIndex: 20, backgroundColor: c.bg, display: 'flex', flexDirection: 'column' }}>
          <view style={{ height: '56px', flexShrink: 0, display: 'flex', flexDirection: 'row', alignItems: 'center', paddingLeft: hPad, paddingRight: hPad, backgroundColor: c.surface, borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: c.border }}>
            <view data-testid="btn-pdp-back" bindtap={() => setPdp(null)} style={btn(c.soft, { height: '38px', padding: '0 14px' })}>
              <text style={txt(14, c.text, '700')}>← Back</text>
            </view>
            <text text-maxline="1" style={txt(15, c.text, '600', { flex: 1, marginLeft: '12px', marginRight: '12px' })}>{pdp.title}</text>
            <view data-testid="btn-pdp-open-cart" bindtap={() => setCartOpen(true)} style={btn(c.primary, { height: '38px', padding: '0 12px' })}>
              <text style={txt(14, '#FFFFFF', '700')}>Cart · {count}</text>
            </view>
          </view>
          <scroll-view scroll-y scroll-orientation="vertical" style={{ flex: 1, minHeight: '0px' }}>
            <view style={{ display: 'flex', flexDirection: wide ? 'row' : 'column', padding: `${PAD}px ${PAD + sidePad}px 32px` }}>
              <view style={{ display: 'flex', flexDirection: 'column', width: `${galleryW}px`, alignSelf: wide ? 'flex-start' : 'center' }}>
                <view style={{ width: `${galleryW}px`, height: `${galleryW}px`, borderRadius: '18px', overflow: 'hidden', backgroundColor: c.ph }}>
                  <image key={`g-${gIdx}`} data-testid="pdp-main-image" src={pimg(pdp.id, VIEWS[gIdx], 512)} mode="aspectFill" style={{ width: `${galleryW}px`, height: `${galleryW}px` }} />
                </view>
                <view style={{ display: 'flex', flexDirection: 'row', marginTop: '12px' }}>
                  {VIEWS.map((v, i) => (
                    <view key={v} data-testid={`pdp-thumb-${i}`} bindtap={() => setGIdx(i)}
                      style={{ width: '72px', height: '72px', borderRadius: '12px', overflow: 'hidden', marginRight: '10px', backgroundColor: c.ph, borderWidth: '2px', borderStyle: 'solid', borderColor: i === gIdx ? c.primary : 'transparent' }}>
                      <image src={pimg(pdp.id, v, 256)} mode="aspectFill" style={{ width: '68px', height: '68px' }} />
                    </view>
                  ))}
                </view>
              </view>
              <view style={{ flex: 1, display: 'flex', flexDirection: 'column', marginLeft: wide ? '28px' : '0px', marginTop: wide ? '0px' : '20px' }}>
                <text style={txt(12, c.sub, '700', { letterSpacing: '0.5px' })}>{pdp.brand.toUpperCase()} · {pdp.category}</text>
                <text style={txt(24, c.text, '800', { marginTop: '6px' })}>{pdp.title}</text>
                <text style={txt(12, c.sub, '500', { marginTop: '4px' })}>SKU {pdp.sku}</text>
                <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '12px' }}>
                  <text style={txt(26, c.text, '800')}>{money(pdp.priceCents)}</text>
                  <text style={txt(14, c.sub, '500', { marginLeft: '14px' })}><text style={txt(14, '#F59E0B')}>★ </text>{pdp.rating.toFixed(1)} · {pdp.reviewCount} reviews</text>
                </view>
                <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '10px' }}>
                  <view style={{ width: '8px', height: '8px', borderRadius: '4px', backgroundColor: pdp.inStock ? c.ok : c.bad, marginRight: '8px' }} />
                  <text data-testid="pdp-stock" style={txt(14, pdp.inStock ? c.ok : c.bad, '600')}>{pdp.inStock ? 'In stock — ships tomorrow' : 'Out of stock'}</text>
                </view>
                <text style={txt(15, c.text, '400', { marginTop: '16px', lineHeight: '22px' })}>{pdp.description || pdp.summary || ''}</text>
                {pdp.specs?.length ? (
                  <view style={{ marginTop: '18px', borderRadius: '12px', overflow: 'hidden', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, backgroundColor: c.surface }}>
                    {pdp.specs.map((s, i) => (
                      <view key={`${s.label}-${i}`} style={{ display: 'flex', flexDirection: 'row', padding: '10px 14px', borderTopWidth: i ? '1px' : '0px', borderTopStyle: 'solid', borderTopColor: c.border }}>
                        <text style={txt(13, c.sub, '600', { width: '120px' })}>{s.label}</text>
                        <text style={txt(13, c.text, '500', { flex: 1 })}>{s.value}</text>
                      </view>
                    ))}
                  </view>
                ) : null}
                <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '22px' }}>
                  <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', borderRadius: '10px', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, backgroundColor: c.surface }}>
                    <view data-testid="pdp-qty-dec" bindtap={() => setQty(Math.max(1, qty - 1))} style={btn('transparent', { width: '44px', height: '46px' })}>
                      <text style={txt(20, c.text, '700')}>−</text>
                    </view>
                    <text data-testid="pdp-qty-value" style={txt(16, c.text, '700', { width: '36px', textAlign: 'center' })}>{String(qty)}</text>
                    <view data-testid="pdp-qty-inc" bindtap={() => setQty(Math.min(99, qty + 1))} style={btn('transparent', { width: '44px', height: '46px' })}>
                      <text style={txt(20, c.text, '700')}>+</text>
                    </view>
                  </view>
                  <view data-testid="btn-pdp-add-cart" bindtap={() => pdp.inStock && addToCart(pdp, qty)}
                    style={btn(pdp.inStock ? c.primary : c.ph, { flex: 1, height: '48px', marginLeft: '12px', borderRadius: '12px' })}>
                    <text style={txt(16, pdp.inStock ? '#FFFFFF' : c.sub, '800')}>{pdp.inStock ? `Add to Cart · ${money(pdp.priceCents * qty)}` : 'Unavailable'}</text>
                  </view>
                </view>
              </view>
            </view>
          </scroll-view>
        </view>
      ) : null}

      {cartOpen ? (
        <view bindtap={() => setCartOpen(false)} style={{ ...FILL, zIndex: 40, backgroundColor: 'rgba(2,6,23,0.55)', display: 'flex', flexDirection: 'row', justifyContent: 'flex-end' }}>
          <view data-testid="drawer-cart" catchtap={() => {}} style={{ width: `${drawerW}px`, height: '100%', backgroundColor: c.surface, display: 'flex', flexDirection: 'column' }}>
            <view style={{ height: '60px', flexShrink: 0, display: 'flex', flexDirection: 'row', alignItems: 'center', padding: '0 16px', borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: c.border }}>
              <text style={txt(20, c.text, '800', { flex: 1 })}>Your Cart ({count})</text>
              <view data-testid="btn-close-cart" bindtap={() => setCartOpen(false)} style={btn(c.soft, { width: '36px', height: '36px' })}>
                <text style={txt(16, c.text, '700')}>✕</text>
              </view>
            </view>
            {order ? (
              <view data-testid="order-confirmation" style={{ margin: '12px 16px 0', padding: '14px', borderRadius: '12px', backgroundColor: dark ? '#064E3B' : '#D1FAE5', display: 'flex', flexDirection: 'column' }}>
                <text style={txt(14, dark ? '#A7F3D0' : '#065F46', '700')}>✓ Order confirmed</text>
                <text data-testid="order-confirmation-id" style={txt(18, dark ? '#ECFDF5' : '#064E3B', '800', { marginTop: '4px' })}>{order.orderId}</text>
                <text style={txt(12, dark ? '#A7F3D0' : '#065F46', '500', { marginTop: '2px' })}>Charged {money(order.totalCents)}{order.promoApplied ? ' · promo applied' : ''}</text>
              </view>
            ) : null}
            <scroll-view scroll-y scroll-orientation="vertical" style={{ flex: 1, minHeight: '0px' }}>
              <view style={{ display: 'flex', flexDirection: 'column', padding: '8px 16px' }}>
                {cart.length === 0 ? <text style={txt(14, c.sub, '500', { textAlign: 'center', padding: '32px 0' })}>{order ? 'Thanks for shopping with EverCart!' : 'Your cart is empty.'}</text> : null}
                {cart.map((l) => (
                  <view key={l.item.id} data-testid={`cart-line-${l.item.id}`} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', padding: '12px 0', borderBottomWidth: '1px', borderBottomStyle: 'solid', borderBottomColor: c.border }}>
                    <view style={{ width: '64px', height: '64px', borderRadius: '10px', overflow: 'hidden', backgroundColor: c.ph }}>
                      <image src={pimg(l.item.id, 'main', 256)} mode="aspectFill" style={{ width: '64px', height: '64px' }} />
                    </view>
                    <view style={{ flex: 1, marginLeft: '12px', display: 'flex', flexDirection: 'column' }}>
                      <text text-maxline="2" style={txt(14, c.text, '600')}>{l.item.title}</text>
                      <text style={txt(13, c.sub, '500', { marginTop: '2px' })}>{money(l.item.priceCents)} each</text>
                      <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', marginTop: '6px' }}>
                        <view data-testid={`cart-dec-${l.item.id}`} bindtap={() => changeQty(l.item.id, -1)} style={btn(c.soft, { width: '30px', height: '30px', borderRadius: '8px' })}><text style={txt(16, c.text, '700')}>−</text></view>
                        <text style={txt(14, c.text, '700', { width: '32px', textAlign: 'center' })}>{String(l.qty)}</text>
                        <view data-testid={`cart-inc-${l.item.id}`} bindtap={() => changeQty(l.item.id, 1)} style={btn(c.soft, { width: '30px', height: '30px', borderRadius: '8px' })}><text style={txt(16, c.text, '700')}>+</text></view>
                        <view data-testid={`cart-remove-${l.item.id}`} bindtap={() => removeLine(l.item.id)} style={{ marginLeft: '14px', padding: '4px' }}><text style={txt(13, c.bad, '600')}>Remove</text></view>
                      </view>
                    </view>
                    <text style={txt(14, c.text, '700')}>{money(l.item.priceCents * l.qty)}</text>
                  </view>
                ))}
              </view>
            </scroll-view>
            <view style={{ flexShrink: 0, padding: '14px 16px 20px', borderTopWidth: '1px', borderTopStyle: 'solid', borderTopColor: c.border, display: 'flex', flexDirection: 'column' }}>
              <view style={{ display: 'flex', flexDirection: 'row', alignItems: 'center' }}>
                <input data-testid="input-promo" placeholder="Promo code" bindinput={(e: any) => setPromoInput(e?.detail?.value ?? '')}
                  style={{ flex: 1, height: '40px', fontSize: '14px', color: c.text, backgroundColor: c.bg, borderRadius: '10px', borderWidth: '1px', borderStyle: 'solid', borderColor: c.border, paddingLeft: '12px', paddingRight: '12px' }} />
                <view data-testid="btn-apply-promo" bindtap={applyPromo} style={btn(c.text, { height: '40px', padding: '0 16px', marginLeft: '8px' })}>
                  <text style={txt(14, c.surface, '700')}>Apply</text>
                </view>
              </view>
              {promoMsg ? <text data-testid="promo-message" style={txt(12, promoApplied ? c.ok : c.bad, '600', { marginTop: '6px' })}>{promoMsg}</text> : null}
              {[
                ['Subtotal', money(summary.sub)],
                ...(summary.disc > 0 ? [[`Discount (${config?.discountCode ?? 'promo'})`, money(-summary.disc)]] : []),
                [`Tax (${((config?.taxRate ?? 0) * 100).toFixed(2)}%)`, money(summary.tax)],
              ].map(([k, v]) => (
                <view key={k} style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', marginTop: '8px' }}>
                  <text style={txt(14, c.sub, '500')}>{k}</text>
                  <text style={txt(14, k.startsWith('Discount') ? c.ok : c.text, '600')}>{v}</text>
                </view>
              ))}
              <view style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px' }}>
                <text style={txt(17, c.text, '800')}>Total</text>
                <text data-testid="cart-total" style={txt(20, c.text, '800')}>{money(summary.total)}</text>
              </view>
              {checkoutErr ? <text style={txt(12, c.bad, '600', { marginTop: '6px' })}>{checkoutErr}</text> : null}
              <view data-testid="btn-checkout" bindtap={checkout}
                style={btn(cart.length && !busy ? c.primary : c.ph, { height: '50px', marginTop: '14px', borderRadius: '12px' })}>
                <text style={txt(16, cart.length && !busy ? '#FFFFFF' : c.sub, '800')}>{busy ? 'Placing order…' : 'Checkout'}</text>
              </view>
            </view>
          </view>
        </view>
      ) : null}

      {toast ? (
        <view style={{ position: 'absolute', left: '16px', right: '16px', bottom: '24px', zIndex: 50, display: 'flex', flexDirection: 'row', justifyContent: 'center' }}>
          <view style={{ backgroundColor: '#0F172A', borderRadius: '12px', padding: '10px 16px', maxWidth: '420px' }}>
            <text text-maxline="1" style={txt(13, '#FFFFFF', '600')}>{toast}</text>
          </view>
        </view>
      ) : null}
    </view>
  );
}

root.render(<App />);
