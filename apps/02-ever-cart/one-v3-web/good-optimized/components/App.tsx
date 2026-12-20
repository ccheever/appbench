import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return { fixtureBaseUrl: "http://127.0.0.1:4747", runNonce: "dev-local" };
}

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge?: string | null; summary: string; description: string; specs: Spec[];
  imageUrl: string; galleryUrls: string[]; accentHex: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; discountCode: string; discountPct: number;
  categories: string[]; featuredCategory: string;
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl: string };
};
type Line = { product: Product; qty: number };
type Order = { orderId: string; acceptedAt: string; promoApplied: boolean; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };

const ENV = getAppBenchEnv();
const PAGE = 40;
const INFO_H = 148;
const GAP = 16;
const OVERSCAN = 1;
const VIEWS = ["main", "angle-2", "angle-3"];
const SORTS = [
  { v: "featured", l: "Featured" },
  { v: "price-asc", l: "Price: Low→High" },
  { v: "price-desc", l: "Price: High→Low" },
  { v: "rating", l: "Rating" },
];

function api(path: string, init: RequestInit = {}) {
  return fetch(ENV.fixtureBaseUrl + path, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), "X-AppBench-Run-Nonce": ENV.runNonce },
  });
}
function asset(path: string, size?: number) {
  const u = new URL(path, ENV.fixtureBaseUrl);
  if (size) u.searchParams.set("size", String(size));
  u.searchParams.set("nonce", ENV.runNonce);
  return u.toString();
}
const img = (id: string, view: string, size: number) => asset(`/assets/product/${id}/${view}.bmp`, size);
const markLoaded = (e: React.SyntheticEvent<HTMLImageElement>) => e.currentTarget.classList.add("loaded");

function Stars({ rating, count }: { rating: number; count: number }) {
  const full = Math.round(rating);
  return (
    <span className="stars" aria-label={`Rated ${rating} out of 5, ${count} reviews`}>
      <span aria-hidden="true">{"★".repeat(full)}<span className="dim">{"★".repeat(5 - full)}</span></span>
      <span className="muted"> {rating.toFixed(1)} ({count.toLocaleString("en-US")})</span>
    </span>
  );
}

function Img({ src, alt, accent, className, high }: { src: string; alt: string; accent?: string; className?: string; high?: boolean }) {
  return (
    <div className={`imgbox ${className ?? ""}`} style={{ ["--accent" as string]: accent ?? "#888" }}>
      <img src={src} alt={alt} decoding="async" draggable={false}
        fetchPriority={high ? "high" : "auto"} onLoad={markLoaded} />
    </div>
  );
}

const Card = memo(function Card({ p, fmt, onOpen, onAdd, x, y, w, high }: {
  p: Product; fmt: (c: number) => string; onOpen: (p: Product) => void; onAdd: (p: Product, q: number) => void;
  x: number; y: number; w: number; high: boolean;
}) {
  return (
    <article className="card" role="listitem" data-testid={`product-card-${p.id}`} tabIndex={0}
      style={{ transform: `translate(${x}px,${y}px)`, width: w, height: w + INFO_H }}
      onClick={() => onOpen(p)} onKeyDown={(e) => e.key === "Enter" && onOpen(p)} aria-label={p.title}>
      <div className="card-media">
        <Img src={img(p.id, "main", 256)} alt={p.title} accent={p.accentHex} high={high} />
        {p.badge && <span className={`badge b-${p.badge.replace(/\s/g, "").toLowerCase()}`}>{p.badge}</span>}
      </div>
      <div className="card-info">
        <div className="brand">{p.brand}</div>
        <h3 className="title">{p.title}</h3>
        <Stars rating={p.rating} count={p.reviewCount} />
        <div className="card-row">
          <span className="price">{fmt(p.priceCents)}</span>
          <button className="btn-add" data-testid={`btn-quick-add-${p.id}`} disabled={!p.inStock}
            onClick={(e) => { e.stopPropagation(); onAdd(p, 1); }} aria-label={`Add ${p.title} to cart`}>
            {p.inStock ? "Add" : "Sold out"}
          </button>
        </div>
      </div>
    </article>
  );
});

