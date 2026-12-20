import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return {
    fixtureBaseUrl: "http://127.0.0.1:4747",
    runNonce: "dev-local",
  };
}

type Spec = { label: string; value: string };
type ProductItem = {
  id: string;
  sku: string;
  title: string;
  brand: string;
  category: string;
  priceCents: number;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  badge?: string;
  summary?: string;
  description?: string;
  specs?: Spec[];
  imageUrl?: string;
  galleryUrls?: string[];
  accentHex?: string;
};
type Config = {
  seasonId: string;
  fixedClockIso: string;
  productCount: number;
  currency: string;
  taxRate: number;
  featuredCategory: string;
  discountCode: string;
  discountPct: number;
  categories: string[];
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};

function formatPrice(cents: number): string {
  const dollars = cents / 100;
  return (
    "$" +
    dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function stars(rating: number): string {
  const full = Math.round(rating);
  return "★".repeat(Math.max(0, Math.min(5, full))) + "☆".repeat(5 - Math.max(0, Math.min(5, full)));
}

function normalizeBase(u: string): string {
  return u.replace(/\/$/, "");
}

export default function App() {
  const env = getAppBenchEnv();
  const base = normalizeBase(env.fixtureBaseUrl);
  const nonce = env.runNonce;

  const [config, setConfig] = useState<Config | null>(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [sort, setSort] = useState("featured");

  const [items, setItems] = useState<ProductItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdpSummary, setPdpSummary] = useState<ProductItem | null>(null);
  const [pdpDetail, setPdpDetail] = useState<ProductItem | null>(null);
  const [pdpImageIdx, setPdpImageIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);

  const [cart, setCart] = useState<Record<string, { product: ProductItem; qty: number }>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoApplied, setPromoApplied] = useState<string | null>(null);
  const [promoError, setPromoError] = useState("");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [serverTotals, setServerTotals] = useState<any | null>(null);

  const savedScroll = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef(0);
  const requestSeq = useRef(0);

  const headers = useMemo(() => ({ "X-AppBench-Run-Nonce": nonce }), [nonce]);

  const cardImg = useCallback(
    (id: string) =>
      `${base}/assets/product/${id}/main.bmp?size=256&nonce=${encodeURIComponent(nonce)}`,
    [base, nonce]
  );
  const pdpImgs = useCallback(
    (id: string) => [
      `${base}/assets/product/${id}/main.bmp?size=512&nonce=${encodeURIComponent(nonce)}`,
      `${base}/assets/product/${id}/angle-2.bmp?size=512&nonce=${encodeURIComponent(nonce)}`,
      `${base}/assets/product/${id}/angle-3.bmp?size=512&nonce=${encodeURIComponent(nonce)}`,
    ],
    [base, nonce]
  );
  const thumbImg = useCallback(
    (id: string) =>
      `${base}/assets/product/${id}/main.bmp?size=128&nonce=${encodeURIComponent(nonce)}`,
    [base, nonce]
  );

  const heroImg = useMemo(() => {
    if (!config?.heroBanner?.imageUrl) return "";
    const u = config.heroBanner.imageUrl;
    const abs = u.startsWith("http") ? u : `${base}${u.startsWith("/") ? "" : "/"}${u}`;
    const sep = abs.includes("?") ? "&" : "?";
    return `${abs}${sep}size=1024&nonce=${encodeURIComponent(nonce)}`;
  }, [config, base, nonce]);

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // fetch config once
  useEffect(() => {
    let cancelled = false;
    fetch(`${base}/api/v1/evercart/config`, { headers })
      .then((r) => r.json())
      .then((c: Config) => {
        if (cancelled) return;
        setConfig(c);
        if (c.categories && c.categories.length > 0 && !c.categories.includes("All")) {
          // keep All anyway
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [base, headers]);

  const buildProductsUrl = useCallback(
    (offset: number) => {
      const p = new URLSearchParams();
      p.set("offset", String(offset));
      p.set("limit", "40");
      p.set("category", category);
      if (debouncedQuery) p.set("q", debouncedQuery);
      if (sort) p.set("sort", sort);
      return `${base}/api/v1/evercart/products?${p.toString()}`;
    },
    [base, category, debouncedQuery, sort]
  );

  // reset + first page on filter change
  useEffect(() => {
    let cancelled = false;
    const seq = ++requestSeq.current;
    setLoading(true);
    setItems([]);
    offsetRef.current = 0;
    setHasMore(true);
    fetch(buildProductsUrl(0), { headers })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || requestSeq.current !== seq) return;
        setItems(d.items ?? []);
        setTotal(d.total ?? 0);
        setHasMore(Boolean(d.hasMore));
        offsetRef.current = (d.offset ?? 0) + (d.items?.length ?? 0);
      })
      .finally(() => {
        if (!cancelled && requestSeq.current === seq) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [buildProductsUrl, headers]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    const off = offsetRef.current;
    try {
      const r = await fetch(buildProductsUrl(off), { headers });
      const d = await r.json();
      const newItems: ProductItem[] = d.items ?? [];
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const it of newItems) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            merged.push(it);
          }
        }
        return merged;
      });
      setTotal(d.total ?? 0);
      setHasMore(Boolean(d.hasMore));
      offsetRef.current = off + newItems.length;
    } catch {
    } finally {
      setLoadingMore(false);
    }
  }, [loading, loadingMore, hasMore, buildProductsUrl, headers]);

  // infinite scroll sentinel
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) loadMore();
        }
      },
      { rootMargin: "800px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, items.length]);

  // PDP detail fetch
  useEffect(() => {
    if (!pdpId) {
      setPdpDetail(null);
      return;
    }
    setPdpImageIdx(0);
    setPdpQty(1);
    let cancelled = false;
    fetch(`${base}/api/v1/evercart/products/${pdpId}`, { headers })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const prod: ProductItem = (d as any).item ?? d;
        setPdpDetail(prod);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdpId, base, headers]);

  const openPdp = (p: ProductItem) => {
    savedScroll.current = typeof window !== "undefined" ? window.scrollY : 0;
    setPdpSummary(p);
    setPdpId(p.id);
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  };
  const closePdp = () => {
    setPdpId(null);
    setPdpDetail(null);
    requestAnimationFrame(() => {
      if (typeof window !== "undefined") window.scrollTo(0, savedScroll.current);
    });
  };

  const addToCart = (p: ProductItem, qty: number) => {
    setCart((prev) => {
      const existing = prev[p.id];
      return {
        ...prev,
        [p.id]: { product: p, qty: (existing?.qty ?? 0) + qty },
      };
    });
  };

  const cartList = useMemo(() => Object.values(cart), [cart]);
  const cartCount = useMemo(() => cartList.reduce((a, l) => a + l.qty, 0), [cartList]);
  const subtotalCents = useMemo(
    () => cartList.reduce((a, l) => a + l.product.priceCents * l.qty, 0),
    [cartList]
  );
  const discountPct = config?.discountPct ?? 0;
  const discountCents = useMemo(() => {
    if (!promoApplied) return 0;
    return Math.round((subtotalCents * discountPct) / 100);
  }, [promoApplied, subtotalCents, discountPct]);
  const taxRate = config?.taxRate ?? 0;
  const taxCents = useMemo(
    () => Math.round((subtotalCents - discountCents) * taxRate),
    [subtotalCents, discountCents, taxRate]
  );
  const grandTotal = subtotalCents - discountCents + taxCents;

  const applyPromo = () => {
    setPromoError("");
    const code = promoInput.trim();
    if (!config) return;
    if (code === config.discountCode) {
      setPromoApplied(code);
    } else {
      setPromoApplied(null);
      setPromoError(`Invalid code. Try ${config.discountCode}`);
    }
  };

  const checkout = async () => {
    setCheckoutLoading(true);
    try {
      const body = {
        items: cartList.map((l) => ({ productId: l.product.id, quantity: l.qty })),
        promoCode: promoApplied ?? "",
      };
      const r = await fetch(`${base}/api/v1/evercart/checkout`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      setOrderId(d.orderId);
      setServerTotals(d);
    } catch {
    } finally {
      setCheckoutLoading(false);
    }
  };

  const categories: string[] =
    config?.categories?.length
      ? config.categories
      : ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];

  const pdpProduct: ProductItem | null = pdpDetail ?? pdpSummary;
  const gallery = pdpId ? pdpImgs(pdpId) : [];

  return (
    <>
      {!pdpId ? (
        <main data-testid="screen-storefront" className="ec-root">
          <header className="ec-topbar">
            <div className="ec-topbar-inner">
              <span className="ec-logo">EverCart</span>
              <input
                data-testid="input-search"
                className="ec-search"
                type="text"
                placeholder="Search products…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search products"
              />
              <select
                data-testid="select-sort"
                className="ec-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort products"
              >
                <option value="featured">Featured</option>
                <option value="price-asc">Price: Low→High</option>
                <option value="price-desc">Price: High→Low</option>
                <option value="rating">Rating</option>
              </select>
              <button
                data-testid="btn-open-cart"
                className="ec-cart-btn"
                onClick={() => setCartOpen(true)}
                aria-label="Open cart"
              >
                🛒
                <span data-testid="cart-badge" className="ec-badge">
                  {cartCount}
                </span>
              </button>
            </div>
          </header>

          {config && (
            <section data-testid="hero-banner" className="ec-hero">
              <div className="ec-hero-text">
                <h1>{config.heroBanner.title}</h1>
                <p>{config.heroBanner.subtitle}</p>
                <span className="ec-hero-pill">{config.featuredCategory} collection</span>
              </div>
              {heroImg ? (
                <img
                  className="ec-hero-img"
                  src={heroImg}
                  alt={config.heroBanner.title}
                  decoding="async"
                />
              ) : null}
            </section>
          )}

          <nav className="ec-chips" aria-label="Categories">
            {categories.map((c) => (
              <button
                key={c}
                data-testid={`cat-chip-${c.toLowerCase()}`}
                className={`ec-chip${category === c ? " active" : ""}`}
                onClick={() => {
                  setCategory(c);
                  if (typeof window !== "undefined") window.scrollTo(0, 0);
                }}
              >
                {c}
              </button>
            ))}
          </nav>

          <section className="ec-meta">
            <span>
              {loading ? "Loading…" : `${total || items.length} products`}
              {category !== "All" ? ` in ${category}` : ""}
            </span>
          </section>

          <section data-testid="product-grid" className="ec-grid" role="list">
            {items.map((p) => (
              <article
                key={p.id}
                data-testid={`product-card-${p.id}`}
                className="ec-card"
                role="listitem"
                onClick={() => openPdp(p)}
                style={{ contentVisibility: "auto" } as any}
              >
                <div className="ec-card-imgwrap">
                  <img
                    className="ec-card-img"
                    src={cardImg(p.id)}
                    alt={p.title}
                    loading="lazy"
                    decoding="async"
                    width={256}
                    height={256}
                  />
                  {p.badge ? <span className="ec-card-badge">{p.badge}</span> : null}
                </div>
                <div className="ec-card-body">
                  <div className="ec-card-brand">{p.brand}</div>
                  <div className="ec-card-title">{p.title}</div>
                  <div className="ec-card-price">{formatPrice(p.priceCents)}</div>
                  <div className="ec-card-rating">
                    <span className="ec-stars">{stars(p.rating)}</span>
                    <span>
                      {p.rating.toFixed(1)} ({p.reviewCount})
                    </span>
                  </div>
                  <button
                    data-testid={`btn-quick-add-${p.id}`}
                    className="ec-add-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      addToCart(p, 1);
                    }}
                  >
                    Add
                  </button>
                </div>
              </article>
            ))}
          </section>
          <div ref={sentinelRef} style={{ height: 8 }} />
          {loadingMore ? <p className="ec-loading">Loading more…</p> : null}
          {!hasMore && items.length > 0 ? <p className="ec-loading">End of catalog</p> : null}
        </main>
      ) : (
        <main data-testid="screen-pdp" className="ec-root ec-pdp">
          <header className="ec-topbar">
            <div className="ec-topbar-inner">
              <button
                data-testid="btn-pdp-back"
                className="ec-back-btn"
                onClick={closePdp}
              >
                ← Back
              </button>
              <span className="ec-logo">EverCart</span>
              <button
                data-testid="btn-open-cart"
                className="ec-cart-btn"
                onClick={() => setCartOpen(true)}
                aria-label="Open cart"
              >
                🛒
                <span data-testid="cart-badge" className="ec-badge">
                  {cartCount}
                </span>
              </button>
            </div>
          </header>
          {pdpProduct ? (
            <div className="ec-pdp-body">
              <div className="ec-gallery">
                <img
                  className="ec-gallery-main"
                  src={gallery[pdpImageIdx] ?? cardImg(pdpProduct.id)}
                  alt={pdpProduct.title}
                  decoding="async"
                />
                <div className="ec-thumbs">
                  {gallery.map((g, i) => (
                    <button
                      key={i}
                      data-testid={`pdp-thumb-${i}`}
                      className={`ec-thumb${i === pdpImageIdx ? " active" : ""}`}
                      onClick={() => setPdpImageIdx(i)}
                      aria-label={`View angle ${i + 1}`}
                    >
                      <img src={g} alt={`Angle ${i + 1}`} loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="ec-pdp-info">
                <h1>{pdpProduct.title}</h1>
                <p className="ec-sku">{pdpProduct.sku}</p>
                <p className="ec-price-lg">{formatPrice(pdpProduct.priceCents)}</p>
                <p className={pdpProduct.inStock ? "ec-stock in" : "ec-stock out"}>
                  {pdpProduct.inStock ? "In Stock" : "Out of Stock"}
                </p>
                <p className="ec-rating-line">
                  <span className="ec-stars">{stars(pdpProduct.rating)}</span> {pdpProduct.rating?.toFixed(1)} ·{" "}
                  {pdpProduct.reviewCount} reviews
                </p>
                <p className="ec-desc">{pdpProduct.description ?? pdpProduct.summary}</p>
                {pdpDetail?.specs && pdpDetail.specs.length > 0 ? (
                  <table className="ec-specs">
                    <tbody>
                      {pdpDetail.specs.map((s, i) => (
                        <tr key={i}>
                          <th>{s.label}</th>
                          <td>{s.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                <div className="ec-qty-row">
                  <button
                    data-testid="pdp-qty-dec"
                    className="ec-qty-btn"
                    onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <span data-testid="pdp-qty-value" className="ec-qty-val">
                    {pdpQty}
                  </span>
                  <button
                    data-testid="pdp-qty-inc"
                    className="ec-qty-btn"
                    onClick={() => setPdpQty((q) => q + 1)}
                  >
                    +
                  </button>
                </div>
                <button
                  data-testid="btn-pdp-add-cart"
                  className="ec-primary"
                  onClick={() => {
                    if (pdpProduct) addToCart(pdpProduct, pdpQty);
                  }}
                >
                  Add to Cart
                </button>
              </div>
            </div>
          ) : (
            <p className="ec-loading">Loading product…</p>
          )}
        </main>
      )}

      {cartOpen ? (
        <div className="ec-overlay" onClick={() => setCartOpen(false)}>
          <section
            data-testid="drawer-cart"
            role="dialog"
            aria-label="Cart"
            className="ec-drawer"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="ec-drawer-head">
              <h2>Cart ({cartCount})</h2>
              <button onClick={() => setCartOpen(false)} aria-label="Close cart">
                ✕
              </button>
            </header>
            <div className="ec-drawer-items">
              {cartList.length === 0 ? (
                <p>Your cart is empty.</p>
              ) : (
                cartList.map((l) => (
                  <div key={l.product.id} className="ec-line">
                    <img src={thumbImg(l.product.id)} alt={l.product.title} loading="lazy" decoding="async" />
                    <div className="ec-line-info">
                      <div className="ec-line-title">{l.product.title}</div>
                      <div className="ec-line-price">{formatPrice(l.product.priceCents)} each</div>
                      <div className="ec-line-controls">
                        <button
                          onClick={() =>
                            setCart((prev) => {
                              const q = (prev[l.product.id]?.qty ?? 1) - 1;
                              if (q <= 0) {
                                const n = { ...prev };
                                delete n[l.product.id];
                                return n;
                              }
                              return { ...prev, [l.product.id]: { product: l.product, qty: q } };
                            })
                          }
                          aria-label={`Decrease ${l.product.title}`}
                        >
                          −
                        </button>
                        <span>{l.qty}</span>
                        <button
                          onClick={() =>
                            setCart((prev) => ({
                              ...prev,
                              [l.product.id]: { product: l.product, qty: (prev[l.product.id]?.qty ?? 0) + 1 },
                            }))
                          }
                          aria-label={`Increase ${l.product.title}`}
                        >
                          +
                        </button>
                        <button
                          onClick={() =>
                            setCart((prev) => {
                              const n = { ...prev };
                              delete n[l.product.id];
                              return n;
                            })
                          }
                          aria-label={`Remove ${l.product.title}`}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <div className="ec-line-total">{formatPrice(l.product.priceCents * l.qty)}</div>
                  </div>
                ))
              )}
            </div>
            <div className="ec-promo-row">
              <input
                data-testid="input-promo"
                className="ec-promo-input"
                placeholder="Promo code"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value)}
                aria-label="Promo code"
              />
              <button data-testid="btn-apply-promo" className="ec-apply" onClick={applyPromo}>
                Apply
              </button>
            </div>
            {promoError && !promoApplied ? <p className="ec-promo-err">{promoError}</p> : null}
            {promoApplied ? <p className="ec-promo-ok">Applied {promoApplied} (−{discountPct}%)</p> : null}
            <div className="ec-totals">
              <div>
                <span>Subtotal</span>
                <span>{formatPrice(subtotalCents)}</span>
              </div>
              {promoApplied ? (
                <div>
                  <span>Discount</span>
                  <span>−{formatPrice(discountCents)}</span>
                </div>
              ) : null}
              <div>
                <span>Tax</span>
                <span>{formatPrice(taxCents)}</span>
              </div>
              <div className="ec-grand">
                <span>Total</span>
                <span data-testid="cart-total">{formatPrice(grandTotal)}</span>
              </div>
            </div>
            <button
              data-testid="btn-checkout"
              className="ec-primary"
              disabled={cartList.length === 0 || checkoutLoading}
              onClick={checkout}
            >
              {checkoutLoading ? "Checking out…" : "Checkout"}
            </button>
            {orderId ? (
              <div className="ec-confirm">
                <p>Order confirmed!</p>
                <p data-testid="order-confirmation-id">{orderId}</p>
                {serverTotals ? (
                  <p className="ec-confirm-sub">
                    Total {formatPrice(serverTotals.totalCents ?? grandTotal)}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
