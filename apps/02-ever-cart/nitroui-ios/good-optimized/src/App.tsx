import React, { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { View, Text, TextInput, ScrollView, ScrollViewContent, Image, TapGestureRecognizer, useSafeAreaInsets, useColorScheme } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";

const FIXTURE_BASE_URL = "http://127.0.0.1:4747";
const RUN_NONCE = "ios-nitroui";
const HEADERS = { "X-AppBench-Run-Nonce": RUN_NONCE };
const PAGE = 40;
const SORTS = [
  { key: "featured", label: "Featured" },
  { key: "price_asc", label: "Price: Low→High" },
  { key: "price_desc", label: "Price: High→Low" },
  { key: "rating", label: "Rating" },
];
const ANGLES = ["main", "angle-2", "angle-3"];
const GAP = 12;
const HEADER_H = 262; // approx hero (170) + gap + chips + gap
const CARD_EXTRA = 132; // non-image card height
const BUFFER_ROWS = 4;

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary?: string;
  description?: string; specs?: Spec[]; accentHex?: string;
};
type Config = {
  currency: string; taxRate: number; discountCode: string; discountPct: number; categories: string[];
  heroBanner: { title: string; subtitle: string; imageUrl: string };
};
type Line = { product: Product; qty: number };

const tid = (id: string): any => ({ testID: id, accessibilityIdentifier: id, accessibilityLabel: id });
async function api(path: string, init?: any): Promise<any> {
  const res = await fetch(FIXTURE_BASE_URL + path, { ...(init || {}), headers: { ...HEADERS, ...((init && init.headers) || {}) } });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return await res.json();
}
const assetUrl = (p: string) => `${FIXTURE_BASE_URL}${p}${p.includes("?") ? "&" : "?"}nonce=${RUN_NONCE}`;
const productImg = (id: string, angle: string, size: number) => assetUrl(`/assets/product/${id}/${angle}.bmp?size=${size}`);
function money(cents: number) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}$${dollars}.${(abs % 100).toString().padStart(2, "0")}`;
}
const stars = (r: number) => "★".repeat(Math.round(r)) + "☆".repeat(5 - Math.round(r));

const DARK = { bg: "#0b1120", card: "#1e293b", field: "#273449", text: "#f8fafc", sub: "#94a3b8", accent: "#60a5fa", accentText: "#0b1120", ph: "#334155", star: "#fbbf24", ok: "#4ade80", bad: "#f87171", dim: "rgba(0,0,0,0.6)" };
const LIGHT = { bg: "#eef2f7", card: "#ffffff", field: "#f1f5f9", text: "#0f172a", sub: "#64748b", accent: "#2563eb", accentText: "#ffffff", ph: "#e2e8f0", star: "#d97706", ok: "#16a34a", bad: "#dc2626", dim: "rgba(15,23,42,0.45)" };
type Pal = typeof LIGHT;
const usePalette = (): Pal => (useColorScheme() === "dark" ? DARK : LIGHT);

// Bounded loader cache: one fetch per URL, shared across card / cart / PDP.
const loaderCache = new Map<string, any>();
function getLoader(url: string) {
  let l = loaderCache.get(url);
  if (l) { loaderCache.delete(url); loaderCache.set(url, l); return l; }
  l = new ImageLoader(async () => {
    const res = await fetch(url, { headers: HEADERS });
    return await res.arrayBuffer();
  });
  loaderCache.set(url, l);
  if (loaderCache.size > 96) loaderCache.delete(loaderCache.keys().next().value as string);
  return l;
}

function TapButton({ onPress, children, style, layout, id }: { onPress: () => void; children: React.ReactNode; style?: any; layout?: any; id?: string }) {
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => onPressRef.current();
    return [tap];
  }, []);
  return <View {...(id ? tid(id) : {})} layout={layout} style={style} gestureRecognizers={recognizers}>{children}</View>;
}

const RemoteImage = React.memo(function RemoteImage({ url, layout, style }: { url: string; layout?: any; style?: any }) {
  const loader = useMemo(() => getLoader(url), [url]);
  return <Image image={loader} resizeMode="cover" layout={layout} style={style} />;
});

const FILL = { flex: 1 };
const IMG10 = { cornerRadius: 10 };

const ProductCard = React.memo(function ProductCard({ p, pal, h, onOpen, onAdd }: { p: Product; pal: Pal; h: number; onOpen: (p: Product) => void; onAdd: (p: Product, q: number) => void }) {
  return (
    <View {...tid(`product-card-${p.id}`)} layout={{ flex: 1, height: h, gap: 6, padding: 8 }} style={{ background: pal.card, cornerRadius: 14 }}>
      <TapButton onPress={() => onOpen(p)} layout={{ gap: 6 }}>
        <View layout={{ alignSelf: "stretch", aspectRatio: 1 }} style={{ background: pal.ph, cornerRadius: 10 }}>
          <RemoteImage url={productImg(p.id, "main", 256)} layout={FILL} style={IMG10} />
          {p.badge ? (
            <View layout={{ position: "absolute", top: 6, left: 6, paddingHorizontal: 7, paddingVertical: 3 }} style={{ background: p.badge === "New" ? "#059669" : p.badge === "Best Seller" ? "#d97706" : "#2563eb", cornerRadius: 6 }}>
              <Text fontSize={10} fontWeight="bold" color="#ffffff">{p.badge}</Text>
            </View>
          ) : null}
        </View>
        <Text fontSize={11} fontWeight="bold" color={pal.sub} numberOfLines={1}>{p.brand.toUpperCase()}</Text>
        <Text fontSize={13} fontWeight="bold" color={pal.text} numberOfLines={2} layout={{ height: 34 }}>{p.title}</Text>
        <View layout={{ flexDirection: "row", gap: 4, alignItems: "center" }}>
          <Text fontSize={11} color={pal.star} numberOfLines={1}>{stars(p.rating)}</Text>
          <Text fontSize={11} color={pal.sub} numberOfLines={1}>{`${p.rating.toFixed(1)} (${p.reviewCount})`}</Text>
        </View>
      </TapButton>
      <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text fontSize={15} fontWeight="bold" color={pal.text}>{money(p.priceCents)}</Text>
        <TapButton id={`btn-quick-add-${p.id}`} onPress={() => onAdd(p, 1)} layout={{ paddingHorizontal: 12, paddingVertical: 6 }} style={{ background: pal.accent, cornerRadius: 8 }}>
          <Text fontSize={12} fontWeight="bold" color={pal.accentText}>Add</Text>
        </TapButton>
      </View>
    </View>
  );
});

const GridRow = React.memo(function GridRow({ r, cols, pal, h, onOpen, onAdd }: { r: Product[]; cols: number; pal: Pal; h: number; onOpen: (p: Product) => void; onAdd: (p: Product, q: number) => void }) {
  const fill = [];
  for (let i = r.length; i < cols; i++) fill.push(<View key={"f" + i} layout={FILL} />);
  return (
    <View layout={{ flexDirection: "row", gap: GAP, height: h }}>
      {r.map((p) => <ProductCard key={p.id} p={p} pal={pal} h={h} onOpen={onOpen} onAdd={onAdd} />)}
      {fill}
    </View>
  );
});

function PDP({ base, pal, onBack, onAdd }: { base: Product; pal: Pal; onBack: () => void; onAdd: (p: Product, q: number) => void }) {
  const insets = useSafeAreaInsets();
  const [p, setP] = useState<Product>(base);
  const [idx, setIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  useEffect(() => { api(`/api/v1/evercart/products/${base.id}`).then((r) => setP(r as Product)).catch(() => {}); }, [base.id]);
  return (
    <View {...tid("screen-pdp")} layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, paddingTop: insets.top }} style={{ background: pal.bg }}>
      <View layout={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, gap: 12 }}>
        <TapButton id="btn-pdp-back" onPress={onBack} layout={{ paddingHorizontal: 12, paddingVertical: 8 }} style={{ background: pal.card, cornerRadius: 10 }}>
          <Text fontSize={14} fontWeight="bold" color={pal.accent}>‹ Back</Text>
        </TapButton>
        <Text fontSize={16} fontWeight="bold" color={pal.text} numberOfLines={1} layout={FILL}>{p.brand}</Text>
      </View>
      <ScrollView layout={FILL}>
        <ScrollViewContent layout={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
          <View layout={{ alignSelf: "stretch", aspectRatio: 1 }} style={{ background: pal.ph, cornerRadius: 16 }}>
            <RemoteImage key={idx} url={productImg(p.id, ANGLES[idx], 512)} layout={FILL} style={{ cornerRadius: 16 }} />
          </View>
          <View layout={{ flexDirection: "row", gap: 10 }}>
            {ANGLES.map((a, i) => (
              <TapButton key={a} id={`pdp-thumb-${i}`} onPress={() => setIdx(i)} layout={{ width: 72, height: 72, padding: 3 }} style={{ cornerRadius: 12, background: i === idx ? pal.accent : pal.ph }}>
                <RemoteImage url={productImg(p.id, a, 512)} layout={FILL} style={{ cornerRadius: 9 }} />
              </TapButton>
            ))}
          </View>
          <Text fontSize={22} fontWeight="bold" color={pal.text}>{p.title}</Text>
          <Text fontSize={12} color={pal.sub}>{`SKU ${p.sku}`}</Text>
          <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text fontSize={24} fontWeight="bold" color={pal.text}>{money(p.priceCents)}</Text>
            <Text fontSize={13} fontWeight="bold" color={p.inStock ? pal.ok : pal.bad}>{p.inStock ? "● In stock" : "● Out of stock"}</Text>
          </View>
          <View layout={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
            <Text fontSize={13} color={pal.star}>{stars(p.rating)}</Text>
            <Text fontSize={13} color={pal.sub}>{`${p.rating.toFixed(1)} · ${p.reviewCount} reviews`}</Text>
          </View>
          <Text fontSize={15} color={pal.text}>{p.description || p.summary || ""}</Text>
          {p.specs && p.specs.length ? (
            <View style={{ background: pal.card, cornerRadius: 12 }}>
              {p.specs.map((s, i) => (
                <View key={s.label + i} layout={{ flexDirection: "row", justifyContent: "space-between", padding: 12, gap: 12 }} style={{ background: i % 2 ? pal.card : pal.field, cornerRadius: 8 }}>
                  <Text fontSize={13} color={pal.sub}>{s.label}</Text>
                  <Text fontSize={13} fontWeight="bold" color={pal.text} numberOfLines={2}>{s.value}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <TapButton id="pdp-qty-dec" onPress={() => setQty((q) => Math.max(1, q - 1))} layout={{ width: 40, height: 40, justifyContent: "center", alignItems: "center" }} style={{ background: pal.card, cornerRadius: 10 }}>
              <Text fontSize={20} color={pal.text}>−</Text>
            </TapButton>
            <Text {...tid("pdp-qty-value")} fontSize={18} fontWeight="bold" color={pal.text}>{String(qty)}</Text>
            <TapButton id="pdp-qty-inc" onPress={() => setQty((q) => q + 1)} layout={{ width: 40, height: 40, justifyContent: "center", alignItems: "center" }} style={{ background: pal.card, cornerRadius: 10 }}>
              <Text fontSize={20} color={pal.text}>+</Text>
            </TapButton>
            <TapButton id="btn-pdp-add-cart" onPress={() => { onAdd(p, qty); setAdded(true); }} layout={{ flex: 1, height: 48, justifyContent: "center", alignItems: "center" }} style={{ background: pal.accent, cornerRadius: 12 }}>
              <Text fontSize={16} fontWeight="bold" color={pal.accentText}>{added ? "Added ✓" : "Add to Cart"}</Text>
            </TapButton>
          </View>
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}

function CartDrawer({ lines, cfg, pal, setQty, onClose, onCheckedOut }: { lines: Line[]; cfg: Config | null; pal: Pal; setQty: (id: string, q: number) => void; onClose: () => void; onCheckedOut: () => void }) {
  const insets = useSafeAreaInsets();
  const [promo, setPromo] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const [promoMsg, setPromoMsg] = useState("");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const subtotal = lines.reduce((s, l) => s + l.product.priceCents * l.qty, 0);
  const discount = applied && cfg ? Math.round((subtotal * cfg.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (cfg?.taxRate ?? 0));
  const total = subtotal - discount + tax;
  const apply = () => {
    if (cfg && promo.trim().toUpperCase() === cfg.discountCode.toUpperCase()) { setApplied(cfg.discountCode); setPromoMsg(`${cfg.discountCode} applied: ${cfg.discountPct}% off`); }
    else { setApplied(null); setPromoMsg("Invalid promo code"); }
  };
  const checkout = async () => {
    if (!lines.length || busy) return;
    setBusy(true); setErr("");
    try {
      const body: any = { items: lines.map((l) => ({ productId: l.product.id, quantity: l.qty })) };
      if (applied) body.promoCode = applied;
      const r: any = await api("/api/v1/evercart/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setOrderId(String(r && r.orderId)); onCheckedOut();
    } catch (e) { setErr("Checkout failed. Please retry."); }
    setBusy(false);
  };
  const row = (label: string, value: string, bold?: boolean) => (
    <View layout={{ flexDirection: "row", justifyContent: "space-between" }}>
      {bold ? <Text fontSize={17} fontWeight="bold" color={pal.text}>{label}</Text> : <Text fontSize={14} color={pal.sub}>{label}</Text>}
      <Text {...(bold ? tid("cart-total") : {})} fontSize={bold ? 17 : 14} fontWeight="bold" color={pal.text}>{value}</Text>
    </View>
  );
  const step = { width: 28, height: 28, justifyContent: "center", alignItems: "center" };
  const stepS = { background: pal.ph, cornerRadius: 6 };
  return (
    <View layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, justifyContent: "flex-end" }}>
      <TapButton onPress={onClose} layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} style={{ background: pal.dim }}><View /></TapButton>
      <View {...tid("drawer-cart")} layout={{ maxHeight: "85%", paddingBottom: insets.bottom + 12 }} style={{ background: pal.bg, cornerRadius: 22 }}>
        <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16 }}>
          <Text fontSize={20} fontWeight="bold" color={pal.text}>Your Cart</Text>
          <TapButton id="btn-close-cart" onPress={onClose} layout={{ paddingHorizontal: 12, paddingVertical: 6 }} style={{ background: pal.card, cornerRadius: 8 }}>
            <Text fontSize={13} fontWeight="bold" color={pal.text}>Close</Text>
          </TapButton>
        </View>
        <ScrollView layout={{ flexShrink: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: 16, gap: 10 }}>
            {orderId ? (
              <View layout={{ padding: 14, gap: 4 }} style={{ background: "#16a34a", cornerRadius: 12 }}>
                <Text fontSize={15} fontWeight="bold" color="#ffffff">Order confirmed 🎉</Text>
                <Text {...tid("order-confirmation-id")} fontSize={14} fontWeight="bold" color="#ffffff">{orderId}</Text>
              </View>
            ) : null}
            {lines.length === 0 ? <Text fontSize={14} color={pal.sub} layout={{ paddingVertical: 16 }}>Your cart is empty.</Text> : null}
            {lines.map((l) => (
              <View key={l.product.id} {...tid(`cart-line-${l.product.id}`)} layout={{ flexDirection: "row", gap: 10, padding: 8, alignItems: "center" }} style={{ background: pal.card, cornerRadius: 12 }}>
                <View layout={{ width: 56, height: 56 }} style={{ background: pal.ph, cornerRadius: 8 }}>
                  <RemoteImage url={productImg(l.product.id, "main", 256)} layout={FILL} style={{ cornerRadius: 8 }} />
                </View>
                <View layout={{ flex: 1, gap: 4 }}>
                  <Text fontSize={13} fontWeight="bold" color={pal.text} numberOfLines={2}>{l.product.title}</Text>
                  <Text fontSize={12} color={pal.sub}>{money(l.product.priceCents)}</Text>
                </View>
                <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <TapButton id={`cart-dec-${l.product.id}`} onPress={() => setQty(l.product.id, l.qty - 1)} layout={step} style={stepS}><Text fontSize={16} color={pal.text}>−</Text></TapButton>
                  <Text fontSize={14} fontWeight="bold" color={pal.text}>{String(l.qty)}</Text>
                  <TapButton id={`cart-inc-${l.product.id}`} onPress={() => setQty(l.product.id, l.qty + 1)} layout={step} style={stepS}><Text fontSize={16} color={pal.text}>+</Text></TapButton>
                  <TapButton id={`cart-remove-${l.product.id}`} onPress={() => setQty(l.product.id, 0)} layout={{ paddingHorizontal: 6, paddingVertical: 4 }}><Text fontSize={12} fontWeight="bold" color={pal.bad}>Remove</Text></TapButton>
                </View>
              </View>
            ))}
          </ScrollViewContent>
        </ScrollView>
        <View layout={{ padding: 16, gap: 8 }}>
          <View layout={{ flexDirection: "row", gap: 8 }}>
            <TextInput {...tid("input-promo")} value={promo} onChangeText={setPromo} placeholder="Promo code" layout={{ flex: 1, height: 42, paddingHorizontal: 12 }} style={{ background: pal.card, cornerRadius: 10 }} {...({ autoCapitalize: "characters", color: pal.text, fontSize: 15 } as any)} />
            <TapButton id="btn-apply-promo" onPress={apply} layout={{ paddingHorizontal: 16, justifyContent: "center" }} style={{ background: pal.text, cornerRadius: 10 }}>
              <Text fontSize={14} fontWeight="bold" color={pal.bg}>Apply</Text>
            </TapButton>
          </View>
          {promoMsg ? <Text fontSize={12} color={applied ? pal.ok : pal.bad}>{promoMsg}</Text> : null}
          {row("Subtotal", money(subtotal))}
          {discount ? row(`Discount (${applied})`, money(-discount)) : null}
          {row(`Tax (${((cfg?.taxRate ?? 0) * 100).toFixed(2)}%)`, money(tax))}
          {row("Total", money(total), true)}
          {err ? <Text fontSize={12} color={pal.bad}>{err}</Text> : null}
          <TapButton id="btn-checkout" onPress={checkout} layout={{ height: 50, justifyContent: "center", alignItems: "center", marginTop: 4 }} style={{ background: lines.length ? pal.accent : pal.ph, cornerRadius: 12 }}>
            <Text fontSize={16} fontWeight="bold" color={lines.length ? pal.accentText : pal.sub}>{busy ? "Placing order…" : "Checkout"}</Text>
          </TapButton>
        </View>
      </View>
    </View>
  );
}

export function App() {
  const pal = usePalette();
  const insets = useSafeAreaInsets();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [debQ, setDebQ] = useState("");
  const [sortIdx, setSortIdx] = useState(0);
  const [cart, setCart] = useState<Line[]>([]);
  const [pdp, setPdp] = useState<Product | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [error, setError] = useState("");
  const [width, setWidth] = useState(390);
  const [win, setWin] = useState({ first: 0, count: 8 });
  const st = useRef({ offset: 0, loading: false, hasMore: true, req: 0 });

  useEffect(() => { api("/api/v1/evercart/config").then((r) => setCfg(r as Config)).catch(() => setError("Failed to load store config")); }, []);
  useEffect(() => { const t = setTimeout(() => setDebQ(query.trim()), 300); return () => clearTimeout(t); }, [query]);

  const loadPage = useCallback(async (reset: boolean) => {
    const s = st.current;
    if (!reset && (s.loading || !s.hasMore)) return;
    const req = reset ? ++s.req : s.req;
    if (reset) { s.offset = 0; s.hasMore = true; }
    s.loading = true; setLoading(true);
    const qs = `offset=${s.offset}&limit=${PAGE}&category=${encodeURIComponent(category)}&q=${encodeURIComponent(debQ)}&sort=${SORTS[sortIdx].key}`;
    try {
      const r: any = await api(`/api/v1/evercart/products?${qs}`);
      if (req !== s.req) return;
      const got: Product[] = (r && r.items) || [];
      s.offset += got.length; s.hasMore = !!(r && r.hasMore) && got.length > 0;
      setHasMore(s.hasMore); setError("");
      setItems((prev) => {
        const base = reset ? [] : prev;
        const seen = new Set(base.map((p) => p.id));
        return base.concat(got.filter((p) => !seen.has(p.id)));
      });
    } catch (e) { if (req === s.req) setError("Couldn't load products"); }
    if (req === s.req) { s.loading = false; setLoading(false); }
  }, [category, debQ, sortIdx]);

  useEffect(() => { setItems([]); setWin({ first: 0, count: 8 }); loadPage(true); }, [loadPage]);

  const addToCart = useCallback((p: Product, q: number) => {
    setCart((c) => { const i = c.findIndex((l) => l.product.id === p.id); if (i < 0) return [...c, { product: p, qty: q }]; const n = c.slice(); n[i] = { ...n[i], qty: n[i].qty + q }; return n; });
  }, []);
  const setQty = useCallback((id: string, q: number) => setCart((c) => (q <= 0 ? c.filter((l) => l.product.id !== id) : c.map((l) => (l.product.id === id ? { ...l, qty: q } : l)))), []);
  const openPdp = useCallback((p: Product) => setPdp(p), []);
  const closePdp = useCallback(() => setPdp(null), []);
  const clearCart = useCallback(() => setCart([]), []);
  const count = cart.reduce((s, l) => s + l.qty, 0);

  const cols = width >= 1200 ? 4 : width >= 900 ? 3 : 2;
  const cardW = (width - 24 - GAP * (cols - 1)) / cols;
  const rowH = Math.round(cardW + CARD_EXTRA);
  const stride = rowH + GAP;
  const rows = useMemo(() => {
    const out: Product[][] = [];
    for (let i = 0; i < items.length; i += cols) out.push(items.slice(i, i + cols));
    return out;
  }, [items, cols]);

  const live = useRef({ stride, rowsLen: rows.length, loadPage });
  live.current = { stride, rowsLen: rows.length, loadPage };
  const onScroll = useCallback((e: any) => {
    const y = e?.contentOffset?.y ?? e?.nativeEvent?.contentOffset?.y ?? e?.y ?? 0;
    const lm = e?.layoutMeasurement ?? e?.nativeEvent?.layoutMeasurement;
    const vh = lm?.height ?? 850;
    if (lm?.width && Math.abs(lm.width - width) > 1) setWidth(lm.width);
    const L = live.current;
    const first = Math.max(0, Math.floor((y - HEADER_H) / L.stride) - BUFFER_ROWS);
    const cnt = Math.ceil(vh / L.stride) + BUFFER_ROWS * 2 + 1;
    setWin((w) => (w.first === first && w.count === cnt ? w : { first, count: cnt }));
    if (y + vh > HEADER_H + L.rowsLen * L.stride - 1600) L.loadPage(false);
  }, [width]);

  const first = Math.min(win.first, Math.max(0, rows.length - 1));
  const last = Math.min(rows.length, first + win.count);
  const topPad = first * stride;
  const botPad = Math.max(0, (rows.length - last) * stride);
  const cats = cfg?.categories ?? ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
  const openCart = useCallback(() => setCartOpen(true), []);
  const closeCart = useCallback(() => setCartOpen(false), []);

  return (
    <View layout={FILL} style={{ background: pal.bg }}>
      <View {...tid("screen-storefront")} layout={{ flex: 1, paddingTop: insets.top }}>
        <View layout={{ paddingHorizontal: 16, paddingVertical: 10, gap: 10 }} style={{ background: pal.card }}>
          <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text fontSize={26} fontWeight="bold" color={pal.text}>EverCart</Text>
            <TapButton id="btn-open-cart" onPress={openCart} layout={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8 }} style={{ background: pal.accent, cornerRadius: 20 }}>
              <Text fontSize={14} fontWeight="bold" color={pal.accentText}>🛒 Cart</Text>
              <View layout={{ minWidth: 22, height: 22, paddingHorizontal: 6, justifyContent: "center", alignItems: "center" }} style={{ background: pal.accentText, cornerRadius: 11 }}>
                <Text {...tid("cart-badge")} fontSize={12} fontWeight="bold" color={pal.accent}>{String(count)}</Text>
              </View>
            </TapButton>
          </View>
          <View layout={{ flexDirection: "row", gap: 8 }}>
            <TextInput {...tid("input-search")} value={query} onChangeText={setQuery} placeholder="Search products" layout={{ flex: 1, height: 40, paddingHorizontal: 12 }} style={{ background: pal.field, cornerRadius: 10 }} {...({ color: pal.text, fontSize: 15 } as any)} />
            <TapButton id="select-sort" onPress={() => setSortIdx((i) => (i + 1) % SORTS.length)} layout={{ paddingHorizontal: 10, justifyContent: "center" }} style={{ background: pal.field, cornerRadius: 10 }}>
              <Text fontSize={12} fontWeight="bold" color={pal.text}>{`⇅ ${SORTS[sortIdx].label}`}</Text>
            </TapButton>
          </View>
        </View>
        <ScrollView key={`${category}|${debQ}|${sortIdx}`} {...tid("product-grid")} layout={FILL} {...({ onScroll, scrollEventThrottle: 16 } as any)}>
          <ScrollViewContent layout={{ padding: 12, gap: GAP, paddingBottom: insets.bottom + 24 }}>
            <View {...tid("hero-banner")} layout={{ height: 170 }} style={{ background: pal.ph, cornerRadius: 18 }}>
              {cfg ? <RemoteImage url={assetUrl(cfg.heroBanner.imageUrl)} layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} style={{ cornerRadius: 18 }} /> : null}
              {cfg ? (
                <View layout={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, gap: 2 }} style={{ background: "rgba(15,23,42,0.6)", cornerRadius: 18 }}>
                  <Text fontSize={20} fontWeight="bold" color="#ffffff" numberOfLines={1}>{cfg.heroBanner.title}</Text>
                  <Text fontSize={13} color="#e2e8f0" numberOfLines={2}>{cfg.heroBanner.subtitle}</Text>
                </View>
              ) : null}
            </View>
            <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {cats.map((c) => {
                const on = c === category;
                return (
                  <TapButton key={c} id={`cat-chip-${c.toLowerCase()}`} onPress={() => setCategory(c)} layout={{ paddingHorizontal: 14, paddingVertical: 7 }} style={{ background: on ? pal.accent : pal.card, cornerRadius: 16 }}>
                    <Text fontSize={13} fontWeight="bold" color={on ? pal.accentText : pal.text}>{c}</Text>
                  </TapButton>
                );
              })}
            </View>
            {topPad > 0 ? <View layout={{ height: topPad - GAP }} /> : null}
            {rows.slice(first, last).map((r) => (
              <GridRow key={r[0].id} r={r} cols={cols} pal={pal} h={rowH} onOpen={openPdp} onAdd={addToCart} />
            ))}
            {botPad > 0 ? <View layout={{ height: botPad - GAP }} /> : null}
            {error ? <Text fontSize={13} color={pal.bad}>{error}</Text> : null}
            {!loading && !error && items.length === 0 ? <Text fontSize={14} color={pal.sub}>No products found.</Text> : null}
            {hasMore ? (
              <TapButton id="btn-load-more" onPress={() => loadPage(false)} layout={{ height: 44, justifyContent: "center", alignItems: "center" }} style={{ background: pal.card, cornerRadius: 12 }}>
                <Text fontSize={14} fontWeight="bold" color={pal.accent}>{loading ? "Loading…" : "Load more"}</Text>
              </TapButton>
            ) : items.length ? <Text fontSize={12} color={pal.sub}>{`All ${items.length} products loaded`}</Text> : null}
          </ScrollViewContent>
        </ScrollView>
      </View>
      {pdp ? <PDP base={pdp} pal={pal} onBack={closePdp} onAdd={addToCart} /> : null}
      {cartOpen ? <CartDrawer lines={cart} cfg={cfg} pal={pal} setQty={setQty} onClose={closeCart} onCheckedOut={clearCart} /> : null}
    </View>
  );
}