function Pdp({ summary, fmt, onBack, onAdd, onCart, cartCount }: {
  summary: Product; fmt: (c: number) => string; onBack: () => void;
  onAdd: (p: Product, q: number) => void; onCart: () => void; cartCount: number;
}) {
  const [p, setP] = useState<Product>(summary);
  const [idx, setIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const touchX = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const ac = new AbortController();
    api(`/api/v1/evercart/products/${summary.id}`, { signal: ac.signal })
      .then((r) => r.json()).then((d: Product) => setP(d)).catch(() => {});
    return () => { ac.abort(); clearTimeout(timer.current); };
  }, [summary.id]);

  const go = (d: number) => setIdx((i) => (i + d + 3) % 3);
  return (
    <section className="pdp" data-testid="screen-pdp" aria-label={p.title}
      onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}>
      <header className="topbar">
        <button className="btn-ghost" data-testid="btn-pdp-back" onClick={onBack} aria-label="Back to storefront">← Back</button>
        <span className="logo">EverCart</span>
        <button className="btn-cart" onClick={onCart} aria-label={`Open cart, ${cartCount} items`}>🛒 <span className="badge-count">{cartCount}</span></button>
      </header>
      <div className="pdp-body">
        <div className="gallery">
          <div className="gallery-main"
            onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchX.current == null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
              touchX.current = null;
            }}>
            <Img key={idx} src={img(p.id, VIEWS[idx], 512)} alt={`${p.title} view ${idx + 1}`} accent={p.accentHex} high />
          </div>
          <div className="thumbs" role="tablist" aria-label="Gallery">
            {VIEWS.map((v, i) => (
              <button key={v} role="tab" aria-selected={i === idx} data-testid={`pdp-thumb-${i}`}
                className={`thumb ${i === idx ? "active" : ""}`} onClick={() => setIdx(i)} aria-label={`View ${i + 1}`}>
                <Img src={img(p.id, v, 128)} alt="" accent={p.accentHex} />
              </button>
            ))}
          </div>
        </div>
        <div className="pdp-info">
          <div className="brand">{p.brand} · {p.category}</div>
          <h1 className="pdp-title">{p.title}</h1>
          <div className="muted sku">SKU {p.sku}</div>
          <Stars rating={p.rating} count={p.reviewCount} />
          <div className="pdp-price">{fmt(p.priceCents)}</div>
          <div className={`stock ${p.inStock ? "in" : "out"}`}>{p.inStock ? "● In stock" : "● Out of stock"}</div>
          <p className="desc">{p.description || p.summary}</p>
          <div className="buy">
            <div className="stepper" aria-label="Quantity">
              <button data-testid="pdp-qty-dec" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease quantity">−</button>
              <span data-testid="pdp-qty-value" aria-live="polite">{qty}</span>
              <button data-testid="pdp-qty-inc" onClick={() => setQty((q) => Math.min(99, q + 1))} aria-label="Increase quantity">+</button>
            </div>
            <button className="btn-primary" data-testid="btn-pdp-add-cart" disabled={!p.inStock}
              onClick={() => {
                onAdd(p, qty); setAdded(true);
                clearTimeout(timer.current); timer.current = setTimeout(() => setAdded(false), 1500);
              }}>
              {added ? "✓ Added" : "Add to Cart"}
            </button>
          </div>
          {p.specs?.length > 0 && (
            <table className="specs"><tbody>
              {p.specs.map((s) => <tr key={s.label}><th scope="row">{s.label}</th><td>{s.value}</td></tr>)}
            </tbody></table>
          )}
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debQ, setDebQ] = useState("");
  const [sort, setSort] = useState("featured");
  const [cart, setCart] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [pdp, setPdp] = useState<Product | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState(false);
  const [promoMsg, setPromoMsg] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [checking, setChecking] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [m, setM] = useState({ viewH: 800, width: 328, top: 0, vw: 360 });
  const [firstRow, setFirstRow] = useState(0);
  const genRef = useRef(0);
  const loadingRef = useRef(false);
  const nextOffset = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const fmt = useMemo(() => {
    const f = new Intl.NumberFormat("en-US", { style: "currency", currency: config?.currency ?? "USD" });
    return (c: number) => f.format(c / 100);
  }, [config?.currency]);

  useEffect(() => {
    api("/api/v1/evercart/config").then((r) => r.json()).then(setConfig).catch(() => setError("Could not load store config."));
  }, []);
  useEffect(() => { const t = setTimeout(() => setDebQ(query.trim()), 250); return () => clearTimeout(t); }, [query]);

  const loadPage = useCallback(async (offset: number, reset: boolean) => {
    const gen = genRef.current;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    loadingRef.current = true; setLoading(true);
    try {
      const sp = new URLSearchParams({ offset: String(offset), limit: String(PAGE), sort });
      if (category !== "All") sp.set("category", category);
      if (debQ) sp.set("q", debQ);
      const r = await api(`/api/v1/evercart/products?${sp}`, { signal: ac.signal });
      if (!r.ok) throw new Error(String(r.status));
      const d: { items: Product[]; hasMore: boolean } = await r.json();
      if (gen !== genRef.current) return;
      setItems((prev) => {
        const base = reset ? [] : prev;
        const seen = new Set(base.map((i) => i.id));
        return [...base, ...d.items.filter((i) => !seen.has(i.id))];
      });
      nextOffset.current = offset + d.items.length;
      setHasMore(d.hasMore && d.items.length > 0);
      setError(null);
    } catch {
      if (gen === genRef.current && !ac.signal.aborted) setError("Could not load products.");
    } finally {
      if (gen === genRef.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [category, debQ, sort]);

  useEffect(() => {
    genRef.current++;
    nextOffset.current = 0;
    setItems([]); setHasMore(true);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setFirstRow(0);
    loadPage(0, true);
  }, [loadPage]);

  useEffect(() => {
    const el = scrollRef.current, g = listRef.current;
    if (!el || !g) return;
    const measure = () => setM((o) => {
      const n = { viewH: el.clientHeight, width: g.clientWidth, top: g.offsetTop, vw: window.innerWidth };
      return n.viewH === o.viewH && n.width === o.width && n.top === o.top && n.vw === o.vw ? o : n;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el); ro.observe(g);
    return () => ro.disconnect();
  }, [config]);

  const cols = m.vw >= 1200 ? 4 : m.vw >= 900 ? 3 : 2;
  const colW = Math.max(100, (m.width - GAP * (cols - 1)) / cols);
  const rowH = colW + INFO_H + GAP;
  const rows = Math.ceil(items.length / cols);
  const visRows = Math.ceil(m.viewH / rowH) + 1;

  const geo = useRef({ rowH, top: m.top });
  geo.current = { rowH, top: m.top };
  const raf = useRef(0);
  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      const { rowH: rh, top } = geo.current;
      setFirstRow(Math.max(0, Math.floor((el.scrollTop - top) / rh)));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const startRow = Math.max(0, firstRow - OVERSCAN);
  const endRow = Math.min(rows - 1, firstRow + visRows + OVERSCAN);

  useEffect(() => {
    if (hasMore && !loadingRef.current && items.length > 0 && endRow >= rows - 4) loadPage(nextOffset.current, false);
  }, [endRow, rows, hasMore, loading, items.length, loadPage]);

  const addToCart = useCallback((p: Product, q: number) => {
    setOrder(null);
    setCart((c) => {
      const i = c.findIndex((l) => l.product.id === p.id);
      if (i < 0) return [...c, { product: p, qty: q }];
      const n = c.slice(); n[i] = { ...n[i], qty: n[i].qty + q }; return n;
    });
  }, []);
  const setQty = (id: string, q: number) =>
    setCart((c) => (q <= 0 ? c.filter((l) => l.product.id !== id) : c.map((l) => (l.product.id === id ? { ...l, qty: q } : l))));
  const openPdp = useCallback((p: Product) => setPdp(p), []);

  const count = cart.reduce((s, l) => s + l.qty, 0);
  const subtotal = cart.reduce((s, l) => s + l.qty * l.product.priceCents, 0);
  const discount = promo && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = config ? Math.round((subtotal - discount) * config.taxRate) : 0;
  const total = subtotal - discount + tax;

  const applyPromo = () => {
    if (!config) return;
    if (promoInput.trim().toUpperCase() === config.discountCode.toUpperCase()) {
      setPromo(true); setPromoMsg(`${config.discountCode} applied — ${config.discountPct}% off`);
    } else { setPromo(false); setPromoMsg("Invalid promo code"); }
  };
  const checkout = async () => {
    if (!cart.length) return;
    setChecking(true);
    try {
      const r = await api("/api/v1/evercart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: cart.map((l) => ({ productId: l.product.id, quantity: l.qty })),
          ...(promo && config ? { promoCode: config.discountCode } : {}),
        }),
      });
      if (!r.ok) throw new Error();
      const o: Order = await r.json();
      setOrder(o); setCart([]); setPromo(false); setPromoInput(""); setPromoMsg("");
    } catch { setPromoMsg("Checkout failed. Please try again."); }
    finally { setChecking(false); }
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (cartOpen) setCartOpen(false); else if (pdp) setPdp(null); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [cartOpen, pdp]);

  const cards = [];
  for (let i = startRow * cols, e = Math.min(items.length, (endRow + 1) * cols); i < e; i++) {
    const p = items[i], r = Math.floor(i / cols), c = i % cols;
    cards.push(<Card key={p.id} p={p} fmt={fmt} onOpen={openPdp} onAdd={addToCart}
      x={c * (colW + GAP)} y={r * rowH} w={colW} high={r < 2} />);
  }

  return (
    <main data-testid="app-root" className="app">
      <section className="storefront" data-testid="screen-storefront" aria-hidden={!!pdp}>
        <header className="topbar">
          <span className="logo">EverCart</span>
          <input data-testid="input-search" className="search" type="search" placeholder="Search products…"
            aria-label="Search products" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select data-testid="select-sort" className="sort" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
          </select>
          <button className="btn-cart" data-testid="btn-open-cart" onClick={() => setCartOpen(true)} aria-label={`Open cart, ${count} items`}>
            🛒 <span className="badge-count" data-testid="cart-badge" aria-live="polite">{count}</span>
          </button>
        </header>
        <div className="scroller" data-testid="product-grid" ref={scrollRef} onScroll={onScroll} aria-busy={loading}>
          <div className="content">
            {config && (
              <div className="hero" data-testid="hero-banner">
                <Img src={asset(config.heroBanner.imageUrl)} alt={config.heroBanner.title} className="hero-img" high />
                <div className="hero-text">
                  <span className="hero-kicker">{config.seasonId} · {config.featuredCategory}</span>
                  <h2>{config.heroBanner.title}</h2>
                  <p>{config.heroBanner.subtitle}</p>
                </div>
              </div>
            )}
            <nav className="chips" aria-label="Categories">
              {(config?.categories ?? ["All"]).map((c) => (
                <button key={c} data-testid={`cat-chip-${c.toLowerCase()}`} aria-pressed={category === c}
                  className={`chip ${category === c ? "on" : ""}`} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </nav>
            <div ref={listRef} className="grid" role="list" aria-label="Products" style={{ height: Math.max(0, rows * rowH - GAP) }}>
              {cards}
            </div>
            <div className="status" aria-live="polite">
              {error ? <span className="err">{error} <button className="btn-ghost" onClick={() => loadPage(nextOffset.current, items.length === 0)}>Retry</button></span>
                : loading ? "Loading products…" : items.length === 0 ? "No products found." : !hasMore ? `All ${items.length} products shown` : ""}
            </div>
          </div>
        </div>
      </section>

      {pdp && <Pdp summary={pdp} fmt={fmt} onBack={() => setPdp(null)} onAdd={addToCart} onCart={() => setCartOpen(true)} cartCount={count} />}

      {cartOpen && (
        <div className="backdrop" onClick={() => setCartOpen(false)}>
          <aside className="drawer" data-testid="drawer-cart" role="dialog" aria-modal="true" aria-label="Shopping cart" onClick={(e) => e.stopPropagation()}>
            <header className="drawer-head">
              <h2>Your Cart ({count})</h2>
              <button className="btn-ghost" onClick={() => setCartOpen(false)} aria-label="Close cart">✕</button>
            </header>
            {order && (
              <div className="confirm" role="status">
                <strong>Order confirmed!</strong>
                <span>Order ID: <code data-testid="order-confirmation-id">{order.orderId}</code></span>
                <span className="muted">Charged {fmt(order.totalCents)}{order.promoApplied ? " (promo applied)" : ""}</span>
              </div>
            )}
            <ul className="lines">
              {cart.length === 0 && !order && <li className="muted empty">Your cart is empty.</li>}
              {cart.map(({ product: p, qty }) => (
                <li key={p.id} className="line" data-testid={`cart-line-${p.id}`}>
                  <Img src={img(p.id, "main", 256)} alt="" accent={p.accentHex} className="line-img" />
                  <div className="line-info">
                    <div className="line-title">{p.title}</div>
                    <div className="muted">{fmt(p.priceCents)} each</div>
                    <div className="stepper sm">
                      <button onClick={() => setQty(p.id, qty - 1)} aria-label={`Decrease ${p.title}`}>−</button>
                      <span>{qty}</span>
                      <button onClick={() => setQty(p.id, qty + 1)} aria-label={`Increase ${p.title}`}>+</button>
                    </div>
                  </div>
                  <div className="line-right">
                    <strong>{fmt(p.priceCents * qty)}</strong>
                    <button className="btn-link" onClick={() => setQty(p.id, 0)} aria-label={`Remove ${p.title}`}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="drawer-foot">
              <div className="promo">
                <input data-testid="input-promo" placeholder="Promo code" aria-label="Promo code" value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && applyPromo()} />
                <button className="btn-secondary" data-testid="btn-apply-promo" onClick={applyPromo}>Apply</button>
              </div>
              {promoMsg && <div className={promo ? "ok" : "err"} role="status">{promoMsg}</div>}
              <dl className="totals">
                <div><dt>Subtotal</dt><dd>{fmt(subtotal)}</dd></div>
                {promo && <div className="ok"><dt>Discount ({config?.discountPct}%)</dt><dd>−{fmt(discount)}</dd></div>}
                <div><dt>Tax ({((config?.taxRate ?? 0) * 100).toFixed(2)}%)</dt><dd>{fmt(tax)}</dd></div>
                <div className="grand"><dt>Total</dt><dd data-testid="cart-total">{fmt(total)}</dd></div>
              </dl>
              <button className="btn-primary wide" data-testid="btn-checkout" disabled={!cart.length || checking} onClick={checkout}>
                {checking ? "Placing order…" : "Checkout"}
              </button>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
