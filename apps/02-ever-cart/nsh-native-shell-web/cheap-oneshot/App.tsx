import { mount, signal, effect, View, Text, Image } from "nsh";

function getParams() {
  let base = "http://127.0.0.1:4747";
  let nonce = "test-nonce";
  try {
    const s = (globalThis as any).location?.search || "";
    if (s) {
      const q = new URLSearchParams(s);
      if (q.get("fixtureBaseUrl")) base = q.get("fixtureBaseUrl")!;
      if (q.get("runNonce")) nonce = q.get("runNonce")!;
      if (q.get("nonce")) nonce = q.get("nonce")!;
    }
  } catch {}
  return { base: base.replace(/\/$/, ""), nonce };
}
const { base: BASE, nonce: NONCE } = getParams();
const H = { "X-AppBench-Run-Nonce": NONCE } as any;

function money(c: number) {
  return "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function imgUrl(path: string, size: number) {
  const sep = path.includes("?") ? "&" : "?";
  return BASE + path + sep + "size=" + size + "&nonce=" + encodeURIComponent(NONCE);
}
function bmp(id: string, name: string, size: number) {
  return BASE + "/assets/product/" + id + "/" + name + ".bmp?size=" + size + "&nonce=" + encodeURIComponent(NONCE);
}
async function api(path: string, opts: any = {}) {
  const r = await fetch(BASE + path, { ...opts, headers: { ...(opts.headers || {}), ...H } });
  return r.json();
}

const screen = signal<"store"|"pdp">("store");
const config = signal<any>(null);
const items = signal<any[]>([]);
const total = signal(500);
const hasMore = signal(true);
const loading = signal(false);
const category = signal("All");
const query = signal("");
const sort = signal("featured");
const cart = signal<Record<string, { p: any; qty: number }>>({});
const cartOpen = signal(false);
const pdp = signal<any>(null);
const pdpFull = signal<any>(null);
const galIdx = signal(0);
const pdpQty = signal(1);
const promo = signal("");
const promoApplied = signal(false);
const orderId = signal("");
const checkoutInfo = signal<any>(null);

const SORTS = [
  { v: "featured", l: "Featured" },
  { v: "price-asc", l: "Price: Low→High" },
  { v: "price-desc", l: "Price: High→Low" },
  { v: "rating", l: "Rating" },
];
function sortLabel() { return (SORTS.find(s => s.v === sort()) || SORTS[0]).l; }
function cycleSort() {
  const i = SORTS.findIndex(s => s.v === sort());
  sort.set(SORTS[(i + 1) % SORTS.length].v);
  reload();
}
function cartCount() { return Object.values(cart()).reduce((a: number, c: any) => a + c.qty, 0); }
function cartList(): any[] { return Object.values(cart()); }
function totals() {
  const sub = cartList().reduce((a: number, c: any) => a + c.p.priceCents * c.qty, 0);
  const pct = promoApplied() && config() ? config().discountPct : 0;
  const disc = Math.round(sub * pct / 100);
  const tax = Math.round((sub - disc) * (config()?.taxRate ?? 0.0825));
  return { sub, disc, tax, grand: sub - disc + tax };
}

let qTimer: any = null;
function scheduleReload() { clearTimeout(qTimer); qTimer = setTimeout(reload, 350); }

async function loadConfig() {
  try { const c = await api("/api/v1/evercart/config"); config.set(c); } catch {}
}
async function fetchPage(offset: number, append: boolean) {
  if (loading()) return;
  loading.set(true);
  try {
    const cat = category() === "All" ? "" : "&category=" + encodeURIComponent(category());
    const q = query() ? "&q=" + encodeURIComponent(query()) : "";
    const s = sort() && sort() !== "featured" ? "&sort=" + encodeURIComponent(sort()) : "";
    const d: any = await api("/api/v1/evercart/products?offset=" + offset + "&limit=40" + cat + q + s);
    total.set(d.total ?? 500);
    hasMore.set(!!d.hasMore);
    if (append) {
      const seen = new Set(items().map((x: any) => x.id));
      items.set([...items(), ...(d.items || []).filter((x: any) => !seen.has(x.id))]);
    } else items.set(d.items || []);
  } catch {}
  loading.set(false);
}
function reload() { hasMore.set(true); fetchPage(0, false); }
function loadMore() { if (!hasMore() || loading()) return; fetchPage(items().length, true); }
function pickCat(c: string) { category.set(c); reload(); }

