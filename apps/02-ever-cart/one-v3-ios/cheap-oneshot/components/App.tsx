import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
  badge?: string; summary?: string; description?: string;
  specs?: Spec[]; imageUrl?: string; galleryUrls?: string[]; accentHex?: string;
};
type Config = {
  seasonId: string; fixedClockIso: string; productCount: number; currency: string;
  taxRate: number; featuredCategory: string; discountCode: string; discountPct: number;
  categories: string[]; heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl: string };
};

const LIMIT = 40;
const CATS = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
const SORTS = [
  { label: "Featured", value: "featured" },
  { label: "Price: Low to High", value: "price_asc" },
  { label: "Price: High to Low", value: "price_desc" },
  { label: "Rating", value: "rating" },
];

function fmt(cents: number) {
  return "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function stars(r: number) {
  const f = Math.round(r);
  return "★".repeat(Math.min(5, f)) + "☆".repeat(5 - Math.min(5, f));
}

export default function App() {
  const env = getAppBenchEnv();
  const base = env.fixtureBaseUrl.replace(/\/$/, "");
  const nonce = env.runNonce;
  const headers = useMemo(() => ({ "X-AppBench-Run-Nonce": nonce }), [nonce]);

  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debQ, setDebQ] = useState("");
  const [sort, setSort] = useState("featured");

  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdpDetail, setPdpDetail] = useState<Product | null>(null);
  const [pdpImg, setPdpImg] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);

  const [cart, setCart] = useState<Record<string, { p: Product; qty: number }>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState("");
  const [promoOk, setPromoOk] = useState(false);
  const [promoMsg, setPromoMsg] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const offsetRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const reqRef = useRef(0);

  const imgCard = useCallback((id: string) => `${base}/assets/product/${id}/main.bmp?size=256&nonce=${encodeURIComponent(nonce)}`, [base, nonce]);
  const imgGal = useCallback((id: string, name: string) => `${base}/assets/product/${id}/${name}.bmp?size=512&nonce=${encodeURIComponent(nonce)}`, [base, nonce]);

  useEffect(() => {
    const t = setTimeout(() => setDebQ(query), 400);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    fetch(`${base}/api/v1/evercart/config`, { headers }).then(r => r.json()).then(setConfig).catch(() => {});
  }, [base]);

  const loadPage = useCallback(async (offset: number, reset: boolean) => {
    if (loading && !reset) return;
    setLoading(true);
    const my = ++reqRef.current;
    const cat = category === "All" ? "" : category;
    const q = `offset=${offset}&limit=${LIMIT}${cat ? `&category=${encodeURIComponent(cat)}` : ""}${debQ ? `&q=${encodeURIComponent(debQ)}` : ""}${sort && sort !== "featured" ? `&sort=${encodeURIComponent(sort)}` : ""}`;
    try {
      const r = await fetch(`${base}/api/v1/evercart/products?${q}`, { headers });
      const j = await r.json();
      if (my !== reqRef.current) return;
      const list: Product[] = j.items ?? [];
      let sorted = [...list];
      if (sort === "price_asc") sorted.sort((a, b) => a.priceCents - b.priceCents);
      else if (sort === "price_desc") sorted.sort((a, b) => b.priceCents - a.priceCents);
      else if (sort === "rating") sorted.sort((a, b) => b.rating - a.rating);
      setItems(prev => reset ? sorted : [...prev, ...sorted]);
      setTotal(j.total ?? 0);
      setHasMore(j.hasMore ?? sorted.length >= LIMIT);
      offsetRef.current = offset + sorted.length;
    } catch {}
    setLoading(false);
  }, [base, headers, category, debQ, sort]);

  useEffect(() => {
    offsetRef.current = 0;
    setItems([]);
    setHasMore(true);
    loadPage(0, true);
    window.scrollTo(0, 0);
  }, [category, debQ, sort]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const ob = new IntersectionObserver(es => {
      if (es[0].isIntersecting && hasMore && !loading) loadPage(offsetRef.current, false);
    }, { rootMargin: "800px" });
    ob.observe(el);
    return () => ob.disconnect();
  }, [hasMore, loading, loadPage, items.length]);

  useEffect(() => {
    if (!pdpId) { setPdpDetail(null); return; }
    const cached = items.find(i => i.id === pdpId);
    if (cached) setPdpDetail(cached);
    setPdpImg(0); setPdpQty(1);
    fetch(`${base}/api/v1/evercart/products/${pdpId}`, { headers }).then(r => r.json()).then(j => {
      const p = (j as any).item ?? j;
      if (p && p.id) setPdpDetail(p);
    }).catch(() => {});
  }, [pdpId]);

  const addToCart = useCallback((p: Product, qty: number) => {
    setCart(prev => ({ ...prev, [p.id]: { p, qty: (prev[p.id]?.qty ?? 0) + qty } }));
  }, []);

  const cartList = Object.values(cart);
  const cartCount = cartList.reduce((s, l) => s + l.qty, 0);
  const subtotal = cartList.reduce((s, l) => s + l.p.priceCents * l.qty, 0);
  const discPct = promoOk && config ? config.discountPct : 0;
  const discount = Math.round(subtotal * discPct / 100);
  const taxRate = config?.taxRate ?? 0.0825;
  const tax = Math.round((subtotal - discount) * taxRate);
  const grand = subtotal - discount + tax;

  const applyPromo = () => {
    if (!config) return;
    if (promo.trim().toUpperCase() === config.discountCode.toUpperCase()) { setPromoOk(true); setPromoMsg("Promo applied"); }
    else { setPromoOk(false); setPromoMsg("Invalid code"); }
  };

  const checkout = async () => {
    setChecking(true);
    try {
      const r = await fetch(`${base}/api/v1/evercart/checkout`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ items: cartList.map(l => ({ productId: l.p.id, quantity: l.qty })), promoCode: promoOk ? promo : "" }),
      });
      const j = await r.json();
      if (j.orderId) setOrderId(j.orderId);
    } catch {}
    setChecking(false);
  };

  const heroImg = config ? `${base}${config.heroBanner.imageUrl}?size=512&nonce=${encodeURIComponent(nonce)}` : "";

  return (
    <main data-testid="app-root" style={{ fontFamily: "system-ui,-apple-system,sans-serif", background: "#f6f7f9", minHeight: "100vh", color: "#111" }}>
      <style>{`
        .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
        @media(min-width:900px){.grid{grid-template-columns:repeat(4,1fr);max-width:1200px;margin:0 auto}}
        .card{background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08);cursor:pointer;display:flex;flex-direction:column}
        .sq{aspect-ratio:1/1;width:100%;object-fit:cover;background:#e5e7eb;display:block}
        .chip{white-space:nowrap;border:1px solid #ddd;background:#fff;border-radius:999px;padding:6px 14px;font-size:13px;cursor:pointer}
        .chip.on{background:#111;color:#fff;border-color:#111}
      `}</style>

      <div data-testid="screen-storefront" style={{ display: pdpId ? "none" : "block" }}>
        <header style={{ position: "sticky", top: 0, zIndex: 20, background: "#fff", borderBottom: "1px solid #eee", padding: "10px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: 1200, margin: "0 auto" }}>
            <strong style={{ fontSize: 20 }}>EverCart</strong>
            <input data-testid="input-search" placeholder="Search products…" value={query} onChange={e => setQuery(e.target.value)}
              style={{ flex: 1, padding: "8px 12px", borderRadius: 8, border: "1px solid #ddd" }} />
            <select data-testid="select-sort" value={sort} onChange={e => setSort(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid #ddd" }}>
              {SORTS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <button data-testid="btn-open-cart" onClick={() => setCartOpen(true)} style={{ position: "relative", padding: "8px 12px", borderRadius: 8, border: "1px solid #111", background: "#111", color: "#fff", cursor: "pointer" }}>
              Cart
              <span data-testid="cart-badge" style={{ position: "absolute", top: -8, right: -8, background: "#e11d48", color: "#fff", borderRadius: 999, minWidth: 20, height: 20, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 5px" }}>{cartCount}</span>
            </button>
          </div>
        </header>

        {config && (
          <section data-testid="hero-banner" style={{ maxWidth: 1200, margin: "12px auto", borderRadius: 16, overflow: "hidden", background: "#111", color: "#fff", display: "flex", minHeight: 160 }}>
            <div style={{ padding: 20, flex: 1 }}>
              <h2 style={{ margin: "0 0 6px" }}>{config.heroBanner.title}</h2>
              <p style={{ margin: 0, opacity: 0.8, fontSize: 14 }}>{config.heroBanner.subtitle}</p>
            </div>
            {heroImg && <img src={heroImg} alt="hero" style={{ width: 220, objectFit: "cover" }} />}
          </section>
        )}

        <nav style={{ display: "flex", gap: 8, overflowX: "auto", padding: "4px 12px", maxWidth: 1200, margin: "0 auto" }} aria-label="categories">
          {(config?.categories?.length ? config.categories : CATS).map(c => (
            <button key={c} data-testid={`cat-chip-${c.toLowerCase()}`} onClick={() => setCategory(c)}
              className={"chip" + (category === c ? " on" : "")}>{c}</button>
          ))}
        </nav>

        <div data-testid="product-grid" className="grid" role="list">
          {items.map(p => (
            <article key={p.id} data-testid={`product-card-${p.id}`} role="listitem" className="card" onClick={() => setPdpId(p.id)}>
              <div style={{ position: "relative" }}>
                <img src={imgCard(p.id)} alt={p.title} loading="lazy" decoding="async" className="sq" />
                {p.badge && <span style={{ position: "absolute", top: 8, left: 8, background: "#2563eb", color: "#fff", fontSize: 11, padding: "2px 8px", borderRadius: 999 }}>{p.badge}</span>}
              </div>
              <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                <div style={{ fontSize: 11, color: "#666" }}>{p.brand}</div>
                <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, overflow: "hidden", minHeight: 34 }}>{p.title}</div>
                <div style={{ fontWeight: 800 }}>{fmt(p.priceCents)}</div>
                <div style={{ fontSize: 12, color: "#b45309" }}>{stars(p.rating)} <span style={{ color: "#666" }}>({p.reviewCount})</span></div>
                <button data-testid={`btn-quick-add-${p.id}`} onClick={e => { e.stopPropagation(); addToCart(p, 1); }}
                  style={{ marginTop: "auto", background: "#111", color: "#fff", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", fontWeight: 700 }}>Add</button>
              </div>
            </article>
          ))}
        </div>
        <div ref={sentinelRef} style={{ height: 40, textAlign: "center", color: "#888", fontSize: 13 }}>
          {loading ? "Loading…" : hasMore ? `Showing ${items.length} of ${total}` : `All ${items.length} loaded`}
        </div>
      </div>

      {pdpId && (
        <div data-testid="screen-pdp" style={{ position: "fixed", inset: 0, background: "#f6f7f9", zIndex: 30, overflowY: "auto" }}>
          <div style={{ maxWidth: 900, margin: "0 auto", background: "#fff", minHeight: "100%" }}>
            <div style={{ position: "sticky", top: 0, background: "#fff", padding: 12, borderBottom: "1px solid #eee", display: "flex", gap: 10, alignItems: "center", zIndex: 2 }}>
              <button data-testid="btn-pdp-back" onClick={() => setPdpId(null)} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #ddd", background: "#fff", cursor: "pointer" }}>Back</button>
              <button onClick={() => setCartOpen(true)} style={{ marginLeft: "auto", padding: "8px 14px", borderRadius: 8, background: "#111", color: "#fff", border: "none" }}>Cart ({cartCount})</button>
            </div>
            {!pdpDetail ? <p style={{ padding: 20 }}>Loading…</p> : (
              <div style={{ padding: 16 }}>
                <img src={imgGal(pdpDetail.id, ["main", "angle-2", "angle-3"][pdpImg])} alt={pdpDetail.title}
                  style={{ width: "100%", maxHeight: 420, objectFit: "cover", borderRadius: 12, background: "#eee", aspectRatio: "1/1" }} />
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  {["main", "angle-2", "angle-3"].map((n, i) => (
                    <button key={n} data-testid={`pdp-thumb-${i}`} onClick={() => setPdpImg(i)}
                      style={{ border: pdpImg === i ? "2px solid #111" : "2px solid transparent", borderRadius: 8, padding: 0, cursor: "pointer", background: "none" }}>
                      <img src={imgGal(pdpDetail.id, n)} alt={n} loading="lazy" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 6, display: "block" }} />
                    </button>
                  ))}
                </div>
                <h1 style={{ margin: "14px 0 4px" }}>{pdpDetail.title}</h1>
                <div style={{ color: "#666", fontSize: 13 }}>{pdpDetail.sku} · {pdpDetail.brand} · {pdpDetail.category}</div>
                <div style={{ fontSize: 24, fontWeight: 800, margin: "8px 0" }}>{fmt(pdpDetail.priceCents)}</div>
                <div style={{ color: pdpDetail.inStock ? "green" : "red", fontWeight: 600 }}>{pdpDetail.inStock ? "In Stock" : "Out of Stock"}</div>
                <p style={{ color: "#333", fontSize: 14 }}>{pdpDetail.description ?? pdpDetail.summary}</p>
                {pdpDetail.specs && (
                  <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse", marginTop: 8 }}>
                    <tbody>{pdpDetail.specs.map((s, i) => (
                      <tr key={i} style={{ borderTop: "1px solid #eee" }}><td style={{ padding: 6, color: "#666" }}>{s.label}</td><td style={{ padding: 6, fontWeight: 600 }}>{s.value}</td></tr>
                    ))}</tbody>
                  </table>
                )}
                <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 16 }}>
                  <button data-testid="pdp-qty-dec" onClick={() => setPdpQty(q => Math.max(1, q - 1))} style={{ width: 36, height: 36, borderRadius: 8, border: "1px solid #ddd" }}>-</button>
                  <span data-testid="pdp-qty-value">{pdpQty}</span>
                  <button data-testid="pdp-qty-inc" onClick={() => setPdpQty(q => q + 1)} style={{ width: 36, height: 36, borderRadius: 8, border: "1px solid #ddd" }}>+</button>
                  <button data-testid="btn-pdp-add-cart" onClick={() => { addToCart(pdpDetail, pdpQty); }} style={{ flex: 1, background: "#111", color: "#fff", border: "none", borderRadius: 10, padding: 14, fontWeight: 800, cursor: "pointer" }}>Add to Cart</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {cartOpen && (
        <div data-testid="drawer-cart" role="dialog" style={{ position: "fixed", inset: 0, zIndex: 50 }}>
          <div onClick={() => setCartOpen(false)} style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,.4)" }} />
          <aside style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "min(420px,92vw)", background: "#fff", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: 14, borderBottom: "1px solid #eee", display: "flex", alignItems: "center" }}>
              <strong>Cart ({cartCount})</strong>
              <button onClick={() => setCartOpen(false)} style={{ marginLeft: "auto", border: "1px solid #ddd", background: "#fff", borderRadius: 8, padding: "6px 12px" }}>Close</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              {cartList.length === 0 && <p style={{ color: "#666" }}>Your cart is empty.</p>}
              {cartList.map(l => (
                <div key={l.p.id} style={{ display: "flex", gap: 10, border: "1px solid #eee", borderRadius: 10, padding: 8 }}>
                  <img src={imgCard(l.p.id)} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 8, background: "#eee" }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{l.p.title}</div>
                    <div style={{ fontSize: 12, color: "#666" }}>{fmt(l.p.priceCents)} each</div>
                    <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 6 }}>
                      <button onClick={() => setCart(prev => { const n = { ...prev }; const q = n[l.p.id].qty - 1; if (q <= 0) delete n[l.p.id]; else n[l.p.id] = { ...n[l.p.id], qty: q }; return n; })} style={{ width: 26, height: 26 }}>-</button>
                      <span>{l.qty}</span>
                      <button onClick={() => setCart(prev => ({ ...prev, [l.p.id]: { ...prev[l.p.id], qty: prev[l.p.id].qty + 1 } }))} style={{ width: 26, height: 26 }}>+</button>
                      <button onClick={() => setCart(prev => { const n = { ...prev }; delete n[l.p.id]; return n; })} style={{ marginLeft: "auto", fontSize: 12 }}>Remove</button>
                    </div>
                  </div>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <input data-testid="input-promo" value={promo} onChange={e => setPromo(e.target.value)} placeholder={`Promo (${config?.discountCode ?? "WINTER15"})`}
                  style={{ flex: 1, padding: 10, borderRadius: 8, border: "1px solid #ddd" }} />
                <button data-testid="btn-apply-promo" onClick={applyPromo} style={{ padding: "10px 16px", borderRadius: 8, background: "#2563eb", color: "#fff", border: "none", fontWeight: 700 }}>Apply</button>
              </div>
              {promoMsg && <div style={{ fontSize: 13, color: promoOk ? "green" : "red" }}>{promoMsg}</div>}
              <div style={{ fontSize: 14, display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
                {promoOk && <div style={{ display: "flex", justifyContent: "space-between", color: "green" }}><span>Discount</span><span>-{fmt(discount)}</span></div>}
                <div style={{ display: "flex", justifyContent: "space-between" }}><span>Tax</span><span>{fmt(tax)}</span></div>
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, fontSize: 18 }}><span>Total</span><span data-testid="cart-total">{fmt(grand)}</span></div>
              </div>
              {orderId && <div data-testid="order-confirmation-id" style={{ background: "#ecfdf5", border: "1px solid #6ee7b7", borderRadius: 8, padding: 10, fontWeight: 700 }}>{orderId}</div>}
            </div>
            <div style={{ padding: 14, borderTop: "1px solid #eee" }}>
              <button data-testid="btn-checkout" disabled={cartList.length === 0 || checking} onClick={checkout}
                style={{ width: "100%", background: "#111", color: "#fff", border: "none", borderRadius: 10, padding: 14, fontWeight: 800, cursor: "pointer", opacity: cartList.length === 0 ? 0.5 : 1 }}>
                {checking ? "Checking out…" : "Checkout"}
              </button>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
