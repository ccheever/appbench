import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary: string;
  description: string; specs: Spec[]; imageUrl: string; galleryUrls: string[]; accentHex: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; featuredCategory: string; discountCode: string;
  discountPct: number; categories: string[];
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};
type Order = { orderId: string; acceptedAt: string; promoApplied: boolean; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };
type Line = { p: Product; qty: number };
type ListState = { items: Product[]; total: number; hasMore: boolean; loading: boolean; error: string | null };
type Page = { total: number; offset: number; items: Product[]; hasMore: boolean };

const params = new URLSearchParams(window.location.search);
const BASE = (params.get("fixtureBaseUrl") || "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = params.get("runNonce") || "dev-local";
const DEFAULT_CATS = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
const SORTS = [
  { v: "featured", l: "Featured" },
  { v: "price_asc", l: "Price: Low→High" },
  { v: "price_desc", l: "Price: High→Low" },
  { v: "rating", l: "Rating" },
];
const VIEWS = ["main", "angle-2", "angle-3"];

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "X-AppBench-Run-Nonce": NONCE, ...(init.headers as Record<string, string>) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function asset(path: string, size?: number) {
  const u = new URL(BASE + path);
  if (size) u.searchParams.set("size", String(size));
  u.searchParams.set("nonce", NONCE);
  return u.toString();
}
const productImg = (id: string, view: string, size: number) => asset(`/assets/product/${id}/${view}.bmp`, size);

// Kick off critical requests at module evaluation, in parallel with React mount.
const configP = api<Config>("/api/v1/evercart/config");
configP.catch(() => {});
let firstPageP: Promise<Page> | null = api<Page>("/api/v1/evercart/products?offset=0&limit=40&sort=featured");
firstPageP.catch(() => {});

let fmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => fmt.format(cents / 100);

function Img({ src, alt, className, high }: { src: string; alt: string; className?: string; high?: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const ref = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    setLoaded(!!ref.current?.complete && !!ref.current.naturalWidth);
    const el = ref.current;
    // Abort in-flight downloads for images scrolled out of the virtual window.
    return () => { if (el && !el.complete) el.removeAttribute("src"); };
  }, [src]);
  return (
    <div className={`img-wrap ${loaded ? "loaded" : ""} ${className ?? ""}`}>
      <img ref={ref} src={src} alt={alt} decoding="async" loading="eager" fetchPriority={high ? "high" : "auto"}
        draggable={false} onLoad={() => setLoaded(true)} />
    </div>
  );
}

function Stars({ rating, count }: { rating: number; count: number }) {
  return (
    <span className="rating" aria-label={`Rated ${rating} out of 5 from ${count} reviews`}>
      <span className="stars" style={{ "--r": rating } as React.CSSProperties} aria-hidden>★★★★★</span>
      <span className="rating-num">{rating.toFixed(1)}</span>
      <span className="muted">({count.toLocaleString()})</span>
    </span>
  );
}
const Badge = ({ text }: { text?: string | null }) =>
  text ? <span className={`badge badge-${text.toLowerCase().replace(/\s+/g, "-")}`}>{text}</span> : null;

type CardProps = { p: Product; high: boolean; onOpen: (p: Product) => void; onAdd: (p: Product, q?: number) => void };
const ProductCard = memo(function ProductCard({ p, high, onOpen, onAdd }: CardProps) {
  return (
    <div role="listitem" className="card" data-testid={`product-card-${p.id}`} tabIndex={0}
      aria-label={`${p.brand} ${p.title}`} onClick={() => onOpen(p)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(p); }}>
      <div className="card-media" style={{ background: `${p.accentHex}22` }}>
        <Img src={productImg(p.id, "main", 256)} alt={p.title} high={high} />
        <Badge text={p.badge} />
      </div>
      <div className="card-info">
        <div className="brand">{p.brand}</div>
        <div className="title">{p.title}</div>
        <Stars rating={p.rating} count={p.reviewCount} />
        <div className="card-foot">
          <span className="price">{money(p.priceCents)}</span>
          <button className="btn btn-primary btn-sm" data-testid={`btn-quick-add-${p.id}`} disabled={!p.inStock}
            aria-label={`Add ${p.title} to cart`} onClick={(e) => { e.stopPropagation(); onAdd(p); }}>
            {p.inStock ? "Add" : "Sold out"}
          </button>
        </div>
      </div>
    </div>
  );
});

