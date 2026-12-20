import { root, useState, useEffect, useMemo, useRef } from "@lynx-js/react";
import './styles.css';

const gp = (globalThis as any).lynx?.__globalProps ?? {};
const fixtureBaseUrl: string = gp.fixtureBaseUrl || "http://127.0.0.1:4747";
const runNonce: string = gp.runNonce || "dev-local";

const H = { "X-AppBench-Run-Nonce": runNonce };
const CATS = ["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"];
const SORTS = [
  { v: "featured", label: "Featured" },
  { v: "price_asc", label: "Price: Low→High" },
  { v: "price_desc", label: "Price: High→Low" },
  { v: "rating", label: "Rating" },
];
function fmt(c: number) {
  return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function img(base: string, p: string) {
  const sep = p.includes("?") ? "&" : "?";
  return `${base}${p}${sep}nonce=${encodeURIComponent(runNonce)}`;
}
function bmp(id: string, kind: string, size: number) {
  return `${fixtureBaseUrl}/assets/product/${id}/${kind}.bmp?size=${size}&nonce=${encodeURIComponent(runNonce)}`;
}

function App() {
  const [config, setConfig] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [qDeb, setQDeb] = useState("");
  const [sort, setSort] = useState("featured");
  const [cart, setCart] = useState<Record<string, { qty: number; p: any }>>({});
  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdpDetail, setPdpDetail] = useState<any>(null);
  const [pdpQty, setPdpQty] = useState(1);
  const [galIdx, setGalIdx] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoOk, setPromoOk] = useState(false);
  const [promoErr, setPromoErr] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const offRef = useRef(0);
  const loadingRef = useRef(false);

  useEffect(() => {
    const t = setTimeout(() => setQDeb(query), 350);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    fetch(`${fixtureBaseUrl}/api/v1/evercart/config?nonce=${encodeURIComponent(runNonce)}`, { headers: H })
      .then((r) => r.json()).then(setConfig).catch(() => {});
  }, []);

  async function loadPage(offset: number, reset: boolean) {
    if (loadingRef.current) return;
    loadingRef.current = true; setLoading(true);
    try {
      const cat = category === "All" ? "" : `&category=${encodeURIComponent(category)}`;
      const url = `${fixtureBaseUrl}/api/v1/evercart/products?offset=${offset}&limit=40${cat}&q=${encodeURIComponent(qDeb)}&sort=${encodeURIComponent(sort)}`;
      const r = await fetch(url, { headers: H });
      const j = await r.json();
      let list = j.items || [];
      if (sort === "price_asc") list = [...list].sort((a: any, b: any) => a.priceCents - b.priceCents);
      if (sort === "price_desc") list = [...list].sort((a: any, b: any) => b.priceCents - a.priceCents);
      if (sort === "rating") list = [...list].sort((a: any, b: any) => b.rating - a.rating);
      if (reset) { setItems(list); offRef.current = list.length; }
      else { setItems((p) => [...p, ...list]); offRef.current = offset + list.length; }
      setHasMore(!!j.hasMore && list.length > 0);
    } catch {}
    loadingRef.current = false; setLoading(false);
  }

  useEffect(() => { offRef.current = 0; loadPage(0, true); }, [category, qDeb, sort]);
  useEffect(() => { loadPage(0, true); }, []);

  useEffect(() => {
    if (!pdpId) return;
    setPdpDetail(items.find((x) => x.id === pdpId) || null);
    setPdpQty(1); setGalIdx(0);
    fetch(`${fixtureBaseUrl}/api/v1/evercart/products/${pdpId}?nonce=${encodeURIComponent(runNonce)}`, { headers: H })
      .then((r) => r.json()).then((j) => setPdpDetail(j.id ? j : j.item || j)).catch(() => {});
  }, [pdpId]);

  const cartCount = useMemo(() => Object.values(cart).reduce((s: number, l: any) => s + l.qty, 0), [cart]);
  const subtotal = useMemo(() => Object.values(cart).reduce((s: number, l: any) => s + l.qty * (l.p?.priceCents || 0), 0), [cart]);
  const discountPct = config?.discountPct ?? 15;
  const discount = promoOk ? Math.round(subtotal * discountPct / 100) : 0;
  const taxRate = config?.taxRate ?? 0.0825;
  const tax = Math.round((subtotal - discount) * taxRate);
  const total = subtotal - discount + tax;

  function addToCart(p: any, qty: number) {
    if (!p) return;
    setCart((c) => ({ ...c, [p.id]: { qty: (c[p.id]?.qty || 0) + qty, p } }));
  }
  function cycleSort() {
    const i = SORTS.findIndex((s) => s.v === sort);
    setSort(SORTS[(i + 1) % SORTS.length].v);
  }
  async function checkout() {
    if (checking || cartCount === 0) return;
    setChecking(true);
    try {
      const body = { items: Object.entries(cart).map(([productId, l]: any) => ({ productId, quantity: l.qty })), promoCode: promoOk ? promoInput.toUpperCase().trim() || config?.discountCode : "" };
      const r = await fetch(`${fixtureBaseUrl}/api/v1/evercart/checkout?nonce=${encodeURIComponent(runNonce)}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (j.orderId) setOrderId(j.orderId);
    } catch {}
    setChecking(false);
  }
  function applyPromo() {
    const code = promoInput.toUpperCase().trim();
    if (code && code === (config?.discountCode || "WINTER15").toUpperCase()) { setPromoOk(true); setPromoErr(""); }
    else { setPromoOk(false); setPromoErr("Invalid code"); }
  }

  const sortLabel = SORTS.find((s) => s.v === sort)?.label || sort;
  const heroImg = config?.heroBanner?.imageUrl ? img(fixtureBaseUrl, config.heroBanner.imageUrl) : "";
  const galKinds = ["main", "angle-2", "angle-3"];

  return (
    <view style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", backgroundColor: "#f6f7f9" }}>
      {!pdpId ? (
        <view data-testid="screen-storefront" style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%" }}>
          <view style={{ display: "flex", flexDirection: "row", alignItems: "center", padding: "12px", gap: "8px", backgroundColor: "#111827" }}>
            <text style={{ fontSize: "20px", color: "#fff", fontWeight: "700" }}>EverCart</text>
            <view style={{ display: "flex", flex: "1" }}>
              <input data-testid="input-search" value={query} placeholder="Search products..." bindinput={(e: any) => setQuery(e?.detail?.value ?? e?.target?.value ?? "")} style={{ backgroundColor: "#fff", borderRadius: "8px", padding: "6px", width: "100%" }} />
            </view>
            <view data-testid="select-sort" bindtap={cycleSort} style={{ backgroundColor: "#374151", borderRadius: "8px", padding: "6px" }}>
              <text style={{ fontSize: "12px", color: "#fff" }}>{sortLabel}</text>
            </view>
            <view data-testid="btn-open-cart" bindtap={() => { setCartOpen(true); setOrderId(null); }} style={{ backgroundColor: "#2563eb", borderRadius: "8px", padding: "6px 10px", display: "flex", flexDirection: "row", alignItems: "center" }}>
              <text style={{ color: "#fff", fontSize: "14px" }}>Cart </text>
              <text data-testid="cart-badge" style={{ color: "#fff", fontSize: "14px", fontWeight: "700" }}>{`${cartCount}`}</text>
            </view>
          </view>

          <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", width: "100%", flex: "1" }}
            bindscroll={(e: any) => {
              const d = e?.detail || {};
              const st = d.scrollTop ?? 0, sh = d.scrollHeight ?? 0, ch = d.clientHeight ?? d.deltaY ?? 800;
              if (sh - (st + ch) < 900 && hasMore && !loadingRef.current) loadPage(offRef.current, false);
            }}
            bindscrolltolower={() => { if (hasMore && !loadingRef.current) loadPage(offRef.current, false); }}>
            {config?.heroBanner ? (
              <view data-testid="hero-banner" style={{ display: "flex", flexDirection: "row", backgroundColor: "#1e3a8a", padding: "16px", alignItems: "center" }}>
                <view style={{ display: "flex", flexDirection: "column", flex: "1" }}>
                  <text style={{ fontSize: "22px", color: "#fff", fontWeight: "800" }}>{config.heroBanner.title}</text>
                  <text style={{ fontSize: "13px", color: "#dbeafe" }}>{config.heroBanner.subtitle}</text>
                </view>
                {heroImg ? <image src={heroImg} mode="aspectFill" style={{ width: "120px", height: "120px", borderRadius: "12px", backgroundColor: "#334155" }} /> : null}
              </view>
            ) : null}

            <scroll-view scroll-x style={{ display: "flex", flexDirection: "row", padding: "10px", gap: "8px" }}>
              {CATS.map((c) => (
                <view key={c} data-testid={`cat-chip-${c.toLowerCase()}`} bindtap={() => setCategory(c)}
                  style={{ padding: "6px 12px", borderRadius: "16px", backgroundColor: category === c ? "#2563eb" : "#e5e7eb" }}>
                  <text style={{ fontSize: "13px", color: category === c ? "#fff" : "#111827" }}>{c}</text>
                </view>
              ))}
            </scroll-view>

            <view data-testid="product-grid" style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", padding: "8px" }}>
              {items.map((p) => (
                <view key={p.id} data-testid={`product-card-${p.id}`} bindtap={() => setPdpId(p.id)}
                  style={{ width: "46%", margin: "2%", backgroundColor: "#fff", borderRadius: "10px", padding: "8px", display: "flex", flexDirection: "column" }}>
                  <view style={{ width: "100%", height: "150px", backgroundColor: "#e5e7eb", borderRadius: "8px", position: "relative" }}>
                    <image src={bmp(p.id, "main", 256)} mode="aspectFill" style={{ width: "100%", height: "150px", borderRadius: "8px" }} />
                    {p.badge ? (
                      <view style={{ position: "absolute", top: "4px", left: "4px", backgroundColor: "#f59e0b", borderRadius: "6px", padding: "2px 6px" }}>
                        <text style={{ fontSize: "10px", color: "#fff" }}>{p.badge}</text>
                      </view>
                    ) : null}
                  </view>
                  <text style={{ fontSize: "11px", color: "#6b7280" }}>{p.brand}</text>
                  <text style={{ fontSize: "13px", color: "#111827", fontWeight: "600" }}>{p.title}</text>
                  <text style={{ fontSize: "14px", color: "#111827", fontWeight: "800" }}>{fmt(p.priceCents)}</text>
                  <text style={{ fontSize: "11px", color: "#6b7280" }}>★ {p.rating} ({p.reviewCount})</text>
                  <view data-testid={`btn-quick-add-${p.id}`} bindtap={(e: any) => { addToCart(p, 1); }} style={{ marginTop: "6px", backgroundColor: "#2563eb", borderRadius: "8px", padding: "6px", alignItems: "center" }}>
                    <text style={{ color: "#fff", fontSize: "13px", textAlign: "center" }}>Add</text>
                  </view>
                </view>
              ))}
            </view>
            {hasMore ? (
              <view bindtap={() => loadPage(offRef.current, false)} style={{ padding: "14px", alignItems: "center", backgroundColor: "#e5e7eb", margin: "12px", borderRadius: "8px" }}>
                <text style={{ fontSize: "14px" }}>{loading ? "Loading..." : `Load more (${items.length} loaded)`}</text>
              </view>
            ) : null}
          </scroll-view>
        </view>
      ) : (
        <view data-testid="screen-pdp" style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", backgroundColor: "#fff" }}>
          <view style={{ display: "flex", flexDirection: "row", padding: "12px", alignItems: "center", gap: "8px" }}>
            <view data-testid="btn-pdp-back" bindtap={() => setPdpId(null)} style={{ padding: "6px 12px", backgroundColor: "#e5e7eb", borderRadius: "8px" }}>
              <text>← Back</text>
            </view>
            <text style={{ fontSize: "12px", color: "#6b7280" }}>{pdpDetail?.sku || pdpId}</text>
          </view>
          <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", flex: "1", padding: "12px" }}>
            <image src={bmp(pdpId!, galKinds[galIdx], 512)} mode="aspectFill" style={{ width: "100%", height: "300px", borderRadius: "12px", backgroundColor: "#e5e7eb" }} />
            <view style={{ display: "flex", flexDirection: "row", gap: "8px", marginTop: "8px" }}>
              {galKinds.map((k, i) => (
                <view key={k} data-testid={`pdp-thumb-${i}`} bindtap={() => setGalIdx(i)} style={{ borderRadius: "8px", padding: "2px", backgroundColor: galIdx === i ? "#2563eb" : "#e5e7eb" }}>
                  <image src={bmp(pdpId!, k, 256)} mode="aspectFill" style={{ width: "70px", height: "70px", borderRadius: "6px" }} />
                </view>
              ))}
            </view>
            <text style={{ fontSize: "20px", fontWeight: "800", marginTop: "10px" }}>{pdpDetail?.title || "Loading..."}</text>
            <text style={{ fontSize: "18px", fontWeight: "700", color: "#2563eb" }}>{pdpDetail ? fmt(pdpDetail.priceCents) : ""}</text>
            <text style={{ fontSize: "13px", color: pdpDetail?.inStock === false ? "#dc2626" : "#16a34a" }}>{pdpDetail?.inStock === false ? "Out of stock" : "In stock"}</text>
            <text style={{ fontSize: "13px", color: "#374151", marginTop: "6px" }}>{pdpDetail?.description || pdpDetail?.summary || ""}</text>
            {(pdpDetail?.specs || []).map((s: any, i: number) => (
              <view key={i} style={{ display: "flex", flexDirection: "row", padding: "4px 0" }}>
                <text style={{ fontSize: "12px", color: "#6b7280", width: "120px" }}>{s.label}: </text>
                <text style={{ fontSize: "12px" }}>{s.value}</text>
              </view>
            ))}
            <view style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", marginTop: "12px" }}>
              <view data-testid="pdp-qty-dec" bindtap={() => setPdpQty((q) => Math.max(1, q - 1))} style={{ padding: "8px 14px", backgroundColor: "#e5e7eb", borderRadius: "8px" }}><text>-</text></view>
              <text data-testid="pdp-qty-value" style={{ fontSize: "16px" }}>{`${pdpQty}`}</text>
              <view data-testid="pdp-qty-inc" bindtap={() => setPdpQty((q) => q + 1)} style={{ padding: "8px 14px", backgroundColor: "#e5e7eb", borderRadius: "8px" }}><text>+</text></view>
              <view data-testid="btn-pdp-add-cart" bindtap={() => { if (pdpDetail) addToCart(pdpDetail, pdpQty); }} style={{ flex: "1", backgroundColor: "#2563eb", borderRadius: "10px", padding: "12px", alignItems: "center" }}>
                <text style={{ color: "#fff", fontWeight: "700" }}>Add to Cart</text>
              </view>
            </view>
          </scroll-view>
        </view>
      )}

      {cartOpen ? (
        <view data-testid="drawer-cart" style={{ position: "absolute", top: "0", right: "0", width: "92%", height: "100%", backgroundColor: "#fff", display: "flex", flexDirection: "column", padding: "14px", borderLeftWidth: "1px", borderLeftColor: "#e5e7eb" }}>
          <view style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <text style={{ fontSize: "18px", fontWeight: "800" }}>Cart ({cartCount})</text>
            <view bindtap={() => setCartOpen(false)} style={{ padding: "6px 12px", backgroundColor: "#e5e7eb", borderRadius: "8px" }}><text>Close</text></view>
          </view>
          <scroll-view scroll-y style={{ display: "flex", flexDirection: "column", flex: "1", marginTop: "8px" }}>
            {Object.entries(cart).map(([id, l]: any) => (
              <view key={id} style={{ display: "flex", flexDirection: "row", gap: "8px", padding: "8px 0", alignItems: "center" }}>
                <image src={bmp(id, "main", 256)} mode="aspectFill" style={{ width: "52px", height: "52px", borderRadius: "8px", backgroundColor: "#e5e7eb" }} />
                <view style={{ display: "flex", flexDirection: "column", flex: "1" }}>
                  <text style={{ fontSize: "12px", fontWeight: "600" }}>{l.p.title}</text>
                  <text style={{ fontSize: "12px", color: "#6b7280" }}>{fmt(l.p.priceCents)} × {l.qty}</text>
                </view>
                <view bindtap={() => setCart((c) => ({ ...c, [id]: { ...c[id], qty: Math.max(1, c[id].qty - 1) } }))} style={{ padding: "4px 10px", backgroundColor: "#e5e7eb", borderRadius: "6px" }}><text>-</text></view>
                <text style={{ fontSize: "13px" }}>{`${l.qty}`}</text>
                <view bindtap={() => setCart((c) => ({ ...c, [id]: { ...c[id], qty: c[id].qty + 1 } }))} style={{ padding: "4px 10px", backgroundColor: "#e5e7eb", borderRadius: "6px" }}><text>+</text></view>
                <view bindtap={() => setCart((c) => { const n = { ...c }; delete n[id]; return n; })} style={{ padding: "4px 8px" }}><text style={{ fontSize: "12px", color: "#dc2626" }}>Remove</text></view>
              </view>
            ))}
          </scroll-view>
          <view style={{ display: "flex", flexDirection: "row", gap: "8px", marginTop: "8px" }}>
            <input data-testid="input-promo" value={promoInput} placeholder={`Promo (${config?.discountCode || "WINTER15"})`} bindinput={(e: any) => setPromoInput(e?.detail?.value ?? "")} style={{ flex: "1", backgroundColor: "#f3f4f6", borderRadius: "8px", padding: "8px" }} />
            <view data-testid="btn-apply-promo" bindtap={applyPromo} style={{ backgroundColor: "#111827", borderRadius: "8px", padding: "8px 14px" }}>
              <text style={{ color: "#fff" }}>Apply</text>
            </view>
          </view>
          {promoOk ? <text style={{ fontSize: "12px", color: "#16a34a" }}>Promo applied: {discountPct}% off</text> : null}
          {promoErr ? <text style={{ fontSize: "12px", color: "#dc2626" }}>{promoErr}</text> : null}
          <text style={{ fontSize: "13px", marginTop: "8px" }}>Subtotal: {fmt(subtotal)}</text>
          {promoOk ? <text style={{ fontSize: "13px" }}>Discount: -{fmt(discount)}</text> : null}
          <text style={{ fontSize: "13px" }}>Tax: {fmt(tax)}</text>
          <text data-testid="cart-total" style={{ fontSize: "18px", fontWeight: "800", marginTop: "4px" }}>{fmt(total)}</text>
          <view data-testid="btn-checkout" bindtap={checkout} style={{ marginTop: "8px", backgroundColor: "#16a34a", borderRadius: "10px", padding: "12px", alignItems: "center" }}>
            <text style={{ color: "#fff", fontWeight: "700" }}>{checking ? "Placing order..." : "Checkout"}</text>
          </view>
          {orderId ? <text data-testid="order-confirmation-id" style={{ fontSize: "14px", fontWeight: "700", color: "#16a34a", marginTop: "8px" }}>{orderId}</text> : null}
        </view>
      ) : null}

      <view data-testid="btn-open-cart-hidden" style={{ display: "none" }}><text>h</text></view>
    </view>
  );
}

root.render(<App />);
