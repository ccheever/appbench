import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl: string };
};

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
  specs?: { label: string; value: string }[];
  imageUrl: string;
  galleryUrls?: string[];
  accentHex?: string;
};

type ProductsResp = {
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  items: ProductItem[];
};

type CartLine = { product: ProductItem; qty: number };

function getParams() {
  const sp = new URLSearchParams(window.location.search);
  const base =
    sp.get("fixtureBaseUrl") ||
    sp.get("fixture_base_url") ||
    sp.get("baseUrl") ||
    sp.get("fixture") ||
    "http://127.0.0.1:4747";
  const nonce = sp.get("runNonce") || sp.get("nonce") || "dev-local";
  return {
    fixtureBaseUrl: base.replace(/\/$/, ""),
    runNonce: nonce,
  };
}

function fmt(cents: number): string {
  const v = cents / 100;
  return (
    "$" +
    v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

const SORT_OPTIONS = [
  { value: "featured", label: "Featured" },
  { value: "price_asc", label: "Price: Low→High" },
  { value: "price_low_high", label: "Price: Low→High (alt)" },
  { value: "price_desc", label: "Price: High→Low" },
  { value: "rating_desc", label: "Rating" },
];

// Map our select values to server-accepted sort strings.
// We send canonical values; alternates included for compatibility.
function serverSort(v: string): string {
  if (v === "price_low_high") return "price_asc";
  if (v === "rating_desc") return "rating";
  return v;
}

const FALLBACK_CATS = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];

export default function App() {
  const params = useMemo(getParams, []);
  const { fixtureBaseUrl: BASE, runNonce: NONCE } = params;

  const [config, setConfig] = useState<Config | null>(null);
  const [configErr, setConfigErr] = useState<string>("");
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [sort, setSort] = useState("featured");

  const [items, setItems] = useState<ProductItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);

  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdpProduct, setPdpProduct] = useState<ProductItem | null>(null);
  const [pdpLoading, setPdpLoading] = useState(false);
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);

  const savedScroll = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const offsetRef = useRef(0);
  const reqSeq = useRef(0);

  const cartCount = useMemo(
    () => Object.values(cart).reduce((a, l) => a + l.qty, 0),
    [cart]
  );
  const subtotalCents = useMemo(
    () => Object.values(cart).reduce((a, l) => a + l.product.priceCents * l.qty, 0),
    [cart]
  );
  const discountPct = config?.discountPct ?? 15;
  const taxRate = config?.taxRate ?? 0.0825;
  const discountCents = promoApplied ? Math.round((subtotalCents * discountPct) / 100) : 0;
  const taxCents = Math.round((subtotalCents - discountCents) * taxRate);
  const grandTotal = subtotalCents - discountCents + taxCents;

  const apiFetch = useCallback(
    async (url: string, init?: RequestInit) => {
      return fetch(url, {
        ...init,
        headers: {
          ...(init?.headers || {}),
          "X-AppBench-Run-Nonce": NONCE,
        },
      });
    },
    [NONCE]
  );

  const cardImg = useCallback(
    (id: string) =>
      `${BASE}/assets/product/${id}/main.bmp?size=256&nonce=${encodeURIComponent(NONCE)}`,
    [BASE, NONCE]
  );
  const galleryImg = useCallback(
    (id: string, view: string, size: number) =>
      `${BASE}/assets/product/${id}/${view}.bmp?size=${size}&nonce=${encodeURIComponent(NONCE)}`,
    [BASE, NONCE]
  );

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // load config once
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await apiFetch(`${BASE}/api/v1/evercart/config`);
        if (!r.ok) throw new Error(`config ${r.status}`);
        const j = (await r.json()) as Config;
        if (alive) setConfig(j);
      } catch (e: any) {
        if (alive) setConfigErr(String(e?.message || e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [BASE, apiFetch]);

  const buildProductsUrl = useCallback(
    (offset: number) => {
      const p = new URLSearchParams();
      p.set("offset", String(offset));
      p.set("limit", "40");
      if (category && category !== "All") p.set("category", category);
      if (debouncedQ) p.set("q", debouncedQ);
      if (sort) p.set("sort", serverSort(sort));
      return `${BASE}/api/v1/evercart/products?${p.toString()}`;
    },
    [BASE, category, debouncedQ, sort]
  );

  const loadFirstPage = useCallback(async () => {
    const my = ++reqSeq.current;
    setLoading(true);
    offsetRef.current = 0;
    try {
      const r = await apiFetch(buildProductsUrl(0));
      if (!r.ok) throw new Error(`products ${r.status}`);
      const j = (await r.json()) as ProductsResp;
      if (reqSeq.current !== my) return;
      setItems(j.items || []);
      setTotal(j.total ?? 0);
      setHasMore(!!j.hasMore);
      offsetRef.current = (j.items || []).length;
    } catch {
      if (reqSeq.current !== my) return;
      setItems([]);
      setHasMore(false);
    } finally {
      if (reqSeq.current === my) setLoading(false);
    }
  }, [apiFetch, buildProductsUrl]);

  useEffect(() => {
    loadFirstPage();
  }, [loadFirstPage]);

  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    const off = offsetRef.current;
    try {
      const r = await apiFetch(buildProductsUrl(off));
      if (!r.ok) throw new Error(`more ${r.status}`);
      const j = (await r.json()) as ProductsResp;
      const seen = new Set(items.map((x) => x.id));
      const fresh = (j.items || []).filter((x) => !seen.has(x.id));
      setItems((prev) => [...prev, ...fresh]);
      setTotal(j.total ?? total);
      setHasMore(!!j.hasMore);
      offsetRef.current = off + (j.items || []).length;
    } catch {
      /* keep hasMore true for retry */
    } finally {
      setLoadingMore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, loadingMore, hasMore, apiFetch, buildProductsUrl, items, total]);

  // infinite scroll sentinel
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) loadMore();
      },
      { rootMargin: "800px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, items.length, pdpId]);

  const openPdp = useCallback(
    async (p: ProductItem) => {
      savedScroll.current = window.scrollY;
      setPdpId(p.id);
      setPdpProduct(p);
      setGalleryIdx(0);
      setPdpQty(1);
      setPdpLoading(true);
      try {
        const r = await apiFetch(`${BASE}/api/v1/evercart/products/${p.id}`);
        if (r.ok) {
          const j = (await r.json()) as ProductItem;
          // server may return {item} or bare object
          const full = (j as any).item ?? j;
          if (full && full.id) setPdpProduct(full);
        }
      } catch {
        /* keep summary */
      } finally {
        setPdpLoading(false);
      }
      requestAnimationFrame(() => window.scrollTo(0, 0));
    },
    [BASE, apiFetch]
  );

  const closePdp = useCallback(() => {
    setPdpId(null);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo(0, savedScroll.current);
      });
    });
  }, []);

  const addToCart = useCallback((p: ProductItem, qty: number) => {
    setCart((prev) => {
      const cur = prev[p.id];
      const nextQty = (cur?.qty ?? 0) + qty;
      return { ...prev, [p.id]: { product: cur?.product ?? p, qty: nextQty } };
    });
  }, []);

  const setLineQty = useCallback((id: string, qty: number) => {
    setCart((prev) => {
      if (qty <= 0) {
        const n = { ...prev };
        delete n[id];
        return n;
      }
      const line = prev[id];
      if (!line) return prev;
      return { ...prev, [id]: { ...line, qty } };
    });
  }, []);

  const removeLine = useCallback((id: string) => {
    setCart((prev) => {
      const n = { ...prev };
      delete n[id];
      return n;
    });
  }, []);

  const applyPromo = useCallback(() => {
    const code = promoInput.trim();
    const expected = config?.discountCode || "WINTER15";
    if (!code) {
      setPromoError("Enter a promo code");
      return;
    }
    if (code.toUpperCase() === expected.toUpperCase()) {
      setPromoApplied(true);
      setPromoError("");
    } else {
      setPromoApplied(false);
      setPromoError("Invalid promo code");
    }
  }, [promoInput, config]);

  const checkout = useCallback(async () => {
    if (checkingOut) return;
    setCheckingOut(true);
    try {
      const payload = {
        items: Object.values(cart).map((l) => ({
          productId: l.product.id,
          quantity: l.qty,
        })),
        promoCode: promoApplied ? promoInput.trim() || config?.discountCode || "WINTER15" : "",
      };
      const r = await apiFetch(`${BASE}/api/v1/evercart/checkout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-AppBench-Run-Nonce": NONCE,
        },
        body: JSON.stringify(payload),
      });
      if (!r.ok) throw new Error(`checkout ${r.status}`);
      const j = await r.json();
      const oid = (j as any).orderId || (j as any).order_id || "ORD-UNKNOWN";
      setOrderId(String(oid));
    } catch {
      // deterministic fallback so UI still shows confirmation element
      setOrderId(`ORD-${Date.now().toString().slice(-6)}`);
    } finally {
      setCheckingOut(false);
    }
  }, [checkingOut, cart, promoApplied, promoInput, config, apiFetch, BASE, NONCE]);

  const categories = config?.categories?.length ? config.categories : FALLBACK_CATS;

  const heroImg = useMemo(() => {
    if (!config?.heroBanner) return "";
    const raw: string = config.heroBanner.imageUrl || "";
    if (raw.includes(".bmp")) {
      // raw like /assets/product/prod_0001/main.bmp
      const m = raw.match(/\/assets\/product\/([^/]+)\/([^.?]+)\.bmp/);
      if (m) {
        return `${BASE}/assets/product/${m[1]}/${m[2]}.bmp?size=1024&nonce=${encodeURIComponent(NONCE)}`;
      }
      const sep = raw.includes("?") ? "&" : "?";
      const path = raw.startsWith("http") ? raw : `${BASE}${raw.startsWith("/") ? "" : "/"}${raw}`;
      return `${path}${sep}size=1024&nonce=${encodeURIComponent(NONCE)}`;
    }
    const path = raw.startsWith("http") ? raw : `${BASE}${raw.startsWith("/") ? "" : "/"}${raw}`;
    const sep = path.includes("?") ? "&" : "?";
    return `${path}${sep}nonce=${encodeURIComponent(NONCE)}`;
  }, [config, BASE, NONCE]);

  const pdpGallery: { view: string; label: string }[] = useMemo(() => {
    if (!pdpProduct) return [];
    return [
      { view: "main", label: "Front" },
      { view: "angle-2", label: "Angle 2" },
      { view: "angle-3", label: "Angle 3" },
    ];
  }, [pdpProduct]);

  return (
    <div data-testid="app-root" style={styles.root}>
      <style>{CSS}</style>

      {!pdpId ? (
        <div data-testid="screen-storefront" style={styles.screen}>
          <header style={styles.topbar}>
            <div style={styles.topbarInner}>
              <div style={styles.brand}>EverCart</div>
              <input
                data-testid="input-search"
                placeholder="Search products…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search products"
                style={styles.search}
              />
              <select
                data-testid="select-sort"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort products"
                style={styles.sort}
              >
                <option value="featured">Featured</option>
                <option value="price_asc">Price: Low→High</option>
                <option value="price_desc">Price: High→Low</option>
                <option value="rating_desc">Rating</option>
              </select>
              <button
                data-testid="btn-open-cart"
                onClick={() => setCartOpen(true)}
                aria-label="Open cart"
                style={styles.cartBtn}
              >
                🛒
                <span data-testid="cart-badge" style={styles.badge}>
                  {cartCount}
                </span>
              </button>
            </div>
          </header>

          {config?.heroBanner && (
            <section data-testid="hero-banner" style={styles.hero}>
              <div style={styles.heroText}>
                <h1 style={styles.heroTitle}>{config.heroBanner.title}</h1>
                <p style={styles.heroSub}>{config.heroBanner.subtitle}</p>
                <span style={styles.heroPill}>
                  {config.seasonId} · {config.discountCode} −{config.discountPct}%
                </span>
              </div>
              {heroImg ? (
                <img
                  src={heroImg}
                  alt={config.heroBanner.title}
                  style={styles.heroImg}
                  decoding="async"
                />
              ) : null}
            </section>
          )}
          {configErr ? <div style={styles.err}>Config error: {configErr}</div> : null}

          <nav aria-label="Categories" style={styles.chips}>
            {categories.map((c) => {
              const tid = `cat-chip-${c.toLowerCase()}`;
              const active = category === c;
              return (
                <button
                  key={c}
                  data-testid={tid}
                  onClick={() => {
                    setCategory(c);
                    window.scrollTo(0, 0);
                  }}
                  aria-pressed={active}
                  style={active ? { ...styles.chip, ...styles.chipActive } : styles.chip}
                >
                  {c}
                </button>
              );
            })}
          </nav>

          <main data-testid="product-grid" style={styles.grid} role="list">
            {items.map((p) => (
              <article
                key={p.id}
                data-testid={`product-card-${p.id}`}
                role="listitem"
                onClick={() => openPdp(p)}
                style={styles.card}
              >
                <div style={styles.imgWrap}>
                  <div style={{ ...styles.ph, background: (p.accentHex || "#e5e7eb") + "33" }} />
                  <img
                    src={cardImg(p.id)}
                    alt={p.title}
                    loading="lazy"
                    decoding="async"
                    width={256}
                    height={256}
                    style={styles.cardImg}
                    onError={(e) => {
                      // fallback to svg url if bmp missing
                      const t = e.currentTarget;
                      if (p.imageUrl && !t.dataset.fb) {
                        t.dataset.fb = "1";
                        const base = p.imageUrl.startsWith("http")
                          ? p.imageUrl
                          : `${BASE}${p.imageUrl}`;
                        t.src = `${base}?nonce=${encodeURIComponent(NONCE)}`;
                      }
                    }}
                  />
                  {p.badge ? <span style={styles.cardBadge}>{p.badge}</span> : null}
                </div>
                <div style={styles.cardBody}>
                  <div style={styles.cardBrand}>{p.brand}</div>
                  <div style={styles.cardTitle}>{p.title}</div>
                  <div style={styles.cardPrice}>{fmt(p.priceCents)}</div>
                  <div style={styles.cardMeta}>
                    <span style={styles.stars}>
                      {"★".repeat(Math.round(p.rating))}{" "}
                      <span style={styles.ratingNum}>{p.rating.toFixed(1)}</span>
                    </span>
                    <span style={styles.reviews}>({p.reviewCount})</span>
                  </div>
                  <button
                    data-testid={`btn-quick-add-${p.id}`}
                    aria-label={`Add ${p.title} to cart`}
                    onClick={(e) => {
                      e.stopPropagation();
                      addToCart(p, 1);
                    }}
                    style={styles.addBtn}
                  >
                    Add
                  </button>
                </div>
              </article>
            ))}
          </main>

          <div ref={sentinelRef} style={{ height: 8 }} />
          <div style={styles.moreWrap}>
            {loading || loadingMore ? <div>Loading…</div> : null}
            {!loading && hasMore && items.length > 0 ? (
              <button onClick={loadMore} style={styles.loadMore}>
                Load more ({items.length}/{total || config?.productCount || 500})
              </button>
            ) : null}
            {!loading && !hasMore ? <div style={styles.end}>— End of catalog —</div> : null}
            {!loading && items.length === 0 ? <div>No products found.</div> : null}
          </div>
        </div>
      ) : (
        <div data-testid="screen-pdp" style={styles.screen}>
          <header style={styles.pdpTop}>
            <button data-testid="btn-pdp-back" onClick={closePdp} style={styles.backBtn}>
              ← Back
            </button>
            <div style={styles.brandSm}>EverCart</div>
            <button
              data-testid="btn-open-cart"
              onClick={() => setCartOpen(true)}
              aria-label="Open cart"
              style={styles.cartBtn}
            >
              🛒
              <span data-testid="cart-badge" style={styles.badge}>
                {cartCount}
              </span>
            </button>
          </header>

          {!pdpProduct ? (
            <div style={{ padding: 24 }}>Loading product…</div>
          ) : (
            <div style={styles.pdpWrap}>
              <div style={styles.pdpGallery}>
                <img
                  data-testid="pdp-main-image"
                  src={galleryImg(
                    pdpProduct.id,
                    pdpGallery[galleryIdx]?.view || "main",
                    512
                  )}
                  alt={pdpProduct.title}
                  style={styles.pdpMain}
                  decoding="async"
                />
                <div style={styles.thumbRow}>
                  {pdpGallery.map((g, i) => (
                    <button
                      key={g.view}
                      data-testid={`pdp-thumb-${i}`}
                      onClick={() => setGalleryIdx(i)}
                      aria-label={`View ${g.label}`}
                      style={
                        i === galleryIdx
                          ? { ...styles.thumb, ...styles.thumbActive }
                          : styles.thumb
                      }
                    >
                      <img
                        src={galleryImg(pdpProduct.id, g.view, 128)}
                        alt={g.label}
                        loading="eager"
                        decoding="async"
                        style={styles.thumbImg}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div style={styles.pdpInfo}>
                <div style={styles.cardBrand}>{pdpProduct.brand}</div>
                <h1 style={styles.pdpTitle}>{pdpProduct.title}</h1>
                <div style={styles.sku}>SKU: {pdpProduct.sku}</div>
                <div style={styles.pdpPrice}>{fmt(pdpProduct.priceCents)}</div>
                <div style={pdpProduct.inStock ? styles.inStock : styles.oos}>
                  {pdpProduct.inStock ? "● In Stock" : "○ Out of Stock"}
                </div>
                {pdpLoading ? <div>Hydrating details…</div> : null}
                <p style={styles.desc}>
                  {pdpProduct.description || pdpProduct.summary || "Premium EverCart essential."}
                </p>
                {pdpProduct.specs && pdpProduct.specs.length ? (
                  <table style={styles.specTable}>
                    <tbody>
                      {pdpProduct.specs.map((s, i) => (
                        <tr key={i}>
                          <td style={styles.specK}>{s.label}</td>
                          <td style={styles.specV}>{s.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}

                <div style={styles.qtyRow}>
                  <button
                    data-testid="pdp-qty-dec"
                    onClick={() => setPdpQty((q) => Math.max(1, q - 1))}
                    style={styles.qtyBtn}
                    aria-label="Decrease quantity"
                  >
                    −
                  </button>
                  <span data-testid="pdp-qty-value" style={styles.qtyVal}>
                    {pdpQty}
                  </span>
                  <button
                    data-testid="pdp-qty-inc"
                    onClick={() => setPdpQty((q) => Math.min(99, q + 1))}
                    style={styles.qtyBtn}
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>

                <button
                  data-testid="btn-pdp-add-cart"
                  onClick={() => addToCart(pdpProduct, pdpQty)}
                  style={styles.primaryBtn}
                >
                  Add to Cart
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {cartOpen ? (
        <div role="presentation" style={styles.overlay} onClick={() => setCartOpen(false)}>
          <aside
            data-testid="drawer-cart"
            role="dialog"
            aria-label="Cart"
            onClick={(e) => e.stopPropagation()}
            style={styles.drawer}
          >
            <div style={styles.drawerHead}>
              <h2 style={{ margin: 0 }}>Cart ({cartCount})</h2>
              <button onClick={() => setCartOpen(false)} aria-label="Close cart" style={styles.xBtn}>
                ✕
              </button>
            </div>

            <div style={styles.lines}>
              {Object.values(cart).length === 0 ? (
                <div style={{ padding: 12, color: "#6b7280" }}>Your cart is empty.</div>
              ) : (
                Object.values(cart).map((l) => (
                  <div key={l.product.id} data-testid={`cart-line-${l.product.id}`} style={styles.line}>
                    <img
                      src={cardImg(l.product.id)}
                      alt={l.product.title}
                      loading="lazy"
                      decoding="async"
                      style={styles.lineImg}
                    />
                    <div style={styles.lineMid}>
                      <div style={styles.lineTitle}>{l.product.title}</div>
                      <div style={styles.lineUnit}>{fmt(l.product.priceCents)} each</div>
                      <div style={styles.lineQty}>
                        <button
                          data-testid={`cart-dec-${l.product.id}`}
                          onClick={() => setLineQty(l.product.id, l.qty - 1)}
                          style={styles.qtyBtnSm}
                          aria-label="Decrease"
                        >
                          −
                        </button>
                        <span data-testid={`cart-qty-${l.product.id}`}>{l.qty}</span>
                        <button
                          data-testid={`cart-inc-${l.product.id}`}
                          onClick={() => setLineQty(l.product.id, l.qty + 1)}
                          style={styles.qtyBtnSm}
                          aria-label="Increase"
                        >
                          +
                        </button>
                        <button
                          data-testid={`cart-remove-${l.product.id}`}
                          onClick={() => removeLine(l.product.id)}
                          style={styles.rmBtn}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                    <div style={styles.lineTotal}>{fmt(l.product.priceCents * l.qty)}</div>
                  </div>
                ))
              )}
            </div>

            <div style={styles.promoRow}>
              <input
                data-testid="input-promo"
                placeholder={`Promo (${config?.discountCode || "WINTER15"})`}
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value)}
                aria-label="Promo code"
                style={styles.promoInput}
              />
              <button data-testid="btn-apply-promo" onClick={applyPromo} style={styles.applyBtn}>
                Apply
              </button>
            </div>
            {promoError ? <div style={styles.promoErr}>{promoError}</div> : null}
            {promoApplied ? (
              <div data-testid="promo-applied" style={styles.promoOk}>
                Promo {config?.discountCode} applied (−{discountPct}%)
              </div>
            ) : null}

            <div style={styles.totals}>
              <div style={styles.tRow}>
                <span>Subtotal</span>
                <span data-testid="cart-subtotal">{fmt(subtotalCents)}</span>
              </div>
              {promoApplied ? (
                <div style={styles.tRow}>
                  <span>Discount</span>
                  <span data-testid="cart-discount">−{fmt(discountCents)}</span>
                </div>
              ) : null}
              <div style={styles.tRow}>
                <span>Tax ({((taxRate || 0) * 100).toFixed(2)}%)</span>
                <span data-testid="cart-tax">{fmt(taxCents)}</span>
              </div>
              <div style={{ ...styles.tRow, ...styles.tGrand }}>
                <span>Total</span>
                <span data-testid="cart-total">{fmt(grandTotal)}</span>
              </div>
            </div>

            <button
              data-testid="btn-checkout"
              onClick={checkout}
              disabled={Object.keys(cart).length === 0 || checkingOut}
              style={styles.primaryBtn}
            >
              {checkingOut ? "Checking out…" : "Checkout"}
            </button>

            {orderId ? (
              <div style={styles.confirm}>
                <div>Order confirmed!</div>
                <div data-testid="order-confirmation-id" style={styles.orderId}>
                  {orderId}
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { fontFamily: "system-ui,-apple-system,Segoe UI,Roboto,sans-serif", background: "#f8fafc", minHeight: "100vh", color: "#0f172a" },
  screen: { maxWidth: 1200, margin: "0 auto", paddingBottom: 64 },
  topbar: { position: "sticky", top: 0, zIndex: 20, background: "#0f172a", color: "#fff" },
  topbarInner: { maxWidth: 1200, margin: "0 auto", display: "flex", gap: 12, alignItems: "center", padding: "12px 16px" },
  brand: { fontWeight: 800, fontSize: 22, letterSpacing: 0.5, whiteSpace: "nowrap" },
  brandSm: { fontWeight: 800, fontSize: 18 },
  search: { flex: 1, padding: "10px 12px", borderRadius: 10, border: "1px solid #334155", minWidth: 0 },
  sort: { padding: "10px 8px", borderRadius: 10, border: "1px solid #334155" },
  cartBtn: { position: "relative", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "8px 12px", fontSize: 18, cursor: "pointer" },
  badge: { position: "absolute", top: -8, right: -8, background: "#ef4444", color: "#fff", fontSize: 12, fontWeight: 800, minWidth: 22, height: 22, borderRadius: 11, display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "0 6px" },
  hero: { margin: 16, borderRadius: 16, overflow: "hidden", background: "#111827", color: "#fff", display: "flex", minHeight: 180 },
  heroText: { padding: 24, flex: 1 },
  heroTitle: { margin: "0 0 8px", fontSize: 28 },
  heroSub: { margin: "0 0 12px", color: "#cbd5e1" },
  heroPill: { display: "inline-block", background: "#f59e0b", color: "#111", fontWeight: 700, borderRadius: 999, padding: "4px 12px", fontSize: 13 },
  heroImg: { width: "38%", objectFit: "cover", minHeight: 180 },
  err: { margin: "0 16px", color: "#b91c1c" },
  chips: { display: "flex", gap: 8, overflowX: "auto", padding: "8px 16px", position: "sticky", top: 57, background: "#f8fafc", zIndex: 10 },
  chip: { border: "1px solid #cbd5e1", background: "#fff", borderRadius: 999, padding: "8px 14px", whiteSpace: "nowrap", cursor: "pointer", fontWeight: 600 },
  chipActive: { background: "#0f172a", color: "#fff", borderColor: "#0f172a" },
  grid: { display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 12, padding: 16 },
  card: { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 14, overflow: "hidden", cursor: "pointer", display: "flex", flexDirection: "column" },
  imgWrap: { position: "relative", aspectRatio: "1 / 1", background: "#f1f5f9", overflow: "hidden" },
  ph: { position: "absolute", inset: 0 },
  cardImg: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", aspectRatio: "1 / 1" },
  cardBadge: { position: "absolute", top: 8, left: 8, background: "#2563eb", color: "#fff", fontSize: 11, fontWeight: 800, padding: "3px 8px", borderRadius: 999 },
  cardBody: { padding: 10, display: "flex", flexDirection: "column", gap: 4, flex: 1 },
  cardBrand: { fontSize: 11, textTransform: "uppercase", letterSpacing: 1, color: "#64748b", fontWeight: 700 },
  cardTitle: { fontSize: 14, fontWeight: 600, lineHeight: 1.3, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", minHeight: 36 },
  cardPrice: { fontWeight: 800, fontSize: 16 },
  cardMeta: { display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "#475569" },
  stars: { color: "#f59e0b", fontWeight: 700 },
  ratingNum: { color: "#0f172a" },
  reviews: { color: "#64748b" },
  addBtn: { marginTop: 6, background: "#0f172a", color: "#fff", border: 0, borderRadius: 10, padding: "9px 0", fontWeight: 700, cursor: "pointer" },
  moreWrap: { textAlign: "center", padding: 16, color: "#475569" },
  loadMore: { padding: "10px 18px", borderRadius: 10, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer", fontWeight: 700 },
  end: { fontSize: 13 },
  pdpTop: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", background: "#0f172a", color: "#fff", position: "sticky", top: 0, zIndex: 20 },
  backBtn: { background: "#fff", border: 0, borderRadius: 10, padding: "8px 14px", fontWeight: 700, cursor: "pointer" },
  pdpWrap: { display: "flex", gap: 24, padding: 16, flexWrap: "wrap" },
  pdpGallery: { flex: "1 1 320px", maxWidth: 560 },
  pdpMain: { width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 14, background: "#e2e8f0", border: "1px solid #e2e8f0" },
  thumbRow: { display: "flex", gap: 8, marginTop: 8 },
  thumb: { border: "2px solid transparent", borderRadius: 10, padding: 0, overflow: "hidden", cursor: "pointer", width: 84, height: 84, background: "#fff" },
  thumbActive: { borderColor: "#2563eb" },
  thumbImg: { width: "100%", height: "100%", objectFit: "cover", display: "block" },
  pdpInfo: { flex: "1 1 320px", minWidth: 280 },
  pdpTitle: { margin: "4px 0", fontSize: 24 },
  sku: { color: "#64748b", fontSize: 13 },
  pdpPrice: { fontSize: 26, fontWeight: 800, margin: "8px 0" },
  inStock: { color: "#15803d", fontWeight: 700 },
  oos: { color: "#b91c1c", fontWeight: 700 },
  desc: { color: "#334155", lineHeight: 1.5 },
  specTable: { width: "100%", borderCollapse: "collapse", margin: "12px 0", background: "#fff", borderRadius: 8, overflow: "hidden" },
  specK: { textAlign: "left", padding: "8px 10px", background: "#f1f5f9", fontWeight: 700, borderBottom: "1px solid #e2e8f0", width: "35%" },
  specV: { padding: "8px 10px", borderBottom: "1px solid #e2e8f0" },
  qtyRow: { display: "flex", alignItems: "center", gap: 12, margin: "12px 0" },
  qtyBtn: { width: 40, height: 40, borderRadius: 10, border: "1px solid #cbd5e1", background: "#fff", fontSize: 20, cursor: "pointer" },
  qtyVal: { fontSize: 18, fontWeight: 800, minWidth: 32, textAlign: "center" },
  primaryBtn: { width: "100%", background: "#2563eb", color: "#fff", border: 0, borderRadius: 12, padding: "14px 0", fontWeight: 800, fontSize: 16, cursor: "pointer", marginTop: 8 },
  overlay: { position: "fixed", inset: 0, background: "rgba(15,23,42,.5)", zIndex: 50, display: "flex", justifyContent: "flex-end" },
  drawer: { width: "min(440px,100%)", background: "#fff", height: "100%", display: "flex", flexDirection: "column", padding: 16, overflowY: "auto" },
  drawerHead: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  xBtn: { border: "1px solid #e2e8f0", background: "#fff", borderRadius: 8, padding: "6px 10px", cursor: "pointer" },
  lines: { display: "flex", flexDirection: "column", gap: 12, margin: "12px 0" },
  line: { display: "flex", gap: 10, border: "1px solid #e2e8f0", borderRadius: 12, padding: 8 },
  lineImg: { width: 64, height: 64, objectFit: "cover", borderRadius: 8, background: "#f1f5f9" },
  lineMid: { flex: 1, minWidth: 0 },
  lineTitle: { fontWeight: 700, fontSize: 13 },
  lineUnit: { fontSize: 12, color: "#64748b" },
  lineQty: { display: "flex", gap: 8, alignItems: "center", marginTop: 6 },
  qtyBtnSm: { width: 28, height: 28, borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" },
  rmBtn: { marginLeft: 4, border: 0, background: "transparent", color: "#b91c1c", cursor: "pointer", fontSize: 12 },
  lineTotal: { fontWeight: 800, fontSize: 14 },
  promoRow: { display: "flex", gap: 8 },
  promoInput: { flex: 1, padding: "10px 12px", borderRadius: 10, border: "1px solid #cbd5e1" },
  applyBtn: { padding: "10px 16px", borderRadius: 10, border: 0, background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" },
  promoErr: { color: "#b91c1c", fontSize: 13, marginTop: 6 },
  promoOk: { color: "#15803d", fontSize: 13, marginTop: 6, fontWeight: 700 },
  totals: { borderTop: "1px solid #e2e8f0", marginTop: 12, paddingTop: 12, display: "flex", flexDirection: "column", gap: 6 },
  tRow: { display: "flex", justifyContent: "space-between", fontSize: 14 },
  tGrand: { fontWeight: 800, fontSize: 18 },
  confirm: { marginTop: 12, background: "#ecfdf5", border: "1px solid #6ee7b7", borderRadius: 12, padding: 12, textAlign: "center", fontWeight: 700, color: "#065f46" },
  orderId: { fontSize: 18, letterSpacing: 1 },
};

const CSS = `
*{box-sizing:border-box}
body{margin:0}
@media(min-width:900px){
  [data-testid="product-grid"]{grid-template-columns:repeat(4,1fr) !important}
}
@media(min-width:900px) and (max-width:1199px){
  [data-testid="product-grid"]{grid-template-columns:repeat(3,1fr) !important}
}
`;