async function openPdp(p: any) {
  pdp.set(p); pdpFull.set(p); galIdx.set(0); pdpQty.set(1);
  screen.set("pdp");
  try { const f: any = await api("/api/v1/evercart/products/" + p.id); if (f && f.id) pdpFull.set(f); } catch {}
}
function backStore() { screen.set("store"); }
function addToCart(p: any, qty: number) {
  const c = { ...cart() };
  if (c[p.id]) c[p.id] = { p: c[p.id].p, qty: c[p.id].qty + qty };
  else c[p.id] = { p, qty };
  cart.set(c);
}
function setQty(id: string, q: number) {
  const c = { ...cart() };
  if (q <= 0) delete c[id]; else if (c[id]) c[id] = { p: c[id].p, qty: q };
  cart.set(c);
}
function applyPromo() {
  const code = promo().trim();
  if (config() && code.toUpperCase() === String(config().discountCode).toUpperCase()) promoApplied.set(true);
  else promoApplied.set(false);
}
async function checkout() {
  const list = cartList().map((c: any) => ({ productId: c.p.id, quantity: c.qty }));
  if (!list.length) return;
  try {
    const r: any = await api("/api/v1/evercart/checkout", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: list, promoCode: promoApplied() ? config().discountCode : "" }),
    });
    checkoutInfo.set(r);
    if (r.orderId) orderId.set(r.orderId);
  } catch {}
}

effect(() => { loadConfig().then(() => fetchPage(0, false)); });

function Stars(r: number) {
  const f = Math.round(r || 0);
  return "★".repeat(f) + "☆".repeat(5 - f);
}

