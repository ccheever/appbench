import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TextInput, ScrollView, ScrollViewContent, Image, TapGestureRecognizer, useSafeAreaInsets, useColorScheme } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";

const FIXTURE_BASE_URL = "http://127.0.0.1:4747";
const NONCE = "ios-nitroui";
const H = { "X-AppBench-Run-Nonce": NONCE } as any;

function TapButton({ onPress, children, style, layout, testId }: any) {
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => onPressRef.current();
    return [tap];
  }, []);
  return <View layout={layout} style={style} gestureRecognizers={recognizers} testId={testId}>{children}</View>;
}

function fmt(c: number) {
  return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function bmp(id: string, view: string, size: number) {
  return `${FIXTURE_BASE_URL}/assets/product/${id}/${view}.bmp?size=${size}&nonce=${NONCE}`;
}

function useBmp(url: string) {
  return useMemo(() => new ImageLoader(async () => {
    const res: any = await fetch(url, { headers: H });
    return await res.arrayBuffer();
  }), [url]);
}

function CardImage({ id }: { id: string }) {
  const loader = useBmp(bmp(id, "main", 256));
  return (
    <View layout={{ width: 160, height: 160 }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
      <Image image={loader} resizeMode="cover" layout={{ width: 160, height: 160 }} />
    </View>
  );
}

function GalleryImage({ id, view }: { id: string; view: string }) {
  const loader = useBmp(bmp(id, view, 512));
  return <Image image={loader} resizeMode="cover" layout={{ width: 340, height: 260 }} />;
}

const SORTS = ["Featured", "Price: Low-High", "Price: High-Low", "Rating"];
function sortParam(s: string) {
  if (s === "Price: Low-High") return "price_asc";
  if (s === "Price: High-Low") return "price_desc";
  if (s === "Rating") return "rating";
  return "";
}

export function App() {
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme();
  const dark = scheme === "dark";
  const bg = dark ? "#0f172a" : "#f8fafc";
  const cardBg = dark ? "#1e293b" : "#ffffff";
  const fg = dark ? "#f1f5f9" : "#0f172a";
  const sub = dark ? "#94a3b8" : "#64748b";

  const [config, setConfig] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(500);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Featured");
  const [screen, setScreen] = useState<"store" | "pdp">("store");
  const [pdpId, setPdpId] = useState<string | null>(null);
  const [pdp, setPdp] = useState<any>(null);
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState("");
  const [promoApplied, setPromoApplied] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const cache = useRef<Record<string, any>>({});
  const offsetRef = useRef(0);
  const loadingRef = useRef(false);
  const catRef = useRef(category);
  catRef.current = category;
  const queryRef = useRef(query);
  queryRef.current = query;
  const sortRef = useRef(sort);
  sortRef.current = sort;

  const cats = config?.categories ?? ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];

  async function fetchPage(offset: number, reset: boolean) {
    if (loadingRef.current) return;
    loadingRef.current = true; setLoading(true);
    try {
      const c = catRef.current;
      const q = queryRef.current;
      const s = sortRef.current;
      const cat = c === "All" ? "" : `&category=${encodeURIComponent(c)}`;
      const qq = q ? `&q=${encodeURIComponent(q)}` : "";
      const ss = sortParam(s) ? `&sort=${sortParam(s)}` : "";
      const url = `${FIXTURE_BASE_URL}/api/v1/evercart/products?offset=${offset}&limit=40${cat}${qq}${ss}`;
      const r: any = await fetch(url, { headers: H });
      const j = await r.json();
      j.items.forEach((p: any) => { cache.current[p.id] = p; });
      setTotal(j.total ?? 500);
      setHasMore(!!j.hasMore);
      offsetRef.current = offset + j.items.length;
      if (reset) setItems(j.items);
      else setItems(prev => [...prev, ...j.items.filter((p: any) => !prev.some(x => x.id === p.id))]);
    } catch (e) { console.error(e); }
    loadingRef.current = false; setLoading(false);
  }

  useEffect(() => {
    (async () => {
      try {
        const r: any = await fetch(`${FIXTURE_BASE_URL}/api/v1/evercart/config`, { headers: H });
        const j = await r.json();
        setConfig(j);
      } catch (e) { console.error(e); }
    })();
    fetchPage(0, true);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { offsetRef.current = 0; fetchPage(0, true); }, 450);
    return () => clearTimeout(t);
  }, [category, query, sort]);

  useEffect(() => {
    if (!pdpId) return;
    const cached = cache.current[pdpId];
    if (cached) setPdp(cached);
    (async () => {
      try {
        const r: any = await fetch(`${FIXTURE_BASE_URL}/api/v1/evercart/products/${pdpId}`, { headers: H });
        const j = await r.json();
        const p = j.id ? j : j.item ?? cached;
        if (p) { cache.current[pdpId] = p; setPdp(p); }
      } catch (e) { console.error(e); }
    })();
    setGalleryIdx(0); setPdpQty(1);
  }, [pdpId]);

  function openPdp(id: string) { setPdpId(id); setScreen("pdp"); }
  function addToCart(id: string, qty: number) {
    setCart(prev => ({ ...prev, [id]: (prev[id] ?? 0) + qty }));
  }
  const cartCount = Object.values(cart).reduce((a, b) => a + b, 0);
  const cartLines = Object.entries(cart).map(([id, q]) => ({ p: cache.current[id], qty: q })).filter(x => x.p);
  const subtotal = cartLines.reduce((a, l) => a + l.p.priceCents * l.qty, 0);
  const discount = promoApplied ? Math.round(subtotal * (config?.discountPct ?? 15) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0.0825));
  const grand = subtotal - discount + tax;

  async function checkout() {
    setCheckingOut(true);
    try {
      const r: any = await fetch(`${FIXTURE_BASE_URL}/api/v1/evercart/checkout`, {
        method: "POST", headers: { "Content-Type": "application/json", ...H },
        body: JSON.stringify({ items: Object.entries(cart).map(([productId, quantity]) => ({ productId, quantity })), promoCode: promoApplied ? promo : "" })
      });
      const j = await r.json();
      setOrderId(j.orderId);
    } catch (e) { console.error(e); }
    setCheckingOut(false);
  }

  const heroUrl = config ? (config.heroBanner?.imageUrl?.startsWith("http") ? config.heroBanner.imageUrl : `${FIXTURE_BASE_URL}${config.heroBanner?.imageUrl ?? "/assets/product/prod_0001/main.bmp"}?size=512&nonce=${NONCE}`) : `${FIXTURE_BASE_URL}/assets/product/prod_0001/main.bmp?size=512&nonce=${NONCE}`;
  const heroImg = useBmp(heroUrl);
  const shared = { cardBg, fg, sub, cart, setCart, cartLines, promo, setPromo, promoApplied, setPromoApplied, config, subtotal, discount, tax, grand, checkout, checkingOut, orderId, setCartOpen };

  if (screen === "pdp") {
    const views = ["main", "angle-2", "angle-3"];
    return (
      <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: bg }} testId="screen-pdp">
        <View layout={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 8 }} style={{ background: cardBg }}>
          <TapButton testId="btn-pdp-back" onPress={() => setScreen("store")} layout={{ paddingHorizontal: 12, paddingVertical: 8 }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
            <Text fontSize={14} fontWeight="bold" color="#0f172a">Back</Text>
          </TapButton>
          <Text fontSize={16} fontWeight="bold" color={fg} numberOfLines={1}>Details</Text>
        </View>
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ padding: 16, gap: 12 }}>
            {pdp ? (
              <>
                <GalleryImage key={galleryIdx} id={pdp.id} view={views[galleryIdx]} />
                <View layout={{ flexDirection: "row", gap: 8 }}>
                  {views.map((v, i) => (
                    <TapButton key={i} testId={`pdp-thumb-${i}`} onPress={() => setGalleryIdx(i)} layout={{ width: 64, height: 64, justifyContent: "center", alignItems: "center" }} style={{ background: galleryIdx === i ? "#2563eb" : "#e2e8f0", cornerRadius: 8 }}>
                      <Text fontSize={12} fontWeight="bold" color={galleryIdx === i ? "#ffffff" : "#0f172a"}>{String(i + 1)}</Text>
                    </TapButton>
                  ))}
                </View>
                <Text fontSize={20} fontWeight="bold" color={fg}>{String(pdp.title)}</Text>
                <Text fontSize={12} color={sub}>{String(pdp.sku ?? pdp.id)}</Text>
                <Text fontSize={22} fontWeight="bold" color="#16a34a">{fmt(pdp.priceCents)}</Text>
                <Text fontSize={13} fontWeight="bold" color={pdp.inStock ? "#16a34a" : "#dc2626"}>{pdp.inStock ? "In Stock" : "Out of Stock"}</Text>
                <Text fontSize={13} color={sub}>{String(pdp.description ?? pdp.summary ?? "")}</Text>
                {(pdp.specs ?? []).map((s: any, i: number) => (
                  <View key={i} layout={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 4 }}>
                    <Text fontSize={13} color={sub}>{String(s.label)}</Text>
                    <Text fontSize={13} fontWeight="bold" color={fg}>{String(s.value)}</Text>
                  </View>
                ))}
                <View layout={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <TapButton testId="pdp-qty-dec" onPress={() => setPdpQty(q => Math.max(1, q - 1))} layout={{ width: 40, height: 40, justifyContent: "center", alignItems: "center" }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
                    <Text fontSize={18} fontWeight="bold" color="#0f172a">-</Text>
                  </TapButton>
                  <Text fontSize={16} fontWeight="bold" color={fg} testId="pdp-qty-value">{String(pdpQty)}</Text>
                  <TapButton testId="pdp-qty-inc" onPress={() => setPdpQty(q => q + 1)} layout={{ width: 40, height: 40, justifyContent: "center", alignItems: "center" }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
                    <Text fontSize={18} fontWeight="bold" color="#0f172a">+</Text>
                  </TapButton>
                </View>
                <TapButton testId="btn-pdp-add-cart" onPress={() => addToCart(pdp.id, pdpQty)} layout={{ paddingVertical: 14, alignItems: "center" }} style={{ background: "#2563eb", cornerRadius: 12 }}>
                  <Text fontSize={16} fontWeight="bold" color="#ffffff">Add to Cart</Text>
                </TapButton>
              </>
            ) : <Text fontSize={14} color={sub}>Loading...</Text>}
            {cartOpen && <CartSheet {...shared} />}
          </ScrollViewContent>
        </ScrollView>
      </View>
    );
  }

  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: bg }} testId="screen-storefront">
      <View layout={{ flexDirection: "row", alignItems: "center", padding: 12, gap: 8 }} style={{ background: cardBg }}>
        <Text fontSize={20} fontWeight="bold" color={fg}>EverCart</Text>
        <View layout={{ flex: 1 }}>
          <TextInput testId="input-search" value={query} onChangeText={setQuery} placeholder="Search products" layout={{ paddingHorizontal: 10, paddingVertical: 8 }} style={{ background: dark ? "#0f172a" : "#f1f5f9", cornerRadius: 8 }} />
        </View>
        <TapButton testId="btn-open-cart" onPress={() => setCartOpen(true)} layout={{ width: 44, height: 40, justifyContent: "center", alignItems: "center" }} style={{ background: "#2563eb", cornerRadius: 10 }}>
          <Text fontSize={18} color="#ffffff">Cart</Text>
        </TapButton>
        <View layout={{ width: 30, height: 24, justifyContent: "center", alignItems: "center" }} style={{ background: "#dc2626", cornerRadius: 12 }} testId="cart-badge">
          <Text fontSize={12} fontWeight="bold" color="#ffffff">{String(cartCount)}</Text>
        </View>
      </View>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ padding: 12, gap: 12 }}>
          <View layout={{ padding: 14, gap: 6 }} style={{ background: "#1e3a8a", cornerRadius: 14 }} testId="hero-banner">
            <Text fontSize={20} fontWeight="bold" color="#ffffff">{String(config?.heroBanner?.title ?? "Winter Collection")}</Text>
            <Text fontSize={13} color="#bfdbfe">{String(config?.heroBanner?.subtitle ?? "Up to 15% off")}</Text>
            <Image image={heroImg} resizeMode="cover" layout={{ width: 340, height: 140 }} />
          </View>
          <TapButton testId="select-sort" onPress={() => { const i = SORTS.indexOf(sort); setSort(SORTS[(i + 1) % SORTS.length]); }} layout={{ paddingHorizontal: 12, paddingVertical: 8, alignSelf: "flex-start" }} style={{ background: cardBg, cornerRadius: 8 }}>
            <Text fontSize={13} fontWeight="bold" color={fg}>Sort: {sort}</Text>
          </TapButton>
          <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {cats.map((c: string) => {
              const active = category === c;
              return (
                <TapButton key={c} testId={`cat-chip-${c.toLowerCase()}`} onPress={() => { setCategory(c); offsetRef.current = 0; }} layout={{ paddingHorizontal: 14, paddingVertical: 8 }} style={{ background: active ? "#2563eb" : cardBg, cornerRadius: 16 }}>
                  <Text fontSize={13} fontWeight="bold" color={active ? "#ffffff" : fg}>{c}</Text>
                </TapButton>
              );
            })}
          </View>
          <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }} testId="product-grid">
            {items.map(p => (
              <View key={p.id} layout={{ width: 176, padding: 8, gap: 6 }} style={{ background: cardBg, cornerRadius: 12 }} testId={`product-card-${p.id}`}>
                <TapButton onPress={() => openPdp(p.id)} layout={{ gap: 6 }}>
                  <CardImage id={p.id} />
                  {p.badge ? (
                    <View layout={{ alignSelf: "flex-start", paddingHorizontal: 6, paddingVertical: 2 }} style={{ background: "#fef08a", cornerRadius: 6 }}>
                      <Text fontSize={10} fontWeight="bold" color="#854d0e">{String(p.badge)}</Text>
                    </View>
                  ) : null}
                  <Text fontSize={11} color={sub} numberOfLines={1}>{String(p.brand)}</Text>
                  <Text fontSize={13} fontWeight="bold" color={fg} numberOfLines={2}>{String(p.title)}</Text>
                  <Text fontSize={14} fontWeight="bold" color={fg}>{fmt(p.priceCents)}</Text>
                  <Text fontSize={11} color={sub} numberOfLines={1}>Rating {String(p.rating)} ({String(p.reviewCount)})</Text>
                </TapButton>
                <TapButton testId={`btn-quick-add-${p.id}`} onPress={() => addToCart(p.id, 1)} layout={{ paddingVertical: 8, alignItems: "center" }} style={{ background: "#2563eb", cornerRadius: 8 }}>
                  <Text fontSize={13} fontWeight="bold" color="#ffffff">Add</Text>
                </TapButton>
              </View>
            ))}
          </View>
          {hasMore && (
            <TapButton onPress={() => fetchPage(offsetRef.current, false)} layout={{ paddingVertical: 12, alignItems: "center" }} style={{ background: cardBg, cornerRadius: 10 }}>
              <Text fontSize={14} fontWeight="bold" color={fg}>{loading ? "Loading..." : `Load More (${items.length}/${total})`}</Text>
            </TapButton>
          )}
          {cartOpen && <CartSheet {...shared} />}
          <View layout={{ height: 40 }} />
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}

