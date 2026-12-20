import { mount, signal, effect, View, Text, Image } from "nsh";

const Input: any = "input";
const Select: any = "select";

function getFixture(): { base: string; nonce: string } {
  let base = "http://127.0.0.1:4747";
  let nonce = "test-nonce";
  try {
    const s: any = (globalThis as any).location?.search || "";
    if (s && typeof s === "string" && s.includes("fixtureBaseUrl")) {
      const p = new URLSearchParams(s);
      const fb = p.get("fixtureBaseUrl");
      const rn = p.get("runNonce");
      if (fb) base = decodeURIComponent(fb);
      if (rn) nonce = rn;
    }
  } catch {}
  try {
    const g: any = globalThis as any;
    if (g.APPBENCH_FIXTURE_BASE_URL) base = g.APPBENCH_FIXTURE_BASE_URL;
    if (g.APPBENCH_RUN_NONCE) nonce = g.APPBENCH_RUN_NONCE;
  } catch {}
  return { base: base.replace(/\/$/, ""), nonce };
}
const FX = getFixture();
const BASE = FX.base;
const NONCE = FX.nonce;

function headers(): any {
  return { "X-AppBench-Run-Nonce": NONCE, "Content-Type": "application/json" };
}
async function apiGet(path: string): Promise<any> {
  const r = await fetch(BASE + path, { headers: headers() });
  return r.json();
}
function money(cents: number): string {
  const v = cents / 100;
  return "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function imgMain(id: string, size: number): string {
  return `${BASE}/assets/product/${id}/main.bmp?size=${size}&nonce=${encodeURIComponent(NONCE)}`;
}
function imgAngle(id: string, name: string, size: number): string {
  return `${BASE}/assets/product/${id}/${name}.bmp?size=${size}&nonce=${encodeURIComponent(NONCE)}`;
}
function heroUrl(u: string): string {
  if (!u) return "";
  if (u.startsWith("http")) return u;
  const sep = u.includes("?") ? "&" : "?";
  return BASE + u + `${sep}size=512&nonce=${encodeURIComponent(NONCE)}`;
}

const SORTS = [
  { label: "Featured", val: "" },
  { label: "Price: Low→High", val: "price_asc" },
  { label: "Price: High→Low", val: "price_desc" },
  { label: "Rating", val: "rating" },
];