function App() {
  const cfg = config();
  const t = totals();
  const cats = cfg?.categories || ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
  const hero = cfg?.heroBanner;
  const detail = pdpFull() || pdp();
  const gNames = ["main", "angle-2", "angle-3"];

  return (
    <View testID="app-root" class="flex-1 bg-background text-foreground">
      {screen() === "store" ? (
        <View testID="screen-storefront" class="flex-1">
          <View class="flex-row items-center gap-2 p-3 bg-white border-b border-gray-200">
            <Text class="text-xl font-bold">EverCart</Text>
            <input testID="input-search" class="flex-1 px-3 py-2 rounded-lg bg-gray-100" value={query()} placeholder="Search products..." onInput={(e: any) => { query.set(e.target.value); scheduleReload(); }} />
            <View testID="select-sort" role="button" onPress={cycleSort} class="px-3 py-2 rounded-lg bg-gray-900"><Text class="text-white text-xs">{sortLabel()}</Text></View>
            <View testID="btn-open-cart" role="button" onPress={() => cartOpen.set(true)} class="px-3 py-2 rounded-lg bg-blue-600">
              <Text class="text-white font-bold">Cart</Text>
              <Text testID="cart-badge" class="text-white text-xs font-bold">{String(cartCount())}</Text>
            </View>
          </View>

          {hero ? (
            <View testID="hero-banner" class="m-3 rounded-xl bg-blue-900 p-4">
              <Text class="text-white text-lg font-bold">{hero.title}</Text>
              <Text class="text-blue-100 text-sm">{hero.subtitle}</Text>
              <Image src={imgUrl(hero.imageUrl || "/assets/product/prod_0001/main.bmp", 512)} class="w-full h-40 rounded-lg mt-2" />
            </View>
          ) : null}

          <View class="flex-row gap-2 px-3 py-2">
            {cats.map((c: string) => (
              <View key={c} testID={"cat-chip-" + c.toLowerCase()} role="button" onPress={() => pickCat(c)} class={("px-4 py-2 rounded-full " + (category() === c ? "bg-gray-900" : "bg-gray-200"))}>
                <Text class={(category() === c ? "text-white" : "text-gray-800") + " text-sm font-semibold"}>{c}</Text>
              </View>
            ))}
          </View>

          <View testID="product-grid" class="flex-1 p-2">
            <View class="flex-row flex-wrap">
              {items().map((p: any) => (
                <View key={p.id} testID={"product-card-" + p.id} role="button" onPress={() => openPdp(p)} class="w-1/2 p-1">
                  <View class="bg-white rounded-xl border border-gray-200">
                    <View class="bg-gray-100 aspect-square">
                      <Image src={bmp(p.id, "main", 256)} class="w-full h-full" />
                    </View>
                    <View class="p-2 gap-1">
                      {p.badge ? <Text class="text-xs font-bold text-blue-700 bg-blue-100 px-2 rounded-full">{p.badge}</Text> : null}
                      <Text class="text-xs text-gray-500">{p.brand}</Text>
                      <Text class="text-sm font-semibold" numberOfLines={2}>{p.title}</Text>
                      <Text class="text-sm font-bold">{money(p.priceCents)}</Text>
                      <Text class="text-xs text-gray-600">{Stars(p.rating)} {p.rating} ({p.reviewCount})</Text>
                      <View testID={"btn-quick-add-" + p.id} role="button" onPress={() => addToCart(p, 1)} class="mt-1 bg-gray-900 rounded-lg py-2 items-center">
                        <Text class="text-white text-sm font-bold">Add</Text>
                      </View>
                    </View>
                  </View>
                </View>
              ))}
            </View>
            {hasMore() ? (
              <View role="button" onPress={loadMore} class="m-4 p-3 bg-gray-200 rounded-lg items-center">
                <Text class="font-semibold">{loading() ? "Loading..." : "Load more (" + items().length + "/" + total() + ")"}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : (
        <View testID="screen-pdp" class="flex-1 bg-white">
          <View class="flex-row items-center gap-2 p-3 border-b border-gray-200">
            <View testID="btn-pdp-back" role="button" onPress={backStore} class="px-3 py-2 bg-gray-200 rounded-lg"><Text class="font-bold">Back</Text></View>
            <Text class="flex-1 font-bold" numberOfLines={1}>{detail?.title || "Product"}</Text>
            <View testID="btn-open-cart" role="button" onPress={() => cartOpen.set(true)} class="px-3 py-2 bg-blue-600 rounded-lg"><Text class="text-white font-bold">Cart (<Text testID="cart-badge">{String(cartCount())}</Text>)</Text></View>
          </View>
          <View class="flex-1">
            {detail ? (
              <View class="p-4 gap-3">
                <View class="bg-gray-100 rounded-xl aspect-square">
                  <Image src={bmp(detail.id, gNames[galIdx()], 512)} class="w-full h-full" />
                </View>
                <View class="flex-row gap-2">
                  {gNames.map((g, i) => (
                    <View key={g} testID={"pdp-thumb-" + i} role="button" onPress={() => galIdx.set(i)} class={("w-16 h-16 rounded-lg border-2 " + (galIdx() === i ? "border-blue-600" : "border-gray-200"))}>
                      <Image src={bmp(detail.id, g, 256)} class="w-full h-full" />
                    </View>
                  ))}
                </View>
                <Text class="text-xl font-bold">{detail.title}</Text>
                <Text class="text-xs text-gray-500">{detail.sku} {detail.brand} {detail.category}</Text>
                <Text class="text-2xl font-bold">{money(detail.priceCents)}</Text>
                <Text class={detail.inStock ? "text-green-700 font-semibold" : "text-red-600 font-semibold"}>{detail.inStock ? "In Stock" : "Out of Stock"}</Text>
                <Text class="text-sm text-gray-700">{detail.description || detail.summary}</Text>
                {(detail.specs || []).map((s: any, i: number) => (
                  <View key={i} class="flex-row justify-between border-b border-gray-100 py-1">
                    <Text class="text-sm text-gray-500">{s.label}</Text>
                    <Text class="text-sm font-semibold">{s.value}</Text>
                  </View>
                ))}
                <View class="flex-row items-center gap-3 mt-2">
                  <View testID="pdp-qty-dec" role="button" onPress={() => pdpQty.set(Math.max(1, pdpQty() - 1))} class="w-10 h-10 bg-gray-200 rounded-lg items-center justify-center"><Text class="text-xl font-bold">-</Text></View>
                  <Text testID="pdp-qty-value" class="text-lg font-bold">{String(pdpQty())}</Text>
                  <View testID="pdp-qty-inc" role="button" onPress={() => pdpQty.set(pdpQty() + 1)} class="w-10 h-10 bg-gray-200 rounded-lg items-center justify-center"><Text class="text-xl font-bold">+</Text></View>
                  <View testID="btn-pdp-add-cart" role="button" onPress={() => addToCart(detail, pdpQty())} class="flex-1 bg-blue-600 rounded-xl py-3 items-center"><Text class="text-white font-bold">Add to Cart</Text></View>
                </View>
              </View>
            ) : <Text class="p-4">Loading...</Text>}
          </View>
        </View>
      )}

      {cartOpen() ? (
        <View testID="drawer-cart" class="absolute inset-0 bg-black/40 items-end">
          <View class="w-full max-w-md h-full bg-white p-4 gap-3">
            <View class="flex-row items-center justify-between">
              <Text class="text-lg font-bold">Cart ({cartCount()})</Text>
              <View role="button" onPress={() => cartOpen.set(false)} class="px-3 py-2 bg-gray-200 rounded-lg"><Text class="font-bold">Close</Text></View>
            </View>
            <View class="flex-1 gap-2">
              {cartList().length === 0 ? <Text class="text-gray-500">Your cart is empty.</Text> : null}
              {cartList().map((c: any) => (
                <View key={c.p.id} class="flex-row gap-2 p-2 border border-gray-200 rounded-xl">
                  <Image src={bmp(c.p.id, "main", 256)} class="w-14 h-14 rounded-lg bg-gray-100" />
                  <View class="flex-1 gap-1">
                    <Text class="text-sm font-semibold" numberOfLines={1}>{c.p.title}</Text>
                    <Text class="text-xs text-gray-600">{money(c.p.priceCents)} each</Text>
                    <View class="flex-row items-center gap-2">
                      <View role="button" onPress={() => setQty(c.p.id, c.qty - 1)} class="w-7 h-7 bg-gray-200 rounded items-center justify-center"><Text class="font-bold">-</Text></View>
                      <Text class="font-bold">{String(c.qty)}</Text>
                      <View role="button" onPress={() => setQty(c.p.id, c.qty + 1)} class="w-7 h-7 bg-gray-200 rounded items-center justify-center"><Text class="font-bold">+</Text></View>
                      <View role="button" onPress={() => setQty(c.p.id, 0)} class="px-2 py-1"><Text class="text-red-600 text-xs">Remove</Text></View>
                    </View>
                  </View>
                  <Text class="font-bold text-sm">{money(c.p.priceCents * c.qty)}</Text>
                </View>
              ))}
            </View>
            <View class="flex-row gap-2">
              <input testID="input-promo" class="flex-1 px-3 py-2 rounded-lg bg-gray-100 border border-gray-300" value={promo()} placeholder={"Promo (" + (cfg?.discountCode || "WINTER15") + ")"} onInput={(e: any) => promo.set(e.target.value)} />
              <View testID="btn-apply-promo" role="button" onPress={applyPromo} class="px-4 py-2 bg-gray-900 rounded-lg"><Text class="text-white font-bold">Apply</Text></View>
            </View>
            {promoApplied() ? <Text class="text-green-700 text-sm font-semibold">Promo {cfg.discountCode} applied</Text> : null}
            <View class="gap-1 border-t border-gray-200 pt-2">
              <View class="flex-row justify-between"><Text class="text-sm">Subtotal</Text><Text class="text-sm">{money(t.sub)}</Text></View>
              {t.disc > 0 ? <View class="flex-row justify-between"><Text class="text-sm">Discount</Text><Text class="text-sm">-{money(t.disc)}</Text></View> : null}
              <View class="flex-row justify-between"><Text class="text-sm">Tax</Text><Text class="text-sm">{money(t.tax)}</Text></View>
              <View class="flex-row justify-between"><Text class="font-bold">Total</Text><Text testID="cart-total" class="font-bold">{money(checkoutInfo()?.totalCents ?? t.grand)}</Text></View>
            </View>
            <View testID="btn-checkout" role="button" onPress={checkout} class="bg-blue-600 rounded-xl py-3 items-center"><Text class="text-white font-bold">Checkout</Text></View>
            {orderId() ? <Text testID="order-confirmation-id" class="font-bold text-green-700">Order {orderId()} confirmed</Text> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

mount(App);
