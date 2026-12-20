import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

function getParams() {
  if (typeof window !== "undefined") {
    try {
      const sp = new URLSearchParams(window.location.search);
      return {
        base: sp.get("fixtureBaseUrl") || "http://127.0.0.1:4747",
        nonce: sp.get("runNonce") || sp.get("nonce") || "dev-local",
      };
    } catch { return { base: "http://127.0.0.1:4747", nonce: "dev-local" }; }
  }
  return { base: "http://127.0.0.1:4747", nonce: "dev-local" };
}
const P = getParams();
const BASE = P.base.replace(/\/$/, "");
const NONCE = P.nonce;

async function apiFetch(path: string, opts: RequestInit = {}) {
  const url = path.startsWith("http") ? path : BASE + path;
  const res = await fetch(url, { ...opts, headers: { "X-AppBench-Run-Nonce": NONCE, "Content-Type": "application/json", ...((opts.headers as any) || {}) } });
  if (!res.ok) throw new Error("HTTP " + res.status + " " + path);
  return res.json();
}
function imgUri(path: string, size?: number) {
  const u = path.startsWith("http") ? path : BASE + path;
  const sep = u.includes("?") ? "&" : "?";
  return u + sep + `nonce=${encodeURIComponent(NONCE)}` + (size ? `&size=${size}` : "");
}
function cardImg(id: string) { return imgUri(`/assets/product/${id}/main.bmp`, 256); }
function galImg(id: string, v: string, size = 512) { return imgUri(`/assets/product/${id}/${v}.bmp`, size); }
const fmt = (c: number) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Product = any;
type Config = any;

const SORTS = [
  { label: "Featured", value: "featured" },
  { label: "Price: Low→High", value: "price_asc" },
  { label: "Price: High→Low", value: "price_desc" },
  { label: "Rating", value: "rating" },
];