const INFO_H = 136;
type GridProps = { list: ListState; onLoadMore: () => void; onOpen: (p: Product) => void; onAdd: (p: Product, q?: number) => void };
const ProductGrid = memo(function ProductGrid({ list, onLoadMore, onOpen, onAdd }: GridProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [vw, setVw] = useState(window.innerWidth);
  const [range, setRange] = useState({ start: 0, end: 3 });
  const cols = vw >= 1200 ? 4 : vw >= 900 ? 3 : 2;
  const gap = vw >= 900 ? 20 : 12;
  const rowH = width ? (width - gap * (cols - 1)) / cols + INFO_H + gap : 0;
  const rows = Math.ceil(list.items.length / cols);

  useLayoutEffect(() => {
    const el = ref.current!;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => { setWidth(el.clientWidth); setVw(window.innerWidth); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!rowH) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      const top = -el.getBoundingClientRect().top;
      const vh = window.innerHeight;
      const start = Math.max(0, Math.floor(top / rowH) - 1);
      const end = Math.min(rows, Math.ceil((top + vh) / rowH) + 1);
      setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
      if (list.hasMore && !list.loading && !list.error && (top + vh * 2.5) / rowH >= rows) onLoadMore();
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule);
    };
  }, [rowH, rows, list.hasMore, list.loading, list.error, onLoadMore]);

  const rowEls = [];
  if (rowH) for (let r = range.start; r < Math.min(range.end, rows); r++) {
    rowEls.push(
      <div key={r} role="none" className="grid-row"
        style={{ top: r * rowH, height: rowH - gap, gap, gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
        {list.items.slice(r * cols, r * cols + cols).map((p) => <ProductCard key={p.id} p={p} high={r < 2} onOpen={onOpen} onAdd={onAdd} />)}
      </div>
    );
  }
  return (
    <>
      <div ref={ref} className="grid" role="list" data-testid="product-grid" aria-label="Products"
        aria-busy={list.loading} style={{ height: rows * rowH }}>{rowEls}</div>
      <div className="grid-status" aria-live="polite">
        {list.loading && <span className="spinner" aria-label="Loading products" />}
        {list.error && <span>Couldn’t load products ({list.error}). <button className="btn btn-ghost" onClick={onLoadMore}>Retry</button></span>}
        {!list.loading && !list.error && list.items.length === 0 && <span className="muted">No products match your filters.</span>}
        {!list.hasMore && list.items.length > 0 && <span className="muted">Showing all {list.items.length} products</span>}
      </div>
    </>
  );
});

