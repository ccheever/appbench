import { root, useState, useEffect, useRef } from "@lynx-js/react";

const gp = (globalThis as any).lynx?.__globalProps ?? {};
const fixtureBaseUrl: string = gp.fixtureBaseUrl || "http://127.0.0.1:4747";
const runNonce: string = gp.runNonce || "dev-local";

type Product = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge?: string; summary?: string; description?: string;
  specs?: { label: string; value: string }[];
  imageUrl: string; galleryUrls?: string[]; accentHex?: string;
};
type Config = {
  seasonId: string; productCount: number; currency: string; taxRate: number;
  featuredCategory: string; discountCode: string; discountPct: number;
  categories: string[];
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};

const SORTS = [
  { label: "Featured", api: "featured" },
  { label: "Price: Low→High", api: "price_asc" },
  { label: "Price: High→Low", api: "price_desc" },
  { label: "Rating", api: "rating" },
];
const FALLBACK_CATS = ["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"];

function fmt(c: number) {
  return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function imgMain(id: string, size: number) {
  return `${fixtureBaseUrl}/assets/product/${id}/main.bmp?size=${size}&nonce=${encodeURIComponent(runNonce)}`;
}
function imgAngle(id: string, name: string, size: number) {
  return `${fixtureBaseUrl}/assets/product/${id}/${name}.bmp?size=${size}&nonce=${encodeURIComponent(runNonce)}`;
}
function api(path: string) {
  const sep = path.includes("?") ? "&" : "?";
  return fixtureBaseUrl + path + `${sep}nonce=${encodeURIComponent(runNonce)}`;
}

function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debQ, setDebQ] = useState("");
  const [sortIdx, setSortIdx] = useState(0);
  const [cart, setCart] = useState<Record<string, { p: Product; qty: number }>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState("");
  const [promoApplied, setPromoApplied] = useState(false);
  const [screen, setScreen] = useState<"store" | "pdp">("store");
  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdp, setPdp] = useState<Product | null>(null);
  const [pdpQty, setPdpQty] = useState(1);
  const [galIdx, setGalIdx] = useState(0);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const loadingRef = useRef(false);
  const hasMoreRef = useRef(true);
  const itemsRef = useRef<Product[]>([]);
  const savedTop = useRef(0);
  const [restoreTop, setRestoreTop] = useState(0);

  itemsRef.current = items;
  hasMoreRef.current = hasMore;

  useEffect(() => {
    const t = setTimeout(() => setDebQ(query), 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    fetch(api("/api/v1/evercart/config"), { headers: { "X-AppBench-Run-Nonce": runNonce } })
      .then((r) => r.json()).then((c) => setConfig(c)).catch(() => {});
  }, []);

  async function loadPage(off: number, append: boolean) {
    if (loadingRef.current) return;
    loadingRef.current = true; setLoading(true);
    try {
      const sort = SORTS[sortIdx].api;
      let u = `/api/v1/evercart/products?offset=${off}&limit=40`;
      if (category && category !== "All") u += `&category=${encodeURIComponent(category)}`;
      if (debQ) u += `&q=${encodeURIComponent(debQ)}`;
      if (sort) u += `&sort=${encodeURIComponent(sort)}`;
      const r = await fetch(api(u), { headers: { "X-AppBench-Run-Nonce": runNonce } });
      const j = await r.json();
      const list: Product[] = j.items || [];
      setTotal(j.total ?? list.length);
      setHasMore(!!j.hasMore && list.length > 0);
      if (append) setItems((p) => [...p, ...list.filter((x) => !p.some((y) => y.id === x.id))]);
      else setItems(list);
    } catch {}
    loadingRef.current = false; setLoading(false);
  }

  useEffect(() => { loadPage(0, false); }, [category, debQ, sortIdx]);

  useEffect(() => {
    if (screen === "pdp" && pdpId) {
      const cached = itemsRef.current.find((x) => x.id === pdpId);
      if (cached) setPdp(cached);
      setPdpQty(1); setGalIdx(0);
      fetch(api(`/api/v1/evercart/products/${pdpId}`), { headers: { "X-AppBench-Run-Nonce": runNonce } })
        .then((r) => r.json()).then((j) => { const p = (j as any).item || j; if (p && p.id) setPdp(p); }).catch(() => {});
    }
  }, [screen, pdpId]);

  const cartCount = Object.values(cart).reduce((a, c) => a + c.qty, 0);
  const subtotal = Object.values(cart).reduce((a, c) => a + c.p.priceCents * c.qty, 0);
  const taxRate = config?.taxRate ?? 0.0825;
  const discPct = config?.discountPct ?? 15;
  const discount = promoApplied ? Math.round(subtotal * discPct / 100) : 0;
  const tax = Math.round((subtotal - discount) * taxRate);
  const grand = serverTotal ?? (subtotal - discount + tax);

  function addToCart(p: Product, qty: number) {
    setCart((c) => ({ ...c, [p.id]: { p, qty: (c[p.id]?.qty || 0) + qty } }));
    setServerTotal(null);
  }

  function onGridScroll(e: any) {
    const d = e?.detail ?? e ?? {};
    const st = d.scrollTop ?? d.scrollY ?? 0;
    savedTop.current = st;
    const sh = d.scrollHeight ?? 2000, ch = d.clientHeight ?? d.viewportHeight ?? 600;
    const nearBottom = sh - (st + ch) < 900;
    const len = itemsRef.current.length;
    if (nearBottom && hasMoreRef.current && !loadingRef.current) loadPage(len, true);
  }

  function openPdp(id: string) { setPdpId(id); setScreen("pdp"); }
  function backStore() { setRestoreTop(savedTop.current); setScreen("store"); }

  async function checkout() {
    try {
      const payload = {
        items: Object.values(cart).map((c) => ({ productId: c.p.id, quantity: c.qty })),
        promoCode: promoApplied ? promo : "",
      };
      const r = await fetch(api("/api/v1/evercart/checkout"), {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-AppBench-Run-Nonce": runNonce },
        body: JSON.stringify(payload),
      });
      const j = await r.json();
      if (j.orderId) {
        setOrderId(j.orderId);
        if (typeof j.totalCents === "number") setServerTotal(j.totalCents);
      }
    } catch {}
  }

  const cats = config?.categories?.length ? config.categories : FALLBACK_CATS;
  const heroImg = config?.heroBanner?.imageUrl
    ? `${fixtureBaseUrl}${config.heroBanner.imageUrl}?size=512&nonce=${encodeURIComponent(runNonce)}`
    : imgMain("prod_0001", 512);
  const gal = pdp ? [imgAngle(pdp.id, "main", 512), imgAngle(pdp.id, "angle-2", 512), imgAngle(pdp.id, "angle-3", 512)] : [];

  return (
    <view style={{ display: "flex", flexDirection: "column", width: "100%", minHeight: "100vh", backgroundColor: "#f6f7f9" }}>
      {screen === "store" ? (
        <view data-testid="screen-storefront" style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          <view style={{ display: "flex", flexDirection: "row", alignItems: "center", padding: "12px 16px", gap: "10px", backgroundColor: "#111827", flexWrap: "wrap" }}>
            <text style={{ fontSize: "22px", fontWeight: "700", color: "#ffffff" }}>EverCart</text>
            <view style={{ display: "flex", flexDirection: "row", flex: 1, gap: "8px", alignItems: "center" }}>
              <input data-testid="input-search" value={query} placeholder="Search products..."
                bindinput={(e: any) => setQuery(e?.detail?.value ?? e?.target?.value ?? "")}
                style={{ flex: 1, backgroundColor: "#ffffff", borderRadius: "8px", padding: "8px 12px", fontSize: "14px" }} />
              <view data-testid="btn-open-cart" bindtap={() => { setOrderId(null); setCartOpen(true); }}
                style={{ display: "flex", flexDirection: "row", alignItems: "center", backgroundColor: "#2563eb", borderRadius: "8px", padding: "8px 12px", gap: "6px" }}>
                <text style={{ color: "#fff", fontSize: "14px", fontWeight: "700" }}>Cart</text>
                <text data-testid="cart-badge" style={{ color: "#fff", fontSize: "14px", fontWeight: "700", backgroundColor: "#ef4444", borderRadius: "10px", padding: "0px 8px" }}>{`${cartCount}`}</text>
              </view>
            </view>
          </view>
          <view data-testid="select-sort" style={{ display: "flex", flexDirection: "row", gap: "8px", padding: "8px 16px", flexWrap: "wrap", backgroundColor: "#ffffff" }}>
            {SORTS.map((s, i) => (
              <view key={s.api} bindtap={() => setSortIdx(i)}
                style={{ padding: "6px 10px", borderRadius: "16px", backgroundColor: i === sortIdx ? "#111827" : "#e5e7eb" }}>
                <text style={{ fontSize: "12px", color: i === sortIdx ? "#ffffff" : "#111827" }}>{s.label}</text>
              </view>
            ))}
          </view>
          <view data-testid="hero-banner" style={{ display: "flex", flexDirection: "row", margin: "12px 16px", borderRadius: "12px", backgroundColor: "#1e3a8a", padding: "16px", gap: "12px", alignItems: "center" }}>
            <view style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <text style={{ fontSize: "20px", fontWeight: "800", color: "#ffffff" }}>{config?.heroBanner?.title || "Winter Collection"}</text>
              <text style={{ fontSize: "13px", color: "#dbeafe", marginTop: "4px" }}>{config?.heroBanner?.subtitle || "Up to 15% off top gear"}</text>
            </view>
            <image src={heroImg} mode="aspectFill" style={{ width: "120px", height: "120px", borderRadius: "8px", backgroundColor: "#334155" }} />
          </view>
          <scroll-view scroll-x style={{ display: "flex", flexDirection: "row", padding: "4px 16px", gap: "8px" }}>
            <view style={{ display: "flex", flexDirection: "row", gap: "8px" }}>
              {cats.map((c) => (
                <view key={c} data-testid={`cat-chip-${c.toLowerCase()}`} bindtap={() => setCategory(c)}
                  style={{ padding: "6px 14px", borderRadius: "16px", backgroundColor: category === c ? "#2563eb" : "#ffffff", borderWidth: "1px", borderColor: "#d1d5db" }}>
                  <text style={{ fontSize: "13px", color: category === c ? "#ffffff" : "#111827" }}>{c}</text>
                </view>
              ))}
            </view>
          </scroll-view>
          <scroll-view scroll-y bindscroll={onGridScroll} scroll-top={restoreTop}
            data-testid="product-grid" style={{ height: "62vh", padding: "12px 16px" }}>
            <view style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "12px" }}>
              {items.map((p) => (
                <view key={p.id} data-testid={`product-card-${p.id}`} bindtap={() => openPdp(p.id)}
                  style={{ display: "flex", flexDirection: "column", width: "46%", maxWidth: "260px", backgroundColor: "#ffffff", borderRadius: "10px", padding: "8px", flexGrow: 1 }}>
                  <view style={{ position: "relative", width: "100%", height: "150px", backgroundColor: "#e5e7eb", borderRadius: "8px", overflow: "hidden" }}>
                    <image src={imgMain(p.id, 256)} mode="aspectFill" style={{ width: "100%", height: "150px", borderRadius: "8px" }} />
                    {p.badge ? (
                      <view style={{ position: "absolute", top: "6px", left: "6px", backgroundColor: "#f59e0b", borderRadius: "6px", padding: "2px 6px" }}>
                        <text style={{ fontSize: "10px", color: "#fff", fontWeight: "700" }}>{p.badge}</text>
                      </view>
                    ) : null}
                  </view>
                  <text style={{ fontSize: "11px", color: "#6b7280", marginTop: "6px" }}>{p.brand}</text>
                  <text style={{ fontSize: "13px", fontWeight: "600", color: "#111827", height: "36px", overflow: "hidden" }}>{p.title}</text>
                  <view style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: "4px" }}>
                    <text style={{ fontSize: "15px", fontWeight: "800", color: "#111827" }}>{fmt(p.priceCents)}</text>
                    <view data-testid={`btn-quick-add-${p.id}`} bindtap={() => addToCart(p, 1)}
                      style={{ backgroundColor: "#2563eb", borderRadius: "8px", padding: "6px 12px" }}>
                      <text style={{ color: "#fff", fontSize: "13px", fontWeight: "700" }}>Add</text>
                    </view>
                  </view>
                  <text style={{ fontSize: "12px", color: "#4b5563", marginTop: "2px" }}>{`★ ${p.rating} (${p.reviewCount})`}</text>
                </view>
              ))}
            </view>
            {hasMore ? (
              <view bindtap={() => loadPage(items.length, true)} style={{ padding: "16px", alignItems: "center", display: "flex", flexDirection: "row", justifyContent: "center" }}>
                <text style={{ fontSize: "14px", color: "#2563eb" }}>{loading ? "Loading…" : `Load more (${items.length}/${total || 500})`}</text>
              </view>
            ) : null}
          </scroll-view>
        </view>
      ) : (
        <view data-testid="screen-pdp" style={{ display: "flex", flexDirection: "column", width: "100%", backgroundColor: "#ffffff", padding: "12px 16px" }}>
          <view data-testid="btn-pdp-back" bindtap={backStore} style={{ padding: "8px 0px" }}>
            <text style={{ fontSize: "15px", color: "#2563eb", fontWeight: "700" }}>← Back</text>
          </view>
          {pdp ? (
            <scroll-view scroll-y style={{ height: "80vh" }}>
              <view style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <image src={gal[galIdx] || imgMain(pdp.id, 512)} mode="aspectFill" style={{ width: "100%", height: "320px", borderRadius: "12px", backgroundColor: "#e5e7eb" }} />
                <view style={{ display: "flex", flexDirection: "row", gap: "8px" }}>
                  {gal.map((g, i) => (
                    <view key={i} data-testid={`pdp-thumb-${i}`} bindtap={() => setGalIdx(i)}
                      style={{ borderWidth: galIdx === i ? "2px" : "1px", borderColor: galIdx === i ? "#2563eb" : "#d1d5db", borderRadius: "8px", padding: "2px" }}>
                      <image src={g} mode="aspectFill" style={{ width: "64px", height: "64px", borderRadius: "6px", backgroundColor: "#eee" }} />
                    </view>
                  ))}
                </view>
                <text style={{ fontSize: "20px", fontWeight: "800", color: "#111827" }}>{pdp.title}</text>
                <text style={{ fontSize: "12px", color: "#6b7280" }}>{pdp.sku} · {pdp.brand} · {pdp.category}</text>
                <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "10px" }}>
                  <text style={{ fontSize: "22px", fontWeight: "800", color: "#111827" }}>{fmt(pdp.priceCents)}</text>
                  <text style={{ fontSize: "13px", color: pdp.inStock ? "#16a34a" : "#dc2626" }}>{pdp.inStock ? "In Stock" : "Out of Stock"}</text>
                </view>
                <text style={{ fontSize: "14px", color: "#374151" }}>{pdp.description || pdp.summary || ""}</text>
                <view style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  {(pdp.specs || []).map((s, i) => (
                    <view key={i} style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", backgroundColor: "#f3f4f6", borderRadius: "6px", padding: "6px 10px" }}>
                      <text style={{ fontSize: "12px", color: "#6b7280" }}>{s.label}</text>
                      <text style={{ fontSize: "12px", color: "#111827" }}>{s.value}</text>
                    </view>
                  ))}
                </view>
                <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px" }}>
                  <view data-testid="pdp-qty-dec" bindtap={() => setPdpQty((q) => Math.max(1, q - 1))} style={{ backgroundColor: "#e5e7eb", borderRadius: "8px", padding: "8px 14px" }}>
                    <text style={{ fontSize: "16px" }}>−</text>
                  </view>
                  <text data-testid="pdp-qty-value" style={{ fontSize: "16px", fontWeight: "700" }}>{`${pdpQty}`}</text>
                  <view data-testid="pdp-qty-inc" bindtap={() => setPdpQty((q) => q + 1)} style={{ backgroundColor: "#e5e7eb", borderRadius: "8px", padding: "8px 14px" }}>
                    <text style={{ fontSize: "16px" }}>+</text>
                  </view>
                  <view data-testid="btn-pdp-add-cart" bindtap={() => { addToCart(pdp, pdpQty); }} style={{ flex: 1, backgroundColor: "#2563eb", borderRadius: "10px", padding: "12px", alignItems: "center", display: "flex", flexDirection: "row", justifyContent: "center" }}>
                    <text style={{ color: "#fff", fontSize: "15px", fontWeight: "800" }}>Add to Cart</text>
                  </view>
                </view>
              </view>
            </scroll-view>
          ) : (<text>Loading…</text>)}
        </view>
      )}
      {cartOpen ? (
        <view data-testid="drawer-cart" style={{ position: "fixed", top: "0px", right: "0px", width: "92%", maxWidth: "420px", height: "100vh", backgroundColor: "#ffffff", padding: "16px", display: "flex", flexDirection: "column", gap: "10px", borderLeftWidth: "1px", borderLeftColor: "#e5e7eb" }}>
          <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <text style={{ fontSize: "18px", fontWeight: "800" }}>Cart ({cartCount})</text>
            <view bindtap={() => setCartOpen(false)} style={{ padding: "6px 10px", backgroundColor: "#f3f4f6", borderRadius: "8px" }}>
              <text>Close</text>
            </view>
          </view>
          <scroll-view scroll-y style={{ height: "40vh", display: "flex", flexDirection: "column", gap: "8px" }}>
            <view style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {Object.values(cart).map((c) => (
                <view key={c.p.id} style={{ display: "flex", flexDirection: "row", gap: "10px", backgroundColor: "#f9fafb", borderRadius: "10px", padding: "8px", alignItems: "center" }}>
                  <image src={imgMain(c.p.id, 256)} mode="aspectFill" style={{ width: "52px", height: "52px", borderRadius: "8px", backgroundColor: "#e5e7eb" }} />
                  <view style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                    <text style={{ fontSize: "13px", fontWeight: "600" }}>{c.p.title}</text>
                    <text style={{ fontSize: "12px", color: "#6b7280" }}>{fmt(c.p.priceCents)} each</text>
                    <view style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center", marginTop: "4px" }}>
                      <view bindtap={() => setCart((p) => { const n = { ...p }; const q = n[c.p.id].qty - 1; if (q <= 0) delete n[c.p.id]; else n[c.p.id] = { ...n[c.p.id], qty: q }; return n; })} style={{ backgroundColor: "#e5e7eb", borderRadius: "6px", padding: "4px 10px" }}><text>−</text></view>
                      <text>{`${c.qty}`}</text>
                      <view bindtap={() => setCart((p) => ({ ...p, [c.p.id]: { p: c.p, qty: c.qty + 1 } }))} style={{ backgroundColor: "#e5e7eb", borderRadius: "6px", padding: "4px 10px" }}><text>+</text></view>
                      <view bindtap={() => setCart((p) => { const n = { ...p }; delete n[c.p.id]; return n; })} style={{ padding: "4px 8px" }}><text style={{ fontSize: "12px", color: "#dc2626" }}>Remove</text></view>
                    </view>
                  </view>
                </view>
              ))}
              {cartCount === 0 ? <text style={{ fontSize: "14px", color: "#6b7280" }}>Cart is empty</text> : null}
            </view>
          </scroll-view>
          <view style={{ display: "flex", flexDirection: "row", gap: "8px" }}>
            <input data-testid="input-promo" value={promo} placeholder={`Promo (${config?.discountCode || "WINTER15"})`}
              bindinput={(e: any) => setPromo(e?.detail?.value ?? e?.target?.value ?? "")}
              style={{ flex: 1, borderWidth: "1px", borderColor: "#d1d5db", borderRadius: "8px", padding: "8px 10px", fontSize: "14px" }} />
            <view data-testid="btn-apply-promo" bindtap={() => { if (config && promo.trim().toUpperCase() === config.discountCode.toUpperCase()) setPromoApplied(true); else if (!config && promo.trim().toUpperCase() === "WINTER15") setPromoApplied(true); }} style={{ backgroundColor: "#111827", borderRadius: "8px", padding: "10px 14px" }}>
              <text style={{ color: "#fff", fontSize: "14px", fontWeight: "700" }}>Apply</text>
            </view>
          </view>
          {promoApplied ? <text style={{ fontSize: "13px", color: "#16a34a" }}>Promo applied: −{fmt(discount)}</text> : null}
          <view style={{ display: "flex", flexDirection: "column", gap: "4px", borderTopWidth: "1px", borderTopColor: "#e5e7eb", paddingTop: "8px" }}>
            <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between" }}>
              <text style={{ fontSize: "13px" }}>Subtotal</text><text style={{ fontSize: "13px" }}>{fmt(subtotal)}</text>
            </view>
            {promoApplied ? (
              <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between" }}>
                <text style={{ fontSize: "13px" }}>Discount</text><text style={{ fontSize: "13px" }}>−{fmt(discount)}</text>
              </view>
            ) : null}
            <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between" }}>
              <text style={{ fontSize: "13px" }}>Tax</text><text style={{ fontSize: "13px" }}>{fmt(tax)}</text>
            </view>
            <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between" }}>
              <text style={{ fontSize: "16px", fontWeight: "800" }}>Total</text>
              <text data-testid="cart-total" style={{ fontSize: "16px", fontWeight: "800" }}>{fmt(grand)}</text>
            </view>
          </view>
          <view data-testid="btn-checkout" bindtap={checkout} style={{ backgroundColor: "#16a34a", borderRadius: "10px", padding: "12px", display: "flex", flexDirection: "row", justifyContent: "center" }}>
            <text style={{ color: "#fff", fontSize: "15px", fontWeight: "800" }}>Checkout</text>
          </view>
          {orderId ? <text data-testid="order-confirmation-id" style={{ fontSize: "14px", fontWeight: "700", color: "#111827" }}>{orderId}</text> : null}
        </view>
      ) : null}
    </view>
  );
}

root.render(<App />);
