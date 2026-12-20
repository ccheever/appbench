import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, Dispatch, ReactElement, SetStateAction } from "react";
import "./App.css";

const DEF_URL = "http://127.0.0.1:4747";
let ENV: { fixtureBaseUrl: string; runNonce: string } | null = null;

function readEnvVar(name: string): string | undefined {
  try {
    const g = globalThis as unknown as Record<string, unknown>;
    if (typeof g[name] === "string") return g[name] as string;
    const p = (g.process as { env?: Record<string, string | undefined> } | undefined)?.env;
    return p?.[name] ?? p?.[`EXPO_PUBLIC_${name}`] ?? p?.[`VITE_${name}`];
  } catch {
    return undefined;
  }
}

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (ENV) return ENV;
  let url: string | null = null;
  let nonce: string | null = null;
  if (typeof window !== "undefined" && window.location) {
    const sp = new URLSearchParams(window.location.search);
    url = sp.get("fixtureBaseUrl");
    nonce = sp.get("runNonce");
  }
  ENV = {
    fixtureBaseUrl: (url ?? readEnvVar("APPBENCH_FIXTURE_BASE_URL") ?? DEF_URL).replace(/\/+$/, ""),
    runNonce: nonce ?? readEnvVar("APPBENCH_RUN_NONCE") ?? "dev-local",
  };
  return ENV;
}

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge?: string | null; summary?: string; description?: string; specs?: Spec[];
  imageUrl: string; galleryUrls?: string[]; accentHex?: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; discountCode: string;
  discountPct: number; categories: string[]; featuredCategory: string;
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};
type Line = { item: Product; qty: number };
type Order = { orderId: string; acceptedAt: string; promoApplied: boolean; totalCents: number };
type Page = { total: number; offset: number; hasMore: boolean; items: Product[] };