function CartSheet(p: any) {
  const { cartLines, promo, setPromo, promoApplied, setPromoApplied, config, subtotal, discount, tax, grand, checkout, checkingOut, orderId, cart, setCart, setCartOpen, cardBg, fg, sub } = p;
  const count = Object.values(cart).reduce((a: number, b: any) => a + (b as number), 0);
  return (
    <View layout={{ padding: 16, gap: 10 }} style={{ background: cardBg, cornerRadius: 16 }} testId="drawer-cart">
      <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Text fontSize={18} fontWeight="bold" color={fg}>Cart ({String(count)})</Text>
        <TapButton onPress={() => setCartOpen(false)} layout={{ paddingHorizontal: 12, paddingVertical: 6 }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
          <Text fontSize={13} fontWeight="bold" color="#0f172a">Close</Text>
        </TapButton>
      </View>
      {cartLines.length === 0 && <Text fontSize={14} color={sub}>Cart is empty.</Text>}
      {cartLines.map((l: any) => (
        <View key={l.p.id} layout={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <View layout={{ flex: 1, gap: 2 }}>
            <Text fontSize={13} fontWeight="bold" color={fg} numberOfLines={1}>{String(l.p.title)}</Text>
            <Text fontSize={12} color={sub}>{fmt(l.p.priceCents)} x {String(l.qty)}</Text>
          </View>
          <TapButton onPress={() => setCart((c: any) => ({ ...c, [l.p.id]: Math.max(0, c[l.p.id] - 1) }))} layout={{ width: 30, height: 30, justifyContent: "center", alignItems: "center" }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
            <Text fontSize={15} fontWeight="bold" color="#0f172a">-</Text>
          </TapButton>
          <Text fontSize={13} fontWeight="bold" color={fg}>{String(l.qty)}</Text>
          <TapButton onPress={() => setCart((c: any) => ({ ...c, [l.p.id]: c[l.p.id] + 1 }))} layout={{ width: 30, height: 30, justifyContent: "center", alignItems: "center" }} style={{ background: "#e2e8f0", cornerRadius: 8 }}>
            <Text fontSize={15} fontWeight="bold" color="#0f172a">+</Text>
          </TapButton>
          <TapButton onPress={() => setCart((c: any) => { const n = { ...c }; delete n[l.p.id]; return n; })} layout={{ paddingHorizontal: 8, paddingVertical: 6 }} style={{ background: "#fee2e2", cornerRadius: 8 }}>
            <Text fontSize={12} fontWeight="bold" color="#dc2626">x</Text>
          </TapButton>
        </View>
      ))}
      <View layout={{ flexDirection: "row", gap: 8 }}>
        <View layout={{ flex: 1 }}>
          <TextInput testId="input-promo" value={promo} onChangeText={setPromo} placeholder={String(config?.discountCode ?? "WINTER15")} layout={{ paddingHorizontal: 10, paddingVertical: 8 }} style={{ background: "#f1f5f9", cornerRadius: 8 }} />
        </View>
        <TapButton testId="btn-apply-promo" onPress={() => { if (promo.trim().toUpperCase() === String(config?.discountCode ?? "WINTER15").toUpperCase()) setPromoApplied(true); }} layout={{ paddingHorizontal: 16, justifyContent: "center" }} style={{ background: "#16a34a", cornerRadius: 8 }}>
          <Text fontSize={14} fontWeight="bold" color="#ffffff">Apply</Text>
        </TapButton>
      </View>
      {promoApplied && <Text fontSize={12} fontWeight="bold" color="#16a34a">Promo applied</Text>}
      <Text fontSize={13} color={sub}>Subtotal: {fmt(subtotal)}</Text>
      {promoApplied && <Text fontSize={13} color="#16a34a">Discount: -{fmt(discount)}</Text>}
      <Text fontSize={13} color={sub}>Tax: {fmt(tax)}</Text>
      <View testId="cart-total">
        <Text fontSize={18} fontWeight="bold" color={fg}>Total: {fmt(grand)}</Text>
      </View>
      <TapButton testId="btn-checkout" onPress={checkout} layout={{ paddingVertical: 14, alignItems: "center" }} style={{ background: "#2563eb", cornerRadius: 12 }}>
        <Text fontSize={16} fontWeight="bold" color="#ffffff">{checkingOut ? "Placing order..." : "Checkout"}</Text>
      </TapButton>
      {orderId && (
        <View testId="order-confirmation-id">
          <Text fontSize={14} fontWeight="bold" color="#16a34a">Order {String(orderId)} confirmed!</Text>
        </View>
      )}
    </View>
  );
}