function App() {
  const config: any = signal<any>(null);
  const items: any = signal<any[]>([]);
  const total: any = signal(0);
  const hasMore: any = signal(true);
  const loading: any = signal(false);
  const category: any = signal("All");
  const query: any = signal("");
  const sortIdx: any = signal(0);
  const screen: any = signal("storefront");
  const selId: any = signal("");
  const pdp: any = signal<any>(null);
  const galIdx: any = signal(0);
  const qty: any = signal(1);
  const cart: any = signal<any[]>([]);
  const cartOpen: any = signal(false);
  const promo: any = signal("");
  const promoOk: any = signal(false);
  const promoMsg: any = signal("");
  const orderId: any = signal("");
  const placing: any = signal(false);
  const searchTmp: any = signal("");
  let offset = 0;
  let reqSeq = 0;

  async function loadConfig() {
    try {
      const c = await apiGet("/api/v1/evercart/config");
      config.set(c);
    } catch {}
  }
  function sortVal() { return SORTS[sortIdx()].val; }

  async function loadPage(reset: boolean) {
    if (loading()) return;
    loading.set(true);
    const my = ++reqSeq;
    try {
      const off = reset ? 0 : offset;
      const cat = category() === "All" ? "" : category();
      const q = `offset=${off}&limit=40${cat ? `&category=${encodeURIComponent(cat)}` : ""}${query() ? `&q=${encodeURIComponent(query())}` : ""}${sortVal() ? `&sort=${encodeURIComponent(sortVal())}` : ""}`;
      const d = await apiGet(`/api/v1/evercart/products?${q}`);
      if (my !== reqSeq) return;
      let list = d.items || [];
      const sv = sortVal();
      if (sv === "price_asc") list = [...list].sort((a, b) => a.priceCents - b.priceCents);
      if (sv === "price_desc") list = [...list].sort((a, b) => b.priceCents - a.priceCents);
      if (sv === "rating") list = [...list].sort((a, b) => b.rating - a.rating);
      if (reset) { items.set(list); offset = list.length; }
      else {
        const seen = new Set(items().map((x: any) => x.id));
        const add = list.filter((x: any) => !seen.has(x.id));
        items.set([...items(), ...add]);
        offset += list.length;
      }
      total.set(d.total ?? offset);
      hasMore.set(d.hasMore ?? false);
      list.slice(0, 8).forEach((p: any) => {
        fetch(imgMain(p.id, 256), { headers: headers() }).catch(() => {});
      });
    } catch {} finally { if (my === reqSeq) loading.set(false); }
  }

  effect(() => { loadConfig(); });
  effect(() => { loadPage(true); });

  let deb: any = null;
  function onSearch(t: string) {
    searchTmp.set(t);
    clearTimeout(deb);
    deb = setTimeout(() => { query.set(t); offset = 0; loadPage(true); }, 350);
  }
  function setCat(c: string) {
    category.set(c); offset = 0; loadPage(true);
  }
  function cycleSort() {
    sortIdx.set((sortIdx() + 1) % SORTS.length);
    offset = 0; loadPage(true);
  }
  function onGridScroll(e: any) {
    const y = e?.contentOffset?.y ?? e?.target?.scrollTop ?? e?.y ?? 0;
    const h = e?.contentSize?.height ?? e?.target?.scrollHeight ?? 4000;
    const vh = e?.layoutHeight ?? e?.target?.clientHeight ?? 700;
    if (y + vh > h - 900 && hasMore() && !loading()) loadPage(false);
  }

  function addToCart(p: any, n: number) {
    const c = [...cart()];
    const f = c.find((x) => x.id === p.id);
    if (f) f.qty += n;
    else c.push({ id: p.id, qty: n, product: p });
    cart.set(c);
  }
  function cartCount(): number { return cart().reduce((a: number, x: any) => a + x.qty, 0); }
  function subtotal(): number { return cart().reduce((a: number, x: any) => a + (x.product?.priceCents || 0) * x.qty, 0); }
  function discount(): number {
    if (!promoOk() || !config()) return 0;
    return Math.round(subtotal() * (config().discountPct || 0) / 100);
  }
  function tax(): number {
    if (!config()) return 0;
    return Math.round((subtotal() - discount()) * (config().taxRate || 0));
  }
  function grandTotal(): number { return subtotal() - discount() + tax(); }

  function openPdp(p: any) {
    selId.set(p.id); pdp.set(p); galIdx.set(0); qty.set(1); screen.set("pdp");
    apiGet(`/api/v1/evercart/products/${p.id}`).then((d: any) => {
      const full = d?.id ? d : d?.item || d;
      if (full && full.id) {
        pdp.set(full);
        items.set(items().map((x: any) => (x.id === full.id ? { ...x, ...full } : x)));
      }
    }).catch(() => {});
    ["main", "angle-2", "angle-3"].forEach((n) => fetch(imgAngle(p.id, n, 512), { headers: headers() }).catch(() => {}));
  }

  function applyPromo() {
    const code = promo().trim().toUpperCase();
    const want = (config()?.discountCode || "WINTER15").toUpperCase();
    if (code === want && code) { promoOk.set(true); promoMsg.set(`Applied ${code} (-${config().discountPct}%)`); }
    else { promoOk.set(false); promoMsg.set("Invalid code"); }
  }
  async function checkout() {
    if (!cart().length || placing()) return;
    placing.set(true);
    try {
      const body = { items: cart().map((x: any) => ({ productId: x.id, quantity: x.qty })), promoCode: promoOk() ? promo().trim().toUpperCase() : "" };
      const r = await fetch(BASE + "/api/v1/evercart/checkout", { method: "POST", headers: headers(), body: JSON.stringify(body) });
      const d = await r.json();
      orderId.set(d.orderId || "");
    } catch {} finally { placing.set(false); }
  }

  const cats = () => config()?.categories || ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
  const gal = () => {
    const id = selId();
    if (!id) return [];
    return [imgAngle(id, "main", 512), imgAngle(id, "angle-2", 512), imgAngle(id, "angle-3", 512)];
  };

  return (
    <View testID="app-root" class="flex-1 bg-background">
      {screen() === "storefront" ? (
        <View testID="screen-storefront" class="flex-1 bg-background">
          <View class="p-3 gap-2 bg-white border-b border-gray-200">
            <View class="flex-row items-center justify-between">
              <Text class="text-xl font-bold text-foreground">EverCart</Text>
              <View testID="btn-open-cart" role="button" onPress={() => cartOpen.set(true)} class="px-3 py-2 rounded-lg bg-black">
                <Text class="text-white font-bold">Cart (<Text testID="cart-badge" class="text-white font-bold">{String(cartCount())}</Text>)</Text>
              </View>
            </View>
            <View class="flex-row gap-2">
              <Input testID="input-search" class="flex-1 px-3 py-2 rounded-lg border border-gray-300 bg-white text-foreground"
                placeholder="Search products..." value={searchTmp()}
                onChange={(e: any) => onSearch(e?.target?.value ?? "")}
                onInput={(e: any) => onSearch(e?.target?.value ?? "")} />
              <View testID="select-sort" role="button" onPress={cycleSort} class="px-3 py-2 rounded-lg border border-gray-300 bg-gray-100">
                <Text class="text-foreground text-xs">{SORTS[sortIdx()].label}</Text>
              </View>
            </View>
            {config() ? (
              <View testID="hero-banner" class="rounded-xl bg-blue-600 p-4 flex-row items-center gap-3">
                <View class="flex-1 gap-1">
                  <Text class="text-white font-bold text-lg">{config().heroBanner?.title || "Featured"}</Text>
                  <Text class="text-white text-xs">{config().heroBanner?.subtitle || ""}</Text>
                </View>
                <Image src={heroUrl(config().heroBanner?.imageUrl || "")} class="w-20 h-20 rounded-lg bg-blue-400" />
              </View>
            ) : null}
            <View class="flex-row gap-2">
              {cats().map((c: string) => (
                <View key={c} testID={`cat-chip-${c.toLowerCase()}`} role="button" onPress={() => setCat(c)}
                  class={category() === c ? "px-3 py-1 rounded-full bg-black" : "px-3 py-1 rounded-full bg-gray-200"}>
                  <Text class={category() === c ? "text-white text-xs font-bold" : "text-foreground text-xs"}>{c}</Text>
                </View>
              ))}
            </View>
          </View>
          <View testID="product-grid" class="flex-1 p-2 overflow-auto" onScroll={onGridScroll}>
            <View class="flex-row flex-wrap gap-2">
              {items().map((p: any) => (
                <View key={p.id} testID={`product-card-${p.id}`} role="button" onPress={() => openPdp(p)} class="w-[48%] rounded-xl bg-white border border-gray-200">
                  <View>
                    <Image src={imgMain(p.id, 256)} class="w-full aspect-square bg-gray-100" />
                    {p.badge ? (
                      <View class="absolute top-1 left-1 px-2 py-0.5 rounded-full bg-amber-400">
                        <Text class="text-[10px] font-bold text-black">{p.badge}</Text>
                      </View>
                    ) : null}
                  </View>
                  <View class="p-2 gap-1">
                    <Text class="text-[10px] text-gray-500">{p.brand}</Text>
                    <Text class="text-xs font-semibold text-foreground" numberOfLines={2}>{p.title}</Text>
                    <Text class="text-sm font-bold text-foreground">{money(p.priceCents)}</Text>
                    <Text class="text-[11px] text-gray-600">★ {p.rating} ({p.reviewCount})</Text>
                    <View testID={`btn-quick-add-${p.id}`} role="button" onPress={() => addToCart(p, 1)} class="mt-1 px-3 py-1.5 rounded-lg bg-black items-center">
                      <Text class="text-white text-xs font-bold">Add</Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
            {hasMore() ? (
              <View role="button" onPress={() => loadPage(false)} class="m-4 p-3 rounded-xl bg-gray-200 items-center">
                <Text class="text-foreground font-bold">{loading() ? "Loading..." : `Load more (${items().length}/${total() || 500})`}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : (
        <View testID="screen-pdp" class="flex-1 bg-background">
          <View class="p-3 flex-row items-center gap-2 bg-white border-b border-gray-200">
            <View testID="btn-pdp-back" role="button" onPress={() => screen.set("storefront")} class="px-3 py-2 rounded-lg bg-gray-200">
              <Text class="text-foreground font-bold">Back</Text>
            </View>
            <Text class="flex-1 text-sm font-bold text-foreground" numberOfLines={1}>{pdp()?.title || ""}</Text>
          </View>
          <View class="flex-1 p-3 gap-3 overflow-auto">
            <Image src={gal()[galIdx()] || ""} class="w-full aspect-square rounded-xl bg-gray-100" />
            <View class="flex-row gap-2">
              {[0, 1, 2].map((i) => (
                <View key={i} testID={`pdp-thumb-${i}`} role="button" onPress={() => galIdx.set(i)}
                  class={galIdx() === i ? "w-16 h-16 rounded-lg border-2 border-black" : "w-16 h-16 rounded-lg border border-gray-300"}>
                  <Image src={gal()[i] || ""} class="w-full h-full bg-gray-100" />
                </View>
              ))}
            </View>
            <Text class="text-lg font-bold text-foreground">{pdp()?.title || ""}</Text>
            <Text class="text-xs text-gray-500">{pdp()?.sku || pdp()?.id || ""} · {pdp()?.brand || ""} · {pdp()?.category || ""}</Text>
            <Text class="text-xl font-bold text-foreground">{money(pdp()?.priceCents || 0)}</Text>
            <Text class={pdp()?.inStock === false ? "text-red-600 font-bold" : "text-green-700 font-bold"}>
              {pdp()?.inStock === false ? "Out of stock" : "In stock"}
            </Text>
            <Text class="text-sm text-foreground">{pdp()?.description || pdp()?.summary || ""}</Text>
            <View class="gap-1 bg-white rounded-xl border border-gray-200 p-3">
              {(pdp()?.specs || []).map((s: any, i: number) => (
                <View key={i} class="flex-row justify-between gap-2">
                  <Text class="text-xs text-gray-500">{s.label}</Text>
                  <Text class="text-xs text-foreground font-semibold">{s.value}</Text>
                </View>
              ))}
            </View>
            <View class="flex-row items-center gap-3">
              <View testID="pdp-qty-dec" role="button" onPress={() => qty.set(Math.max(1, qty() - 1))} class="px-4 py-2 rounded-lg bg-gray-200">
                <Text class="font-bold text-foreground">-</Text>
              </View>
              <Text testID="pdp-qty-value" class="text-foreground font-bold">{String(qty())}</Text>
              <View testID="pdp-qty-inc" role="button" onPress={() => qty.set(qty() + 1)} class="px-4 py-2 rounded-lg bg-gray-200">
                <Text class="font-bold text-foreground">+</Text>
              </View>
              <View testID="btn-pdp-add-cart" role="button" onPress={() => { if (pdp()) addToCart(pdp(), qty()); }} class="flex-1 px-4 py-3 rounded-xl bg-black items-center">
                <Text class="text-white font-bold">Add to Cart</Text>
              </View>
            </View>
            <View class="h-8" />
          </View>
        </View>
      )}
      {cartOpen() ? (
        <View testID="drawer-cart" class="absolute inset-0 bg-black/40 justify-end">
          <View class="bg-white rounded-t-2xl p-4 gap-3">
            <View class="flex-row justify-between items-center">
              <Text class="text-lg font-bold text-foreground">Cart ({cartCount()})</Text>
              <View role="button" onPress={() => cartOpen.set(false)} class="px-3 py-1 rounded-lg bg-gray-200">
                <Text class="text-foreground font-bold">Close</Text>
              </View>
            </View>
            <View class="gap-2 overflow-auto">
              {cart().map((l: any) => (
                <View key={l.id} class="flex-row gap-2 items-center border-b border-gray-100 pb-2">
                  <Image src={imgMain(l.id, 256)} class="w-12 h-12 rounded-lg bg-gray-100" />
                  <View class="flex-1">
                    <Text class="text-xs font-semibold text-foreground" numberOfLines={1}>{l.product?.title || l.id}</Text>
                    <Text class="text-xs text-gray-500">{money(l.product?.priceCents || 0)} each</Text>
                  </View>
                  <View role="button" onPress={() => cart.set(cart().map((x: any) => x.id === l.id ? { ...x, qty: Math.max(1, x.qty - 1) } : x))} class="px-2 py-1 rounded bg-gray-200">
                    <Text class="font-bold">-</Text>
                  </View>
                  <Text class="text-foreground font-bold text-xs">{String(l.qty)}</Text>
                  <View role="button" onPress={() => cart.set(cart().map((x: any) => x.id === l.id ? { ...x, qty: x.qty + 1 } : x))} class="px-2 py-1 rounded bg-gray-200">
                    <Text class="font-bold">+</Text>
                  </View>
                  <View role="button" onPress={() => cart.set(cart().filter((x: any) => x.id !== l.id))} class="px-2 py-1 rounded bg-red-100">
                    <Text class="text-red-700 text-xs">Remove</Text>
                  </View>
                </View>
              ))}
              {cart().length === 0 ? <Text class="text-gray-500">Cart is empty</Text> : null}
            </View>
            <View class="flex-row gap-2">
              <Input testID="input-promo" class="flex-1 px-3 py-2 rounded-lg border border-gray-300 text-foreground" placeholder="Promo code" value={promo()}
                onChange={(e: any) => promo.set(e?.target?.value ?? "")}
                onInput={(e: any) => promo.set(e?.target?.value ?? "")} />
              <View testID="btn-apply-promo" role="button" onPress={applyPromo} class="px-4 py-2 rounded-lg bg-blue-600">
                <Text class="text-white font-bold">Apply</Text>
              </View>
            </View>
            {promoMsg() ? <Text class="text-xs text-gray-600">{promoMsg()}</Text> : null}
            <View class="gap-1">
              <View class="flex-row justify-between"><Text class="text-sm text-foreground">Subtotal</Text><Text class="text-sm text-foreground">{money(subtotal())}</Text></View>
              {promoOk() ? <View class="flex-row justify-between"><Text class="text-sm text-green-700">Discount</Text><Text class="text-sm text-green-700">-{money(discount())}</Text></View> : null}
              <View class="flex-row justify-between"><Text class="text-sm text-foreground">Tax</Text><Text class="text-sm text-foreground">{money(tax())}</Text></View>
              <View class="flex-row justify-between"><Text class="font-bold text-foreground">Total</Text><Text testID="cart-total" class="font-bold text-foreground">{money(grandTotal())}</Text></View>
            </View>
            {orderId() ? <Text testID="order-confirmation-id" class="text-green-700 font-bold">{orderId()}</Text> : null}
            <View testID="btn-checkout" role="button" onPress={checkout} class="p-3 rounded-xl bg-black items-center">
              <Text class="text-white font-bold">{placing() ? "Placing order..." : "Checkout"}</Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

mount(App);