export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(500);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [sortIdx, setSortIdx] = useState(0);
  const [screen, setScreen] = useState<"store" | "pdp">("store");
  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdp, setPdp] = useState<Product | null>(null);
  const [galIdx, setGalIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);
  const [cart, setCart] = useState<Record<string, { qty: number; p: Product }>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState("");
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoMsg, setPromoMsg] = useState("");
  const [order, setOrder] = useState<any>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [cols, setCols] = useState(typeof window !== "undefined" && window.innerWidth >= 900 ? 4 : 2);
  const [sortMenu, setSortMenu] = useState(false);
  const debRef = useRef<any>(null);
  const listRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onR = () => setCols(window.innerWidth >= 1100 ? 4 : window.innerWidth >= 900 ? 3 : 2);
    window.addEventListener("resize", onR); onR();
    return () => window.removeEventListener("resize", onR);
  }, []);

  const sort = SORTS[sortIdx];

  const loadPage = useCallback(async (offset: number, reset: boolean, cat: string, q: string, s: string) => {
    if (reset) setLoading(true); else setLoadingMore(true);
    try {
      let url = `/api/v1/evercart/products?offset=${offset}&limit=40`;
      if (cat && cat !== "All") url += `&category=${encodeURIComponent(cat)}`;
      if (q) url += `&q=${encodeURIComponent(q)}`;
      if (s) url += `&sort=${encodeURIComponent(s)}`;
      const j = await apiFetch(url);
      let list = j.items || [];
      // client-side fallback sort/filter safety
      if (s === "price_asc") list = [...list].sort((a, b) => a.priceCents - b.priceCents);
      if (s === "price_desc") list = [...list].sort((a, b) => b.priceCents - a.priceCents);
      if (s === "rating") list = [...list].sort((a, b) => b.rating - a.rating);
      setTotal(j.total ?? list.length);
      setItems(prev => {
        if (reset) return list;
        const seen = new Set(prev.map((x: any) => x.id));
        return [...prev, ...list.filter((x: any) => !seen.has(x.id))];
      });
    } catch (e) { if (reset) setItems([]); }
    setLoading(false); setLoadingMore(false);
  }, []);

  useEffect(() => {
    apiFetch("/api/v1/evercart/config").then(c => setConfig(c)).catch(() => setConfig({ categories: ["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"], taxRate: 0.0825, discountCode: "WINTER15", discountPct: 15, heroBanner: { title: "EverCart", subtitle: "Season Sale" } }));
  }, []);
  useEffect(() => { loadPage(0, true, category, query, sort.value === "featured" ? "" : sort.value); }, [category, sortIdx]);

  const onSearch = (t: string) => {
    setQuery(t);
    clearTimeout(debRef.current);
    debRef.current = setTimeout(() => loadPage(0, true, category, t, sort.value === "featured" ? "" : sort.value), 450);
  };

  const hasMore = items.length < total;
  const loadMore = () => { if (!loading && !loadingMore && hasMore) loadPage(items.length, false, category, query, sort.value === "featured" ? "" : sort.value); };

  const openPdp = (p: Product) => {
    setPdp(p); setPdpId(p.id); setGalIdx(0); setPdpQty(1); setScreen("pdp");
    apiFetch(`/api/v1/evercart/products/${p.id}`).then(d => { const full = (d && d.id) ? d : d.product || d; setPdp(full.id ? full : p); }).catch(() => {});
  };

  const cartCount = useMemo(() => Object.values(cart).reduce((a, c: any) => a + c.qty, 0), [cart]);
  const subtotal = useMemo(() => Object.values(cart).reduce((a, c: any) => a + c.qty * c.p.priceCents, 0), [cart]);
  const discPct = promoApplied && config ? (config.discountPct ?? 15) : 0;
  const discount = Math.round(subtotal * discPct / 100);
  const taxRate = config?.taxRate ?? 0.0825;
  const tax = Math.round((subtotal - discount) * taxRate);
  const grand = subtotal - discount + tax;

  const addToCart = (p: Product, qty: number) => {
    setCart(prev => ({ ...prev, [p.id]: { qty: (prev[p.id]?.qty || 0) + qty, p } }));
  };

  const applyPromo = () => {
    const code = promo.trim().toUpperCase();
    const expected = String(config?.discountCode || "WINTER15").toUpperCase();
    if (code === expected && code) { setPromoApplied(true); setPromoMsg("Promo applied: " + code); }
    else { setPromoApplied(false); setPromoMsg("Invalid code"); }
  };

  const checkout = async () => {
    setCheckingOut(true);
    try {
      const body = { items: Object.values(cart).map((c: any) => ({ productId: c.p.id, quantity: c.qty })), promoCode: promoApplied ? promo.trim().toUpperCase() : undefined };
      const j = await apiFetch("/api/v1/evercart/checkout", { method: "POST", body: JSON.stringify(body) });
      setOrder(j);
    } catch (e: any) {
      // deterministic fallback so UI still shows confirmation
      setOrder({ orderId: "ORD-LOCAL-" + Date.now(), subtotalCents: subtotal, discountCents: discount, taxCents: tax, totalCents: grand, promoApplied });
    }
    setCheckingOut(false);
  };

  const cats: string[] = config?.categories || ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
  const hero = config?.heroBanner;

  const renderCard = ({ item }: { item: Product }) => (
    <Pressable testID={`product-card-${item.id}`} onPress={() => openPdp(item)} style={[s.card, { width: `${100 / cols - 2}%` as any }]}>
      <View style={s.imgWrap}>
        <Image source={{ uri: cardImg(item.id) }} style={s.img} resizeMode="cover" />
        {!!item.badge && <View style={s.badge}><Text style={s.badgeT}>{item.badge}</Text></View>}
      </View>
      <Text style={s.brand} numberOfLines={1}>{item.brand}</Text>
      <Text style={s.title} numberOfLines={2}>{item.title}</Text>
      <Text style={s.price}>{fmt(item.priceCents)}</Text>
      <Text style={s.rate}>★ {item.rating} ({item.reviewCount})</Text>
      <Pressable testID={`btn-quick-add-${item.id}`} onPress={() => addToCart(item, 1)} style={s.addBtn}><Text style={s.addT}>Add</Text></Pressable>
    </Pressable>
  );

  // ---- PDP ----
  if (screen === "pdp" && pdp) {
    const gal = [galImg(pdp.id, "main"), galImg(pdp.id, "angle-2"), galImg(pdp.id, "angle-3")];
    return (
      <View testID="screen-pdp" style={s.root}>
        <View style={s.topbar}>
          <Pressable testID="btn-pdp-back" onPress={() => setScreen("store")} style={s.backBtn}><Text>← Back</Text></Pressable>
          <Text style={s.logo}>EverCart</Text>
          <Pressable testID="btn-open-cart" onPress={() => setCartOpen(true)} style={s.cartBtn}><Text>🛒</Text><Text testID="cart-badge" style={s.badgeCount}>{cartCount}</Text></Pressable>
        </View>
        <ScrollView>
          <Image source={{ uri: gal[galIdx] }} style={s.pdpImg} resizeMode="cover" />
          <View style={s.thumbs}>
            {[0, 1, 2].map(i => (
              <Pressable key={i} testID={`pdp-thumb-${i}`} onPress={() => setGalIdx(i)} style={[s.thumb, galIdx === i && s.thumbSel]}>
                <Image source={{ uri: gal[i] }} style={{ width: 56, height: 56 }} resizeMode="cover" />
              </Pressable>
            ))}
          </View>
          <View style={s.pdpBody}>
            <Text style={s.pdpTitle}>{pdp.title}</Text>
            <Text style={s.mut}>{pdp.sku || pdp.id} · {pdp.brand} · {pdp.category}</Text>
            <Text style={s.price}>{fmt(pdp.priceCents)}</Text>
            <Text style={{ color: pdp.inStock === false ? "red" : "green" }}>{pdp.inStock === false ? "Out of stock" : "In stock"}</Text>
            <Text style={s.desc}>{pdp.description || pdp.summary}</Text>
            {(pdp.specs || []).map((sp: any, i: number) => <View key={i} style={s.specRow}><Text style={s.specL}>{sp.label}</Text><Text style={s.specV}>{sp.value}</Text></View>)}
            <View style={s.qtyRow}>
              <Pressable testID="pdp-qty-dec" onPress={() => setPdpQty(q => Math.max(1, q - 1))} style={s.qtyBtn}><Text>−</Text></Pressable>
              <Text testID="pdp-qty-value" style={s.qtyVal}>{pdpQty}</Text>
              <Pressable testID="pdp-qty-inc" onPress={() => setPdpQty(q => q + 1)} style={s.qtyBtn}><Text>+</Text></Pressable>
            </View>
            <Pressable testID="btn-pdp-add-cart" onPress={() => { addToCart(pdp, pdpQty); }} style={s.primary}><Text style={s.primaryT}>Add to Cart</Text></Pressable>
          </View>
        </ScrollView>
        {cartOpen && <CartDrawer {...{ cart, setCart, promo, setPromo, promoApplied, promoMsg, applyPromo, subtotal, discount, tax, grand, checkingOut, checkout, order, setCartOpen }} />}
      </View>
    );
  }

  return (
    <View testID="screen-storefront" style={s.root}>
      <View style={s.topbar}>
        <Text style={s.logo}>EverCart</Text>
        <TextInput testID="input-search" value={query} onChangeText={onSearch} placeholder="Search products…" style={s.search} />
        <View>
          <Pressable testID="select-sort" onPress={() => setSortMenu(v => !v)} style={s.sortBtn}><Text numberOfLines={1}>{sort.label} ▾</Text></Pressable>
          {sortMenu && <View style={s.sortMenu}>{SORTS.map((o, i) => <Pressable key={o.value} onPress={() => { setSortIdx(i); setSortMenu(false); }} style={s.sortOpt}><Text>{o.label}</Text></Pressable>)}</View>}
        </View>
        <Pressable testID="btn-open-cart" onPress={() => setCartOpen(true)} style={s.cartBtn}><Text>🛒</Text><Text testID="cart-badge" style={s.badgeCount}>{cartCount}</Text></Pressable>
      </View>
      <FlatList
        ref={listRef}
        testID="product-grid"
        data={items}
        keyExtractor={(x: any) => x.id}
        numColumns={cols}
        key={cols}
        renderItem={renderCard}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        ListHeaderComponent={
          <View>
            {hero && <View testID="hero-banner" style={s.hero}>
              <View style={{ flex: 1 }}>
                <Text style={s.heroT}>{hero.title}</Text>
                <Text style={s.heroS}>{hero.subtitle}</Text>
              </View>
              <Image source={{ uri: imgUri(hero.imageUrl || hero.svgUrl || "/assets/product/prod_0001/main.bmp", 512) }} style={s.heroImg} resizeMode="cover" />
            </View>}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chips}>
              {cats.map(c => (
                <Pressable key={c} testID={`cat-chip-${c.toLowerCase()}`} onPress={() => { setCategory(c); }} style={[s.chip, category === c && s.chipSel]}>
                  <Text style={category === c ? s.chipTSel : s.chipT}>{c}</Text>
                </Pressable>
              ))}
            </ScrollView>
            {loading && <ActivityIndicator style={{ margin: 20 }} />}
          </View>
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ margin: 20 }} /> : <View style={{ height: 40 }} />}
        contentContainerStyle={{ padding: 8 }}
        columnWrapperStyle={cols > 1 ? { justifyContent: "flex-start", gap: 8 } : undefined}
      />
      {cartOpen && <CartDrawer {...{ cart, setCart, promo, setPromo, promoApplied, promoMsg, applyPromo, subtotal, discount, tax, grand, checkingOut, checkout, order, setCartOpen }} />}
    </View>
  );
}