const PAGE = 40;
const INFO_H = 150;
const GALLERY = ["main", "angle-2", "angle-3"];
const DEFAULT_CATS = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
const SORTS = [
  { value: "featured", label: "Featured" },
  { value: "price-asc", label: "Price: Low→High" },
  { value: "price-desc", label: "Price: High→Low" },
  { value: "rating", label: "Rating" },
];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const { fixtureBaseUrl, runNonce } = getAppBenchEnv();
  const res = await fetch(fixtureBaseUrl + path, {
    ...init,
    headers: { ...((init?.headers as Record<string, string>) ?? {}), "X-AppBench-Run-Nonce": runNonce },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

function productsPath(offset: number, category: string, q: string, sort: string) {
  const sp = new URLSearchParams({ offset: String(offset), limit: String(PAGE) });
  if (category !== "All") sp.set("category", category);
  if (q) sp.set("q", q);
  sp.set("sort", sort);
  return `/api/v1/evercart/products?${sp.toString()}`;
}

// Kick off config + first page in parallel before React mounts.
let preConfig: Promise<Config> | null = null;
let prePage: { path: string; p: Promise<Page> } | null = null;
if (typeof window !== "undefined") {
  preConfig = api<Config>("/api/v1/evercart/config");
  preConfig.catch(() => {});
  const path = productsPath(0, "All", "", "featured");
  prePage = { path, p: api<Page>(path) };
  prePage.p.catch(() => {});
}

const assetCache = new Map<string, string>();
function asset(path: string, size?: number): string {
  const key = path + "|" + (size ?? "");
  const hit = assetCache.get(key);
  if (hit) return hit;
  const { fixtureBaseUrl, runNonce } = getAppBenchEnv();
  const u = new URL(path, fixtureBaseUrl);
  if (size) u.searchParams.set("size", String(size));
  u.searchParams.set("nonce", runNonce);
  const s = u.toString();
  assetCache.set(key, s);
  return s;
}
const productImg = (id: string, view: string, size: number) =>
  asset(`/assets/product/${id}/${view}.bmp`, size);

const accentStyle = (hex?: string): CSSProperties =>
  ({ "--accent": hex ?? "#64748b" }) as unknown as CSSProperties;

const markLoaded = (e: { currentTarget: HTMLImageElement }) => e.currentTarget.classList.add("loaded");

const Stars = ({ rating, count }: { rating: number; count: number }) => (
  <span className="rating" aria-label={`Rated ${rating} out of 5, ${count} reviews`}>
    <span className="stars" aria-hidden="true">{"★★★★★".slice(0, Math.round(rating))}<span className="stars-off">{"★★★★★".slice(Math.round(rating))}</span></span>
    {rating.toFixed(1)} <span className="muted">({count})</span>
  </span>
);

const Card = memo(function Card(p: {
  item: Product; left: number; top: number; w: number; h: number; price: string; eager: boolean;
  onOpen: (i: Product) => void; onAdd: (i: Product, q: number) => void;
}) {
  const [added, setAdded] = useState(false);
  const { item } = p;
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(false), 1200);
    return () => clearTimeout(t);
  }, [added]);
  return (
    <article
      className="card"
      role="listitem"
      data-testid={`product-card-${item.id}`}
      style={{ transform: `translate(${p.left}px, ${p.top}px)`, width: p.w, height: p.h }}
      onClick={() => p.onOpen(item)}
    >
      <button className="card-main" aria-label={`${item.brand} ${item.title}`}>
        <div className="img-box" style={accentStyle(item.accentHex)}>
          <img
            src={productImg(item.id, "main", 256)} alt="" width={256} height={256}
            decoding="async" draggable={false} fetchPriority={p.eager ? "high" : "auto"}
            onLoad={markLoaded}
          />
          {item.badge && <span className={`badge badge-${item.badge.toLowerCase().replace(/\s+/g, "-")}`}>{item.badge}</span>}
        </div>
        <div className="card-info">
          <div className="brand">{item.brand}</div>
          <div className="title">{item.title}</div>
          <Stars rating={item.rating} count={item.reviewCount} />
        </div>
      </button>
      <div className="card-foot">
        <span className="price">{p.price}</span>
        <button
          className={`btn-add ${added ? "done" : ""}`} data-testid={`btn-quick-add-${item.id}`}
          disabled={!item.inStock} aria-label={`Add ${item.title} to cart`}
          onClick={(e) => { e.stopPropagation(); p.onAdd(item, 1); setAdded(true); }}
        >
          {!item.inStock ? "Sold out" : added ? "Added ✓" : "Add"}
        </button>
      </div>
    </article>
  );
});