function Pdp({ summary, onBack, onAdd }: { summary: Product; onBack: () => void; onAdd: (p: Product, q?: number) => void }) {
  const [p, setP] = useState(summary);
  const [idx, setIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [hydrating, setHydrating] = useState(true);
  const touchX = useRef<number | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    backRef.current?.focus();
    const c = new AbortController();
    api<Product>(`/api/v1/evercart/products/${summary.id}`, { signal: c.signal })
      .then(setP).catch(() => {}).finally(() => setHydrating(false));
    return () => c.abort();
  }, [summary.id]);
  const go = (d: number) => setIdx((i) => (i + d + 3) % 3);
  return (
    <div className="pdp" data-testid="screen-pdp" role="region" aria-label={`${p.title} details`}>
      <div className="pdp-inner">
        <button ref={backRef} className="btn btn-ghost back" data-testid="btn-pdp-back" onClick={onBack}>← Back to store</button>
        <div className="pdp-layout">
          <div className="gallery">
            <div className="gallery-main" style={{ background: `${p.accentHex}22` }}
              onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
              onTouchEnd={(e) => { if (touchX.current == null) return; const dx = e.changedTouches[0].clientX - touchX.current; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); touchX.current = null; }}>
              <Img key={idx} src={productImg(p.id, VIEWS[idx], 512)} alt={`${p.title} view ${idx + 1}`} high />
              <button className="nav prev" aria-label="Previous image" onClick={() => go(-1)}>‹</button>
              <button className="nav next" aria-label="Next image" onClick={() => go(1)}>›</button>
            </div>
            <div className="thumbs" role="tablist" aria-label="Gallery">
              {VIEWS.map((v, i) => (
                <button key={v} role="tab" aria-selected={i === idx} aria-label={`View ${i + 1}`} data-testid={`pdp-thumb-${i}`}
                  className={`thumb ${i === idx ? "active" : ""}`} onClick={() => setIdx(i)}>
                  <Img src={productImg(p.id, v, 512)} alt="" />
                </button>
              ))}
            </div>
          </div>
          <div className="pdp-info">
            <div className="row-gap"><span className="brand">{p.brand}</span><Badge text={p.badge} /></div>
            <h1>{p.title}</h1>
            <div className="muted small">SKU {p.sku} · {p.category}</div>
            <Stars rating={p.rating} count={p.reviewCount} />
            <div className="pdp-price">{money(p.priceCents)}</div>
            <div className={`stock ${p.inStock ? "in" : "out"}`}>{p.inStock ? "● In stock — ships today" : "● Out of stock"}</div>
            <p className="desc">{p.description || p.summary}</p>
            <div className="buy">
              <div className="stepper" role="group" aria-label="Quantity">
                <button data-testid="pdp-qty-dec" aria-label="Decrease quantity" onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
                <span data-testid="pdp-qty-value" aria-live="polite">{qty}</span>
                <button data-testid="pdp-qty-inc" aria-label="Increase quantity" onClick={() => setQty((q) => Math.min(99, q + 1))}>+</button>
              </div>
              <button className="btn btn-primary btn-lg" data-testid="btn-pdp-add-cart" disabled={!p.inStock} onClick={() => onAdd(p, qty)}>
                Add to Cart · {money(p.priceCents * qty)}
              </button>
            </div>
            <h2>Specifications</h2>
            {hydrating && !p.specs?.length ? <div className="muted">Loading specs…</div> : (
              <table className="specs"><tbody>
                {(p.specs ?? []).map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td>{s.value}</td></tr>)}
              </tbody></table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("evercart.theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const [config, setConfig] = useState<Config | null>(null);
  const [configErr, setConfigErr] = useState(false);
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("featured");
  const [list, setList] = useState<ListState>({ items: [], total: 0, hasMore: true, loading: true, error: null });
  const [pdp, setPdp] = useState<Product | null>(null);
  const [cart, setCart] = useState<Record<string, Line>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState("");
  const [applied, setApplied] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [coError, setCoError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastT = useRef<number>(0);
  const headerRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const queryRef = useRef({ category, q, sort });
  queryRef.current = { category, q, sort };
  const st = useRef({ gen: 0, next: 0, hasMore: true, loading: false, ctrl: null as AbortController | null, ids: new Set<string>() });

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("evercart.theme", theme); }, [theme]);
  useLayoutEffect(() => {
    const el = headerRef.current!;
    const set = () => document.documentElement.style.setProperty("--hdr", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    configP.then((c) => {
      fmt = new Intl.NumberFormat("en-US", { style: "currency", currency: c.currency || "USD" });
      setConfig(c);
    }).catch(() => setConfigErr(true));
  }, []);
  useEffect(() => {
    const v = search.trim();
    if (v === q) return;
    const t = setTimeout(() => setQ(v), 250);
    return () => clearTimeout(t);
  }, [search, q]);

  const fetchPage = useCallback(async (reset: boolean) => {
    const s = st.current;
    if (reset) { s.ctrl?.abort(); s.gen++; s.next = 0; s.hasMore = true; s.loading = false; s.ids = new Set(); }
    if (s.loading || !s.hasMore) return;
    const gen = s.gen, ctrl = new AbortController();
    s.ctrl = ctrl; s.loading = true;
    if (!(reset && gen === 1)) setList((l) => reset ? { items: [], total: 0, hasMore: true, loading: true, error: null } : { ...l, loading: true, error: null });
    const { category, q, sort } = queryRef.current;
    let req: Promise<Page>;
    if (firstPageP && s.next === 0 && category === "All" && !q && sort === "featured") { req = firstPageP; }
    else {
      const qs = new URLSearchParams({ offset: String(s.next), limit: "40" });
      if (category !== "All") qs.set("category", category);
      if (q) qs.set("q", q);
      qs.set("sort", sort);
      req = api<Page>(`/api/v1/evercart/products?${qs}`, { signal: ctrl.signal });
    }
    firstPageP = null;
    try {
      const d = await req;
      if (gen !== s.gen) return;
      const fresh = d.items.filter((i) => !s.ids.has(i.id));
      fresh.forEach((i) => s.ids.add(i.id));
      s.next = d.offset + d.items.length;
      s.hasMore = d.hasMore && d.items.length > 0;
      s.loading = false;
      setList((l) => ({ items: [...l.items, ...fresh], total: d.total, hasMore: s.hasMore, loading: false, error: null }));
    } catch (e) {
      if (gen !== s.gen || ctrl.signal.aborted) return;
      s.loading = false;
      setList((l) => ({ ...l, loading: false, error: (e as Error).message }));
    }
  }, []);
  useEffect(() => { fetchPage(true); }, [category, q, sort, fetchPage]);
  const loadMore = useCallback(() => fetchPage(false), [fetchPage]);

  const flash = useCallback((m: string) => {
    setToast(m); clearTimeout(toastT.current);
    toastT.current = window.setTimeout(() => setToast(null), 2200);
  }, []);
  const addToCart = useCallback((p: Product, qty = 1) => {
    setCart((c) => ({ ...c, [p.id]: { p, qty: (c[p.id]?.qty ?? 0) + qty } }));
    setOrder(null);
    flash(`Added ${qty} × ${p.title}`);
  }, [flash]);
  const openPdp = useCallback((p: Product) => setPdp(p), []);
  const setQty = (id: string, qty: number) => setCart((c) => {
    const n = { ...c };
    if (qty <= 0) delete n[id]; else n[id] = { ...n[id], qty };
    return n;
  });

  useEffect(() => {
    if (!cartOpen && !pdp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (cartOpen) setCartOpen(false); else setPdp(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cartOpen, pdp]);
  useEffect(() => { if (cartOpen) closeRef.current?.focus(); }, [cartOpen]);

  const lines = Object.values(cart);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.priceCents, 0);
  const discount = applied && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = config ? Math.round((subtotal - discount) * config.taxRate) : 0;
  const total = subtotal - discount + tax;
  const cats = config?.categories?.length ? config.categories : DEFAULT_CATS;

  const applyPromo = () => {
    if (config && promo.trim().toUpperCase() === config.discountCode.toUpperCase()) {
      setApplied(true); setPromoMsg({ ok: true, text: `${config.discountCode} applied — ${config.discountPct}% off` });
    } else { setApplied(false); setPromoMsg({ ok: false, text: "That code isn’t valid this season." }); }
  };
  const checkout = async () => {
    setCheckingOut(true); setCoError(null);
    try {
      const o = await api<Order>("/api/v1/evercart/checkout", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: lines.map((l) => ({ productId: l.p.id, quantity: l.qty })), promoCode: applied && config ? config.discountCode : undefined }),
      });
      setOrder(o); setCart({}); setApplied(false); setPromo(""); setPromoMsg(null);
    } catch (e) { setCoError((e as Error).message); } finally { setCheckingOut(false); }
  };
  const pickCategory = (c: string) => { setCategory(c); window.scrollTo({ top: 0 }); };

  return (
    <div data-testid="app-root" className="app">
      <header ref={headerRef} className="topbar">
        <div className="topbar-inner">
          <div className="logo" aria-label="EverCart">Ever<span>Cart</span></div>
          <input data-testid="input-search" className="search" type="search" placeholder="Search products, brands…"
            aria-label="Search products" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select data-testid="select-sort" className="sort" aria-label="Sort products" value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
          <div className="actions">
            <button className="icon-btn" aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "☀" : "☾"}</button>
            <button className="icon-btn cart-btn" data-testid="btn-open-cart" aria-label={`Open cart, ${count} items`} onClick={() => setCartOpen(true)}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6" />
              </svg>
              <span className="cart-badge" data-testid="cart-badge">{count}</span>
            </button>
          </div>
        </div>
      </header>

      <main data-testid="screen-storefront" className="store" inert={!!pdp || cartOpen}>
        <section data-testid="hero-banner" className="hero" aria-label="Featured collection">
          <div className="hero-text">
            <span className="eyebrow">{config ? `Season ${config.seasonId}` : "Featured"}</span>
            <h1>{config?.heroBanner.title ?? (configErr ? "EverCart" : "Loading…")}</h1>
            <p>{config?.heroBanner.subtitle ?? ""}</p>
            {config && (
              <div className="row-gap">
                <button className="btn btn-primary" onClick={() => pickCategory(config.featuredCategory)}>Shop {config.featuredCategory}</button>
                <span className="promo-pill">Code <b>{config.discountCode}</b> · {config.discountPct}% off</span>
              </div>
            )}
          </div>
          <div className="hero-img">
            {config && <Img src={asset(config.heroBanner.imageUrl, 512)} alt={config.heroBanner.title} high />}
          </div>
        </section>

        <nav className="chips" aria-label="Categories">
          {cats.map((c) => (
            <button key={c} data-testid={`cat-chip-${c.toLowerCase()}`} aria-pressed={category === c}
              className={`chip ${category === c ? "active" : ""}`} onClick={() => pickCategory(c)}>{c}</button>
          ))}
        </nav>
        <div className="result-meta muted">
          {list.total ? `${list.total} products` : list.loading ? "Loading…" : ""}{category !== "All" ? ` in ${category}` : ""}{q ? ` for “${q}”` : ""}
        </div>
        <ProductGrid list={list} onLoadMore={loadMore} onOpen={openPdp} onAdd={addToCart} />
      </main>

      {pdp && <Pdp key={pdp.id} summary={pdp} onBack={() => setPdp(null)} onAdd={addToCart} />}

      {cartOpen && (
        <div className="overlay" onClick={() => setCartOpen(false)}>
          <aside data-testid="drawer-cart" className="drawer" role="dialog" aria-modal="true" aria-labelledby="cart-title" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2 id="cart-title">Your Cart <span className="muted">({count})</span></h2>
              <button ref={closeRef} className="icon-btn" aria-label="Close cart" onClick={() => setCartOpen(false)}>✕</button>
            </div>
            {order && (
              <div className="confirm" role="status">
                <strong>Order confirmed 🎉</strong>
                <div>Order <span data-testid="order-confirmation-id" className="mono">{order.orderId}</span></div>
                <div className="small">Charged {money(order.totalCents)}{order.promoApplied ? ` · saved ${money(order.discountCents)}` : ""}</div>
              </div>
            )}
            <div className="lines">
              {lines.length === 0 && !order && <p className="muted empty">Your cart is empty.</p>}
              {lines.map(({ p, qty }) => (
                <div key={p.id} className="line">
                  <Img className="line-img" src={productImg(p.id, "main", 256)} alt="" />
                  <div className="line-info">
                    <div className="line-title">{p.title}</div>
                    <div className="muted small">{money(p.priceCents)} each</div>
                    <div className="stepper sm" role="group" aria-label={`Quantity for ${p.title}`}>
                      <button aria-label="Decrease" onClick={() => setQty(p.id, qty - 1)}>−</button>
                      <span>{qty}</span>
                      <button aria-label="Increase" onClick={() => setQty(p.id, qty + 1)}>+</button>
                    </div>
                  </div>
                  <div className="line-right">
                    <div className="price">{money(p.priceCents * qty)}</div>
                    <button className="link" aria-label={`Remove ${p.title}`} onClick={() => setQty(p.id, 0)}>Remove</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="drawer-foot">
              <div className="promo">
                <input data-testid="input-promo" aria-label="Promo code" placeholder="Promo code" value={promo}
                  onChange={(e) => setPromo(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyPromo()} />
                <button className="btn btn-ghost" data-testid="btn-apply-promo" onClick={applyPromo}>Apply</button>
              </div>
              {promoMsg && <div className={`small ${promoMsg.ok ? "ok" : "err"}`} role="status">{promoMsg.text}</div>}
              <dl className="totals">
                <dt>Subtotal</dt><dd>{money(subtotal)}</dd>
                {discount > 0 && <><dt>Discount ({config?.discountCode})</dt><dd className="ok">−{money(discount)}</dd></>}
                <dt>Tax ({config ? (config.taxRate * 100).toFixed(2) : "0"}%)</dt><dd>{money(tax)}</dd>
                <dt className="grand">Total</dt><dd className="grand" data-testid="cart-total">{money(total)}</dd>
              </dl>
              {coError && <div className="err small" role="alert">Checkout failed: {coError}</div>}
              <button className="btn btn-primary btn-lg full" data-testid="btn-checkout" disabled={!lines.length || checkingOut} onClick={checkout}>
                {checkingOut ? "Placing order…" : `Checkout · ${money(total)}`}
              </button>
            </div>
          </aside>
        </div>
      )}
      <div className="toast-region" aria-live="polite">{toast && <div className="toast">{toast}</div>}</div>
    </div>
  );
}