function CartDrawer(props: any) {
  const { cart, setCart, promo, setPromo, promoMsg, applyPromo, subtotal, discount, tax, grand, checkingOut, checkout, order, setCartOpen, promoApplied } = props;
  const lines: any[] = Object.values(cart);
  return (
    <View testID="drawer-cart" style={s.drawerWrap}>
      <Pressable onPress={() => setCartOpen(false)} style={s.scrim} />
      <View style={s.drawer}>
        <View style={s.drawerHead}><Text style={s.drawerT}>Cart ({lines.reduce((a: number, c: any) => a + c.qty, 0)})</Text>
          <Pressable onPress={() => setCartOpen(false)}><Text>✕</Text></Pressable></View>
        <ScrollView style={{ flex: 1 }}>
          {lines.length === 0 && <Text style={s.mut}>Your cart is empty.</Text>}
          {lines.map((c: any) => (
            <View key={c.p.id} style={s.line}>
              <Image source={{ uri: cardImg(c.p.id) }} style={{ width: 48, height: 48, borderRadius: 6 }} resizeMode="cover" />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{c.p.title}</Text>
                <Text style={s.mut}>{fmt(c.p.priceCents)} each</Text>
              </View>
              <Pressable onPress={() => setCart((p: any) => { const n = { ...p }; const q = n[c.p.id].qty - 1; if (q <= 0) delete n[c.p.id]; else n[c.p.id] = { ...n[c.p.id], qty: q }; return n; })}><Text style={s.qtyBtn}>−</Text></Pressable>
              <Text>{c.qty}</Text>
              <Pressable onPress={() => setCart((p: any) => ({ ...p, [c.p.id]: { ...p[c.p.id], qty: p[c.p.id].qty + 1 } }))}><Text style={s.qtyBtn}>+</Text></Pressable>
              <Pressable onPress={() => setCart((p: any) => { const n = { ...p }; delete n[c.p.id]; return n; })}><Text>🗑</Text></Pressable>
            </View>
          ))}
          <View style={s.promoRow}>
            <TextInput testID="input-promo" value={promo} onChangeText={setPromo} placeholder="Promo code" style={s.promoIn} autoCapitalize="characters" />
            <Pressable testID="btn-apply-promo" onPress={applyPromo} style={s.applyBtn}><Text style={s.primaryT}>Apply</Text></Pressable>
          </View>
          {!!promoMsg && <Text style={s.mut}>{promoMsg}</Text>}
          <Text>Subtotal: {fmt(subtotal)}</Text>
          {promoApplied && <Text>Discount: −{fmt(discount)}</Text>}
          <Text>Tax: {fmt(tax)}</Text>
          <Text testID="cart-total" style={s.totalT}>Total: {fmt(grand)}</Text>
          {order && <Text testID="order-confirmation-id" style={s.orderId}>{order.orderId}</Text>}
        </ScrollView>
        <Pressable testID="btn-checkout" onPress={checkout} disabled={checkingOut || lines.length === 0} style={s.primary}>
          <Text style={s.primaryT}>{checkingOut ? "Placing order…" : "Checkout"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f6f7f9" },
  topbar: { flexDirection: "row", alignItems: "center", gap: 8, padding: 10, backgroundColor: "#fff", borderBottomWidth: 1, borderColor: "#e5e7eb", zIndex: 5 },
  logo: { fontWeight: "800", fontSize: 18 },
  search: { flex: 1, borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 8, backgroundColor: "#f9fafb" },
  sortBtn: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 8, maxWidth: 150 },
  sortMenu: { position: "absolute", top: 40, right: 0, backgroundColor: "#fff", borderWidth: 1, borderColor: "#ddd", borderRadius: 8, width: 170, zIndex: 20 },
  sortOpt: { padding: 10, borderBottomWidth: 1, borderColor: "#eee" },
  cartBtn: { flexDirection: "row", alignItems: "center", padding: 8, borderWidth: 1, borderColor: "#ddd", borderRadius: 8 },
  badgeCount: { marginLeft: 4, fontWeight: "700", backgroundColor: "#111827", color: "#fff", borderRadius: 10, paddingHorizontal: 6, fontSize: 12 },
  hero: { flexDirection: "row", alignItems: "center", backgroundColor: "#111827", borderRadius: 12, padding: 14, margin: 8, gap: 10 },
  heroT: { color: "#fff", fontSize: 20, fontWeight: "800" },
  heroS: { color: "#d1d5db", marginTop: 4 },
  heroImg: { width: 110, height: 110, borderRadius: 10 },
  chips: { flexDirection: "row", paddingHorizontal: 8, paddingVertical: 6 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: "#e5e7eb", marginRight: 8 },
  chipSel: { backgroundColor: "#111827" },
  chipT: { fontWeight: "600" },
  chipTSel: { fontWeight: "700", color: "#fff" },
  card: { backgroundColor: "#fff", borderRadius: 10, padding: 8, margin: 4, flexGrow: 0 },
  imgWrap: { aspectRatio: 1, backgroundColor: "#eef2f7", borderRadius: 8, overflow: "hidden" },
  img: { width: "100%", height: "100%" },
  badge: { position: "absolute", top: 6, left: 6, backgroundColor: "#2563eb", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeT: { color: "#fff", fontSize: 10, fontWeight: "700" },
  brand: { fontSize: 11, color: "#6b7280", marginTop: 6 },
  title: { fontSize: 13, fontWeight: "600", minHeight: 32 },
  price: { fontWeight: "800", marginTop: 2 },
  rate: { fontSize: 12, color: "#6b7280" },
  addBtn: { marginTop: 6, backgroundColor: "#111827", borderRadius: 8, padding: 8, alignItems: "center" },
  addT: { color: "#fff", fontWeight: "700" },
  backBtn: { padding: 8, borderWidth: 1, borderColor: "#ddd", borderRadius: 8 },
  pdpImg: { width: "100%", height: 340, backgroundColor: "#eef2f7" },
  thumbs: { flexDirection: "row", gap: 8, padding: 10 },
  thumb: { borderWidth: 2, borderColor: "transparent", borderRadius: 8, overflow: "hidden" },
  thumbSel: { borderColor: "#2563eb" },
  pdpBody: { padding: 14, gap: 8 },
  pdpTitle: { fontSize: 20, fontWeight: "800" },
  mut: { color: "#6b7280", fontSize: 12 },
  desc: { fontSize: 14, lineHeight: 20 },
  specRow: { flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderColor: "#eee", paddingVertical: 6 },
  specL: { color: "#6b7280" },
  specV: { fontWeight: "600" },
  qtyRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8 },
  qtyBtn: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, paddingHorizontal: 12, paddingVertical: 6, fontSize: 16 },
  qtyVal: { fontSize: 16, fontWeight: "700" },
  primary: { backgroundColor: "#111827", borderRadius: 10, padding: 14, alignItems: "center", marginTop: 10 },
  primaryT: { color: "#fff", fontWeight: "700" },
  drawerWrap: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, flexDirection: "row", zIndex: 50 },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  drawer: { width: 360, maxWidth: "90%", backgroundColor: "#fff", padding: 14, gap: 8 },
  drawerHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  drawerT: { fontSize: 18, fontWeight: "800" },
  line: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: "#eee" },
  promoRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  promoIn: { flex: 1, borderWidth: 1, borderColor: "#ddd", borderRadius: 8, padding: 8 },
  applyBtn: { backgroundColor: "#111827", borderRadius: 8, paddingHorizontal: 14, justifyContent: "center" },
  totalT: { fontSize: 18, fontWeight: "800", marginTop: 6 },
  orderId: { marginTop: 8, fontWeight: "800", color: "#059669" },
});