export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("featured");
  const [pdp, setPdp] = useState<Product | null>(null);
  const [cart, setCart] = useState<Line[]>([]);
  const [drawer, setDrawer] = useState(false);

  const reqId = useRef(0);
  const nextOffset = useRef(0);
  const loadingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const [layout, setLayout] = useState({ vw: 390, vh: 800, gridW: 360, gridTop: 0 });
  const [win, setWin] = useState({ f: 0, l: 6 });

  const fmt = useMemo(
    () => new Intl.NumberFormat("en-US", { style: "currency", currency: config?.currency ?? "USD" }),
    [config?.currency],
  );
  const money = useCallback((c: number) => fmt.format(c / 100), [fmt]);

  const loadConfig = useCallback(() => {
    setError(null);
    const p = preConfig ?? api<Config>("/api/v1/evercart/config");
    preConfig = null;
    p.then(setConfig).catch((e: Error) => setError(`Couldn't load store: ${e.message}`));
  }, []);
  useEffect(() => { loadConfig(); }, [loadConfig]);

  const fetchPage = useCallback(async () => {
    if (loadingRef.current) return;
    const my = reqId.current;
    loadingRef.current = true;
    setLoading(true);
    const path = productsPath(nextOffset.current, category, q, sort);
    let req: Promise<Page>;
    if (prePage && prePage.path === path) req = prePage.p;
    else req = api<Page>(path);
    prePage = null;
    try {
      const data = await req;
      if (my !== reqId.current) return;
      nextOffset.current = data.offset + data.items.length;
      setTotal(data.total);
      setHasMore(data.hasMore && data.items.length > 0);
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return prev.concat(data.items.filter((p) => !seen.has(p.id)));
      });
    } catch (e) {
      if (my === reqId.current) setError(`Couldn't load products: ${(e as Error).message}`);
    } finally {
      if (my === reqId.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [category, q, sort]);

  const cols = layout.vw >= 1200 ? 4 : layout.vw >= 900 ? 3 : 2;
  const gap = layout.vw >= 900 ? 18 : 12;
  const cardW = Math.max(100, (layout.gridW - gap * (cols - 1)) / cols);
  const rowH = cardW + INFO_H + gap;
  const rows = Math.ceil(items.length / cols);

  const geo = useRef({ rowH, gridTop: layout.gridTop, vh: layout.vh });
  geo.current = { rowH, gridTop: layout.gridTop, vh: layout.vh };

  const updateWin = useCallback(() => {
    const st = scrollRef.current?.scrollTop ?? 0;
    const g = geo.current;
    const rel = st - g.gridTop;
    const f = Math.max(0, Math.floor(rel / g.rowH) - 2);
    const l = Math.max(0, Math.ceil((rel + g.vh) / g.rowH) + 2);
    setWin((o) => (o.f === f && o.l === l ? o : { f, l }));
  }, []);

  useEffect(() => { updateWin(); }, [rowH, layout.gridTop, layout.vh, updateWin]);

  // reset + first page whenever the query changes
  useEffect(() => {
    reqId.current++;
    nextOffset.current = 0;
    loadingRef.current = false;
    setItems([]);
    setHasMore(true);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    updateWin();
    void fetchPage();
  }, [fetchPage, updateWin]);

  useEffect(() => {
    if (search.trim() === q) return;
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search, q]);

  // layout measurement
  useEffect(() => {
    const measure = () => {
      const s = scrollRef.current, g = gridRef.current;
      if (!s || !g) return;
      const next = { vw: s.clientWidth, vh: s.clientHeight, gridW: g.clientWidth, gridTop: g.offsetTop };
      setLayout((o) => (o.vw === next.vw && o.vh === next.vh && o.gridW === next.gridW && o.gridTop === next.gridTop ? o : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    if (scrollRef.current) ro.observe(scrollRef.current);
    if (contentRef.current) ro.observe(contentRef.current);
    return () => ro.disconnect();
  }, [config, !!error]);

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => { raf.current = 0; updateWin(); });
  }, [updateWin]);

  const firstRow = win.f;
  const lastRow = Math.min(rows - 1, win.l);

  useEffect(() => {
    if (hasMore && !loading && rows > 0 && lastRow >= rows - 4) void fetchPage();
  }, [lastRow, rows, hasMore, loading, fetchPage]);

  const addToCart = useCallback((item: Product, qty: number) => {
    setCart((c) => {
      const i = c.findIndex((l) => l.item.id === item.id);
      if (i < 0) return [...c, { item, qty }];
      const n = c.slice();
      n[i] = { ...n[i], qty: n[i].qty + qty };
      return n;
    });
  }, []);
  const openPdp = useCallback((item: Product) => setPdp(item), []);
  const closePdp = useCallback(() => setPdp(null), []);
  const openDrawer = useCallback(() => setDrawer(true), []);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  const cartCount = cart.reduce((s, l) => s + l.qty, 0);
  const eagerCount = cols * 2;

  const visible: ReactElement[] = [];
  for (let r = firstRow; r <= lastRow; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const it = items[idx];
      if (!it) break;
      visible.push(
        <Card key={it.id} item={it} left={c * (cardW + gap)} top={r * rowH} w={cardW} h={rowH - gap}
          price={money(it.priceCents)} eager={idx < eagerCount} onOpen={openPdp} onAdd={addToCart} />,
      );
    }
  }

  return (
    <main className="app" data-testid="app-root">
      <div className="scroller" ref={scrollRef} onScroll={onScroll} data-testid="screen-storefront">
        <header className="topbar">
          <div className="topbar-inner">
            <h1 className="logo">Ever<span>Cart</span></h1>
            <input
              className="search" type="search" placeholder="Search products, brands…" aria-label="Search products"
              data-testid="input-search" value={search} onChange={(e) => setSearch(e.target.value)}
            />
            <select className="sort" aria-label="Sort products" data-testid="select-sort" value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <button className="cart-btn" data-testid="btn-open-cart" aria-label={`Open cart, ${cartCount} items`} onClick={openDrawer}>
              <CartIcon />
              <span className={`cart-badge ${cartCount ? "" : "empty"}`} data-testid="cart-badge">{cartCount}</span>
            </button>
          </div>
        </header>
        <div className="content" ref={contentRef}>
          {error && (
            <div className="error" role="alert">{error} <button onClick={() => { loadConfig(); setError(null); }}>Retry</button></div>
          )}
          <section className="hero" data-testid="hero-banner" aria-label="Featured collection">
            <div className="hero-text">
              <span className="eyebrow">{config ? `Season ${config.seasonId} · ${config.featuredCategory}` : "Loading…"}</span>
              <h2>{config?.heroBanner.title ?? "\u00a0"}</h2>
              <p>{config?.heroBanner.subtitle ?? "\u00a0"}</p>
              {config && (
                <button className="hero-cta" onClick={() => setCategory(config.featuredCategory)}>Shop {config.featuredCategory}</button>
              )}
            </div>
            <div className="hero-img">
              {config && <img src={asset(config.heroBanner.imageUrl, 512)} alt={config.heroBanner.title} decoding="async" fetchPriority="high" />}
            </div>
          </section>
          <nav className="chips" aria-label="Categories">
            {(config?.categories ?? DEFAULT_CATS).map((c) => (
              <button key={c} className={`chip ${c === category ? "active" : ""}`} aria-pressed={c === category}
                data-testid={`cat-chip-${c.toLowerCase()}`} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </nav>
          <div className="grid-meta muted">{items.length ? `Showing ${items.length} of ${total}` : loading ? "Loading products…" : "No products found"}</div>
          <div ref={gridRef} className="grid" role="list" aria-label="Products" data-testid="product-grid"
            style={{ height: Math.max(0, rows * rowH - gap) }}>
            {visible}
          </div>
          {loading && <div className="loader" aria-live="polite"><span className="spinner" /> Loading…</div>}
          {!hasMore && items.length > 0 && <div className="loader muted">You've reached the end · {total} products</div>}
        </div>
      </div>

      {pdp && <Pdp key={pdp.id} summary={pdp} money={money} onAdd={addToCart} onBack={closePdp}
        cartCount={cartCount} onCart={openDrawer} />}
      {drawer && <CartDrawer cart={cart} setCart={setCart} config={config} money={money} onClose={closeDrawer} />}
    </main>
  );
}

function CartIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="20.5" r="1.3" /><circle cx="17" cy="20.5" r="1.3" />
    </svg>
  );
}

function Pdp(p: {
  summary: Product; money: (c: number) => string; onAdd: (i: Product, q: number) => void;
  onBack: () => void; cartCount: number; onCart: () => void;
}) {
  const [item, setItem] = useState<Product>(p.summary);
  const [idx, setIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    api<Product>(`/api/v1/evercart/products/${encodeURIComponent(p.summary.id)}`)
      .then((d) => { if (live) setItem(d); }).catch(() => {});
    return () => { live = false; };
  }, [p.summary.id]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((i) => (i + 1) % 3);
      if (e.key === "ArrowLeft") setIdx((i) => (i + 2) % 3);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(false), 1500);
    return () => clearTimeout(t);
  }, [added]);

  const add = () => { p.onAdd(item, qty); setAdded(true); };

  return (
    <section className="pdp" data-testid="screen-pdp" aria-label={item.title}>
      <header className="pdp-bar">
        <button className="ghost" data-testid="btn-pdp-back" onClick={p.onBack} aria-label="Back to storefront">‹ Back</button>
        <span className="pdp-bar-title">{item.brand}</span>
        <button className="cart-btn" data-testid="btn-pdp-open-cart" aria-label={`Open cart, ${p.cartCount} items`} onClick={p.onCart}>
          <CartIcon /><span className={`cart-badge ${p.cartCount ? "" : "empty"}`}>{p.cartCount}</span>
        </button>
      </header>
      <div className="pdp-body">
        <div className="gallery">
          <div className="gallery-main" style={accentStyle(item.accentHex)}
            onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
            onTouchEnd={(e) => {
              if (touchX.current == null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              if (Math.abs(dx) > 40) setIdx((i) => (i + (dx < 0 ? 1 : 2)) % 3);
              touchX.current = null;
            }}>
            <img key={idx} src={productImg(item.id, GALLERY[idx], 512)} alt={`${item.title} view ${idx + 1}`}
              width={512} height={512} decoding="async" fetchPriority="high" data-testid="pdp-main-image" />
          </div>
          <div className="thumbs" role="tablist" aria-label="Gallery">
            {GALLERY.map((v, i) => (
              <button key={v} role="tab" aria-selected={i === idx} className={`thumb ${i === idx ? "active" : ""}`}
                data-testid={`pdp-thumb-${i}`} onClick={() => setIdx(i)} aria-label={`Show view ${i + 1}`}>
                <img src={productImg(item.id, v, 256)} alt="" decoding="async" />
              </button>
            ))}
          </div>
        </div>
        <div className="pdp-info">
          {item.badge && <span className="badge static">{item.badge}</span>}
          <div className="brand">{item.brand} · {item.category}</div>
          <h2 className="pdp-title">{item.title}</h2>
          <div className="muted sku">SKU {item.sku}</div>
          <Stars rating={item.rating} count={item.reviewCount} />
          <div className="pdp-price">{p.money(item.priceCents)}</div>
          <div className={`stock ${item.inStock ? "in" : "out"}`}>{item.inStock ? "● In stock — ships today" : "● Out of stock"}</div>
          <p className="desc">{item.description ?? item.summary}</p>
          <div className="buy-row">
            <div className="stepper" aria-label="Quantity">
              <button data-testid="pdp-qty-dec" aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQty((n) => Math.max(1, n - 1))}>−</button>
              <span data-testid="pdp-qty-value" aria-live="polite">{qty}</span>
              <button data-testid="pdp-qty-inc" aria-label="Increase quantity" onClick={() => setQty((n) => Math.min(99, n + 1))}>+</button>
            </div>
            <button className="primary grow" data-testid="btn-pdp-add-cart" disabled={!item.inStock} onClick={add}>
              {added ? "Added ✓" : `Add to Cart · ${p.money(item.priceCents * qty)}`}
            </button>
          </div>
          {item.specs && item.specs.length > 0 && (
            <table className="specs">
              <tbody>{item.specs.map((s) => <tr key={s.label}><th>{s.label}</th><td>{s.value}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>
    </section>
  );
}

function CartDrawer(p: {
  cart: Line[]; setCart: Dispatch<SetStateAction<Line[]>>; config: Config | null;
  money: (c: number) => string; onClose: () => void;
}) {
  const { cart, setCart, config, money, onClose } = p;
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const subtotal = cart.reduce((s, l) => s + l.item.priceCents * l.qty, 0);
  const discount = applied && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0));
  const total = subtotal - discount + tax;

  const change = (id: string, d: number) =>
    setCart((c) => c.map((l) => (l.item.id === id ? { ...l, qty: l.qty + d } : l)).filter((l) => l.qty > 0));

  const apply = () => {
    const c = code.trim().toUpperCase();
    if (config && c && c === config.discountCode.toUpperCase()) {
      setApplied(config.discountCode);
      setPromoMsg(`${config.discountCode} applied — ${config.discountPct}% off`);
    } else {
      setApplied(null);
      setPromoMsg("That code isn't valid this season.");
    }
  };

  const checkout = async () => {
    setBusy(true); setErr(null);
    try {
      const res = await api<Order>("/api/v1/evercart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map((l) => ({ productId: l.item.id, quantity: l.qty })),
          ...(applied ? { promoCode: applied } : {}),
        }),
      });
      setOrder(res);
      setCart([]);
      setApplied(null); setCode(""); setPromoMsg(null);
    } catch (e) {
      setErr(`Checkout failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Shopping cart" data-testid="drawer-cart" onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>Your Cart</h2>
          <button className="ghost" onClick={onClose} aria-label="Close cart" data-testid="btn-close-cart">✕</button>
        </header>
        {order && (
          <div className="confirm" role="status">
            <strong>Order confirmed 🎉</strong>
            <div>Order <span className="mono" data-testid="order-confirmation-id">{order.orderId}</span></div>
            <div className="muted">Charged {money(order.totalCents)}{order.promoApplied ? " · promo applied" : ""}</div>
          </div>
        )}
        <div className="lines">
          {cart.length === 0 && !order && <p className="muted empty-cart">Your cart is empty.</p>}
          {cart.map(({ item, qty }) => (
            <div className="line" key={item.id} data-testid={`cart-line-${item.id}`}>
              <img src={productImg(item.id, "main", 256)} alt="" width={64} height={64} decoding="async" />
              <div className="line-info">
                <div className="line-title">{item.title}</div>
                <div className="muted">{money(item.priceCents)} each</div>
                <div className="stepper small">
                  <button aria-label={`Decrease ${item.title}`} data-testid={`btn-cart-dec-${item.id}`} onClick={() => change(item.id, -1)}>−</button>
                  <span data-testid={`cart-qty-${item.id}`}>{qty}</span>
                  <button aria-label={`Increase ${item.title}`} data-testid={`btn-cart-inc-${item.id}`} onClick={() => change(item.id, 1)}>+</button>
                </div>
              </div>
              <div className="line-right">
                <strong>{money(item.priceCents * qty)}</strong>
                <button className="link" data-testid={`btn-cart-remove-${item.id}`} onClick={() => change(item.id, -qty)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
        <footer className="drawer-foot">
          <form className="promo" onSubmit={(e) => { e.preventDefault(); apply(); }}>
            <input data-testid="input-promo" aria-label="Promo code" placeholder="Promo code" value={code}
              onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" />
            <button type="submit" className="secondary" data-testid="btn-apply-promo">Apply</button>
          </form>
          {promoMsg && <div className={`promo-msg ${applied ? "ok" : "bad"}`} role="status">{promoMsg}</div>}
          <dl className="totals">
            <dt>Subtotal</dt><dd data-testid="cart-subtotal">{money(subtotal)}</dd>
            {discount > 0 && <><dt className="ok">Discount ({applied})</dt><dd className="ok" data-testid="cart-discount">−{money(discount)}</dd></>}
            <dt>Tax ({((config?.taxRate ?? 0) * 100).toFixed(2)}%)</dt><dd data-testid="cart-tax">{money(tax)}</dd>
            <dt className="grand">Total</dt><dd className="grand" data-testid="cart-total">{money(total)}</dd>
          </dl>
          {err && <div className="promo-msg bad" role="alert">{err}</div>}
          <button className="primary full" data-testid="btn-checkout" disabled={busy || cart.length === 0} onClick={() => { void checkout(); }}>
            {busy ? "Placing order…" : "Checkout"}
          </button>
        </footer>
      </aside>
    </div>
  );
}
