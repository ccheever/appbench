import { mount, signal, View, Text } from "nsh";
import * as NSH from "nsh";

// ---------- Primitive resolution (only mount/signal/View/Text are guaranteed) ----------
const ns: any = NSH as any;
const pick = (...names: string[]): any => {
  for (const n of names) if (ns[n]) return ns[n];
  return null;
};
const NativeScroll = pick("ScrollView", "Scroll");
const HAS_SCROLL = !!NativeScroll;
const ScrollView: any = NativeScroll ?? ((props: any) => (
  <View {...props} scroll={true} scrollable={true} class={`${props.class ?? ""} overflow-scroll`}>{props.children}</View>
));
const TextInput: any = pick("TextInput", "Input", "TextField") ?? ((props: any) => <View class={props.class} testID={props.testID} />);
const NativeImage = pick("Image", "Img");
const Image: any = NativeImage ?? ((props: any) => <View class={`${props.class ?? ""} bg-muted`} accessibilityLabel={props.accessibilityLabel} />);

// ---------- Environment / networking ----------
const g: any = globalThis as any;
function readEnv(key: string): string | undefined {
  try {
    const search: string = g.location?.search ?? "";
    if (search) {
      const m = search.match(new RegExp("[?&]" + key + "=([^&]+)"));
      if (m) return decodeURIComponent(m[1]);
    }
  } catch (_) {}
  return g[key] ?? g.process?.env?.[key] ?? g.nsh?.env?.[key] ?? g.__NSH_ENV__?.[key];
}
const BASE = (readEnv("fixtureBaseUrl") ?? readEnv("APPBENCH_FIXTURE_BASE_URL") ?? "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = readEnv("runNonce") ?? readEnv("APPBENCH_RUN_NONCE") ?? "local";
const HEADERS = { "X-AppBench-Run-Nonce": NONCE };

async function api(path: string, init?: any): Promise<any> {
  const res = await fetch(BASE + path, {
    ...(init ?? {}),
    headers: { ...HEADERS, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}
const asset = (id: string, view: string, size: number) =>
  `${BASE}/assets/product/${id}/${view}.bmp?size=${size}&nonce=${encodeURIComponent(NONCE)}`;
const withNonce = (p: string) => `${BASE}${p}${p.includes("?") ? "&" : "?"}nonce=${encodeURIComponent(NONCE)}`;

// ---------- Formatting ----------
function money(cents: number): string {
  const neg = cents < 0;
  const c = Math.abs(Math.round(cents));
  const whole = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}$${whole}.${String(c % 100).padStart(2, "0")}`;
}

// ---------- Types ----------
type Product = {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary?: string;
  description?: string; specs?: { label: string; value: string }[]; accentHex?: string;
};
type Line = { product: Product; qty: number };

const SORTS = [
  { key: "featured", label: "Featured" },
  { key: "price_asc", label: "Price: Low→High" },
  { key: "price_desc", label: "Price: High→Low" },
  { key: "rating", label: "Rating" },
];
const PAGE = 40;

// ---------- State ----------
const config = signal<any>(null);
const products = signal<Product[]>([]);
const total = signal(0);
const hasMore = signal(true);
const loading = signal(false);
const loadError = signal("");
const category = signal("All");
const query = signal("");
const sort = signal("featured");
const sortOpen = signal(false);
const scrollY = signal(0);
const viewportH = signal(800);
const width = signal(390);

const cart = signal<Line[]>([]);
const cartOpen = signal(false);
const promoInput = signal("");
const promoApplied = signal(false);
const promoMsg = signal("");
const checkingOut = signal(false);
const order = signal<any>(null);
const checkoutError = signal("");

const pdp = signal<Product | null>(null);
const pdpImg = signal(0);
const pdpQty = signal(1);

// Derived values (plain getter functions; reactive when read inside JSX)
const cols = () => (width() >= 1200 ? 4 : width() >= 900 ? 3 : 2);
const rowH = () => (width() - 32 - (cols() - 1) * 12) / cols() + 132;
const cartCount = () => cart().reduce((n, l) => n + l.qty, 0);
const totals = () => {
  const cfg = config();
  const subtotal = cart().reduce((s, l) => s + l.product.priceCents * l.qty, 0);
  const discount = promoApplied() && cfg ? Math.round((subtotal * cfg.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (cfg?.taxRate ?? 0));
  return { subtotal, discount, tax, total: subtotal - discount + tax };
};

// ---------- Data loading ----------
let reqToken = 0;
let gridRef: any = null;

async function loadConfig() {
  try {
    config.set(await api("/api/v1/evercart/config"));
  } catch (e: any) {
    loadError.set(String(e?.message ?? e));
  }
}

async function loadPage(reset: boolean) {
  if (!reset && (loading() || !hasMore())) return;
  const token = reset ? ++reqToken : reqToken;
  const offset = reset ? 0 : products().length;
  loading.set(true);
  loadError.set("");
  try {
    const qs = `offset=${offset}&limit=${PAGE}&category=${encodeURIComponent(category())}&q=${encodeURIComponent(query())}&sort=${sort()}`;
    const data = await api(`/api/v1/evercart/products?${qs}`);
    if (token !== reqToken) return;
    const prev = reset ? [] : products();
    const seen = new Set(prev.map((p) => p.id));
    products.set(prev.concat((data.items ?? []).filter((p: Product) => !seen.has(p.id))));
    total.set(data.total ?? 0);
    hasMore.set(!!data.hasMore);
  } catch (e: any) {
    if (token === reqToken) loadError.set(String(e?.message ?? e));
  } finally {
    if (token === reqToken) loading.set(false);
  }
}

function refetch() {
  scrollY.set(0);
  try { gridRef?.scrollTo?.({ x: 0, y: 0, animated: false }); } catch (_) {}
  hasMore.set(true);
  loadPage(true);
}

let searchTimer: any = null;
function onSearch(v: string) {
  query.set(v);
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(refetch, 300);
}

function onGridScroll(e: any) {
  const ne = e?.nativeEvent ?? e ?? {};
  const y = ne.contentOffset?.y ?? ne.scrollY ?? ne.y ?? 0;
  const vh = ne.layoutMeasurement?.height ?? viewportH();
  scrollY.set(y);
  if (vh) viewportH.set(vh);
  const contentH = ne.contentSize?.height ?? 600 + Math.ceil(products().length / cols()) * rowH();
  if (y + vh > contentH - vh * 1.5) loadPage(false);
}

// ---------- Cart ops ----------
function addToCart(p: Product, qty = 1) {
  const lines = cart();
  const i = lines.findIndex((l) => l.product.id === p.id);
  if (i >= 0) cart.set(lines.map((l, j) => (j === i ? { ...l, qty: l.qty + qty } : l)));
  else cart.set([...lines, { product: p, qty }]);
  order.set(null);
}
function setQty(id: string, qty: number) {
  cart.set(qty <= 0 ? cart().filter((l) => l.product.id !== id) : cart().map((l) => (l.product.id === id ? { ...l, qty } : l)));
}
function applyPromo() {
  const code = promoInput().trim().toUpperCase();
  if (config() && code === String(config().discountCode).toUpperCase()) {
    promoApplied.set(true);
    promoMsg.set(`${config().discountCode} applied — ${config().discountPct}% off`);
  } else {
    promoApplied.set(false);
    promoMsg.set("Invalid promo code");
  }
}
async function checkout() {
  if (!cart().length || checkingOut()) return;
  checkingOut.set(true);
  checkoutError.set("");
  try {
    const body: any = { items: cart().map((l) => ({ productId: l.product.id, quantity: l.qty })) };
    if (promoApplied()) body.promoCode = config().discountCode;
    const res = await api("/api/v1/evercart/checkout", { method: "POST", body: JSON.stringify(body) });
    order.set(res);
    cart.set([]);
  } catch (e: any) {
    checkoutError.set("Checkout failed: " + String(e?.message ?? e));
  } finally {
    checkingOut.set(false);
  }
}

// ---------- PDP ----------
async function openPdp(p: Product) {
  pdp.set(p);
  pdpImg.set(0);
  pdpQty.set(1);
  try {
    const full = await api(`/api/v1/evercart/products/${p.id}`);
    if (pdp()?.id === p.id) pdp.set({ ...p, ...full });
  } catch (_) {}
}

// ---------- Components ----------
function Img(props: { uri: string; cls: string; label?: string }) {
  return (
    <Image
      src={props.uri}
      source={{ uri: props.uri, headers: HEADERS }}
      headers={HEADERS}
      resizeMode="cover"
      contentFit="cover"
      accessibilityLabel={props.label}
      class={props.cls}
    />
  );
}

function Badge(props: { text: string }) {
  const tone = props.text === "New" ? "bg-emerald-600" : props.text === "Best Seller" ? "bg-amber-500" : "bg-blue-600";
  return (
    <View class={`absolute top-2 left-2 px-2 py-1 rounded-md ${tone}`}>
      <Text class="text-xs font-bold text-white">{props.text}</Text>
    </View>
  );
}

function ProductCard(props: { p: Product; row: number }) {
  const p = props.p;
  const near = () => {
    const top = 300 + props.row * rowH();
    return top > scrollY() - viewportH() * 1.5 && top < scrollY() + viewportH() * 2.5;
  };
  return (
    <View testID={`product-card-${p.id}`} role="button" accessibilityLabel={`${p.brand} ${p.title}`}
      onPress={() => openPdp(p)} class="flex-1 bg-card rounded-xl border border-border overflow-hidden">
      <View class="w-full aspect-square bg-muted">
        {near() ? <Img uri={asset(p.id, "main", 256)} cls="w-full h-full" label={p.title} /> : null}
        {p.badge ? <Badge text={p.badge} /> : null}
      </View>
      <View class="p-3 gap-1">
        <Text class="text-xs uppercase tracking-wide text-muted-foreground" numberOfLines={1}>{p.brand}</Text>
        <Text class="text-sm font-semibold text-foreground h-10" numberOfLines={2}>{p.title}</Text>
        <View class="flex-row items-center justify-between">
          <Text class="text-base font-bold text-foreground">{money(p.priceCents)}</Text>
          <View testID={`btn-quick-add-${p.id}`} role="button" accessibilityLabel={`Add ${p.title}`}
            onPress={() => addToCart(p, 1)} class="px-3 py-1 rounded-full bg-primary">
            <Text class="text-xs font-bold text-primary-foreground">Add</Text>
          </View>
        </View>
        <Text class="text-xs text-muted-foreground">{`★ ${p.rating.toFixed(1)} (${p.reviewCount})`}</Text>
      </View>
    </View>
  );
}

function Hero() {
  const cfg = config();
  if (!cfg) return <View testID="hero-banner" class="h-40 mx-4 rounded-2xl bg-muted" />;
  return (
    <View testID="hero-banner" class="mx-4 rounded-2xl overflow-hidden bg-slate-900 flex-row">
      <View class="flex-1 p-4 justify-center gap-2">
        <Text class="text-xs font-bold uppercase text-blue-300">{`Featured · ${cfg.featuredCategory}`}</Text>
        <Text class="text-xl font-bold text-white">{cfg.heroBanner?.title}</Text>
        <Text class="text-sm text-slate-300" numberOfLines={3}>{cfg.heroBanner?.subtitle}</Text>
      </View>
      <Img uri={withNonce(cfg.heroBanner?.imageUrl ?? "/assets/product/prod_0001/main.bmp")} cls="w-36 h-36" label="Hero" />
    </View>
  );
}

function Chips() {
  const cats: string[] = config()?.categories ?? ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
  const row = (
    <View class={`flex-row gap-2 px-4 ${HAS_SCROLL ? "" : "flex-wrap"}`}>
      {cats.map((c) => {
        const active = category() === c;
        return (
          <View testID={`cat-chip-${c.toLowerCase()}`} role="button" accessibilityState={{ selected: active }}
            onPress={() => { if (category() !== c) { category.set(c); refetch(); } }}
            class={`px-4 py-2 rounded-full border ${active ? "bg-primary border-primary" : "bg-card border-border"}`}>
            <Text class={`text-sm font-semibold ${active ? "text-primary-foreground" : "text-foreground"}`}>{c}</Text>
          </View>
        );
      })}
    </View>
  );
  return HAS_SCROLL ? <ScrollView horizontal showsHorizontalScrollIndicator={false}>{row}</ScrollView> : row;
}

function Grid() {
  const items = products();
  const n = cols();
  const rows: Product[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return (
    <View class="px-4 gap-3">
      {rows.map((r, ri) => (
        <View class="flex-row gap-3">
          {r.map((p) => <ProductCard p={p} row={ri} />)}
          {Array.from({ length: n - r.length }).map(() => <View class="flex-1" />)}
        </View>
      ))}
    </View>
  );
}

function Storefront() {
  return (
    <View testID="screen-storefront" class="flex-1 bg-background">
      <View class="px-4 pt-14 pb-3 gap-3 bg-background border-b border-border">
        <View class="flex-row items-center justify-between">
          <Text class="text-2xl font-extrabold text-foreground">EverCart</Text>
          <View testID="btn-open-cart" role="button" accessibilityLabel="Open cart" onPress={() => cartOpen.set(true)}
            class="flex-row items-center gap-2 px-3 py-2 rounded-full bg-card border border-border">
            <Text class="text-base text-foreground">🛒</Text>
            <View class="min-w-6 h-6 px-1 rounded-full bg-primary items-center justify-center">
              <Text testID="cart-badge" class="text-xs font-bold text-primary-foreground">{String(cartCount())}</Text>
            </View>
          </View>
        </View>
        <View class="flex-row gap-2">
          <TextInput testID="input-search" role="textbox" placeholder="Search products" value={query()}
            onChangeText={onSearch} onInput={(e: any) => onSearch(e?.target?.value ?? e)}
            class="flex-1 h-10 px-3 rounded-lg bg-card border border-border text-foreground" />
          <View testID="select-sort" role="button" accessibilityLabel="Sort" onPress={() => sortOpen.update((v) => !v)}
            class="h-10 px-3 rounded-lg bg-card border border-border justify-center">
            <Text class="text-sm text-foreground">{`${SORTS.find((s) => s.key === sort())?.label} ▾`}</Text>
          </View>
        </View>
        {sortOpen() ? (
          <View class="rounded-lg bg-card border border-border">
            {SORTS.map((s) => (
              <View testID={`sort-option-${s.key}`} role="button" class="px-4 py-3 border-b border-border"
                onPress={() => { sortOpen.set(false); if (sort() !== s.key) { sort.set(s.key); refetch(); } }}>
                <Text class={`text-sm ${sort() === s.key ? "font-bold text-primary" : "text-foreground"}`}>{s.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <ScrollView testID="product-grid" role="list" ref={(r: any) => (gridRef = r)} onScroll={onGridScroll}
        scrollEventThrottle={32} onEndReached={() => loadPage(false)} class="flex-1">
        <View class="py-4 gap-4">
          <Hero />
          <Chips />
          <Text class="px-4 text-xs text-muted-foreground">{`${total()} products`}</Text>
          <Grid />
          {loadError() ? (
            <View testID="btn-retry" role="button" onPress={() => loadPage(products().length === 0)} class="mx-4 p-3 rounded-lg bg-red-600">
              <Text class="text-white text-center">{`Failed to load (${loadError()}). Tap to retry.`}</Text>
            </View>
          ) : hasMore() ? (
            <View testID="btn-load-more" role="button" onPress={() => loadPage(false)} class="mx-4 p-3 rounded-lg bg-card border border-border">
              <Text class="text-center text-muted-foreground">{loading() ? "Loading…" : "Load more"}</Text>
            </View>
          ) : (
            <Text class="text-center text-muted-foreground">You've reached the end</Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Pdp() {
  const p = pdp();
  if (!p) return null;
  const views = ["main", "angle-2", "angle-3"];
  return (
    <View testID="screen-pdp" class="absolute inset-0 bg-background">
      <View class="flex-row items-center px-4 pt-14 pb-3 border-b border-border gap-3">
        <View testID="btn-pdp-back" role="button" accessibilityLabel="Back" onPress={() => pdp.set(null)}
          class="px-3 py-2 rounded-lg bg-card border border-border">
          <Text class="text-foreground font-semibold">‹ Back</Text>
        </View>
        <Text class="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>{p.title}</Text>
      </View>
      <ScrollView class="flex-1">
        <View class="p-4 gap-4">
          <View class="w-full aspect-square rounded-2xl overflow-hidden bg-muted">
            <Img uri={asset(p.id, views[pdpImg()], 512)} cls="w-full h-full" label={`${p.title} view ${pdpImg() + 1}`} />
          </View>
          <View class="flex-row gap-3">
            {views.map((v, i) => (
              <View testID={`pdp-thumb-${i}`} role="button" accessibilityState={{ selected: pdpImg() === i }}
                onPress={() => pdpImg.set(i)}
                class={`w-20 h-20 rounded-lg overflow-hidden border-2 ${pdpImg() === i ? "border-primary" : "border-border"}`}>
                <Img uri={asset(p.id, v, 256)} cls="w-full h-full" />
              </View>
            ))}
          </View>
          <View class="gap-1">
            <Text class="text-xs uppercase text-muted-foreground">{p.brand}</Text>
            <Text class="text-2xl font-bold text-foreground">{p.title}</Text>
            <Text class="text-xs text-muted-foreground">{`SKU ${p.sku}`}</Text>
          </View>
          <View class="flex-row items-center justify-between">
            <Text class="text-2xl font-extrabold text-foreground">{money(p.priceCents)}</Text>
            <Text class={`text-sm font-semibold ${p.inStock ? "text-emerald-600" : "text-red-600"}`}>{p.inStock ? "● In stock" : "● Out of stock"}</Text>
          </View>
          <Text class="text-sm text-muted-foreground">{`★ ${p.rating.toFixed(1)} · ${p.reviewCount} reviews`}</Text>
          <Text class="text-base text-foreground">{p.description ?? p.summary ?? ""}</Text>
          {p.specs?.length ? (
            <View class="rounded-xl border border-border overflow-hidden">
              {p.specs.map((s) => (
                <View class="flex-row px-3 py-2 border-b border-border bg-card">
                  <Text class="w-1/3 text-sm text-muted-foreground">{s.label}</Text>
                  <Text class="flex-1 text-sm text-foreground">{s.value}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View class="flex-row items-center gap-3">
            <View testID="pdp-qty-dec" role="button" accessibilityLabel="Decrease quantity" onPress={() => pdpQty.update((q) => Math.max(1, q - 1))}
              class="w-10 h-10 rounded-lg bg-card border border-border items-center justify-center">
              <Text class="text-lg text-foreground">−</Text>
            </View>
            <Text testID="pdp-qty-value" class="w-8 text-center text-lg font-bold text-foreground">{String(pdpQty())}</Text>
            <View testID="pdp-qty-inc" role="button" accessibilityLabel="Increase quantity" onPress={() => pdpQty.update((q) => q + 1)}
              class="w-10 h-10 rounded-lg bg-card border border-border items-center justify-center">
              <Text class="text-lg text-foreground">+</Text>
            </View>
            <View testID="btn-pdp-add-cart" role="button" accessibilityLabel="Add to Cart" onPress={() => addToCart(p, pdpQty())}
              class="flex-1 h-12 rounded-xl bg-primary items-center justify-center">
              <Text class="text-base font-bold text-primary-foreground">Add to Cart</Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function Row(props: { label: string; value: string; strong?: boolean; testID?: string }) {
  return (
    <View class="flex-row justify-between">
      <Text class={props.strong ? "text-lg font-bold text-foreground" : "text-sm text-muted-foreground"}>{props.label}</Text>
      <Text testID={props.testID} class={props.strong ? "text-lg font-bold text-foreground" : "text-sm text-foreground"}>{props.value}</Text>
    </View>
  );
}

function CartDrawer() {
  if (!cartOpen()) return null;
  const t = totals();
  return (
    <View class="absolute inset-0 bg-black/50 justify-end">
      <View class="flex-1" onPress={() => cartOpen.set(false)} />
      <View testID="drawer-cart" role="dialog" accessibilityLabel="Cart" class="max-h-[85%] bg-background rounded-t-3xl p-4 gap-3 border-t border-border">
        <View class="flex-row items-center justify-between">
          <Text class="text-xl font-bold text-foreground">{`Your Cart (${cartCount()})`}</Text>
          <View testID="btn-close-cart" role="button" accessibilityLabel="Close cart" onPress={() => cartOpen.set(false)} class="px-3 py-1 rounded-full bg-card border border-border">
            <Text class="text-foreground">✕</Text>
          </View>
        </View>
        {order() ? (
          <View class="p-3 rounded-xl bg-emerald-600 gap-1">
            <Text class="text-white font-bold">Order confirmed</Text>
            <Text testID="order-confirmation-id" class="text-white text-base font-mono">{order().orderId}</Text>
            <Text class="text-white text-xs">{`Charged ${money(order().totalCents)}${order().promoApplied ? " · promo applied" : ""}`}</Text>
          </View>
        ) : null}
        <ScrollView class="max-h-72">
          <View class="gap-3">
            {cart().length === 0 ? <Text class="text-center text-muted-foreground py-6">Your cart is empty</Text> : null}
            {cart().map((l) => (
              <View testID={`cart-line-${l.product.id}`} class="flex-row items-center gap-3 p-2 rounded-xl bg-card border border-border">
                <Img uri={asset(l.product.id, "main", 256)} cls="w-14 h-14 rounded-lg" />
                <View class="flex-1">
                  <Text class="text-sm font-semibold text-foreground" numberOfLines={1}>{l.product.title}</Text>
                  <Text class="text-xs text-muted-foreground">{money(l.product.priceCents)}</Text>
                </View>
                <View testID={`cart-dec-${l.product.id}`} role="button" accessibilityLabel="Decrease" onPress={() => setQty(l.product.id, l.qty - 1)} class="w-8 h-8 rounded-md border border-border items-center justify-center">
                  <Text class="text-foreground">−</Text>
                </View>
                <Text class="w-6 text-center text-foreground font-bold">{String(l.qty)}</Text>
                <View testID={`cart-inc-${l.product.id}`} role="button" accessibilityLabel="Increase" onPress={() => setQty(l.product.id, l.qty + 1)} class="w-8 h-8 rounded-md border border-border items-center justify-center">
                  <Text class="text-foreground">+</Text>
                </View>
                <View testID={`cart-remove-${l.product.id}`} role="button" accessibilityLabel="Remove" onPress={() => setQty(l.product.id, 0)} class="px-2 py-1">
                  <Text class="text-red-600 text-xs font-semibold">Remove</Text>
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
        <View class="flex-row gap-2">
          <TextInput testID="input-promo" role="textbox" placeholder="Promo code" autoCapitalize="characters" value={promoInput()}
            onChangeText={(v: string) => promoInput.set(v)} onInput={(e: any) => promoInput.set(e?.target?.value ?? e)}
            class="flex-1 h-10 px-3 rounded-lg bg-card border border-border text-foreground" />
          <View testID="btn-apply-promo" role="button" onPress={applyPromo} class="h-10 px-4 rounded-lg bg-foreground justify-center">
            <Text class="text-background font-bold">Apply</Text>
          </View>
        </View>
        {promoMsg() ? <Text class={`text-xs ${promoApplied() ? "text-emerald-600" : "text-red-600"}`}>{promoMsg()}</Text> : null}
        <View class="gap-1 pt-2 border-t border-border">
          <Row label="Subtotal" value={money(t.subtotal)} />
          {t.discount > 0 ? <Row label={`Discount (${config()?.discountCode})`} value={money(-t.discount)} /> : null}
          <Row label={`Tax (${((config()?.taxRate ?? 0) * 100).toFixed(2)}%)`} value={money(t.tax)} />
          <Row label="Total" value={money(t.total)} strong testID="cart-total" />
        </View>
        {checkoutError() ? <Text class="text-xs text-red-600">{checkoutError()}</Text> : null}
        <View testID="btn-checkout" role="button" accessibilityState={{ disabled: cart().length === 0 }} onPress={checkout}
          class={`h-12 rounded-xl items-center justify-center ${cart().length ? "bg-primary" : "bg-muted"}`}>
          <Text class={`text-base font-bold ${cart().length ? "text-primary-foreground" : "text-muted-foreground"}`}>{checkingOut() ? "Processing…" : "Checkout"}</Text>
        </View>
      </View>
    </View>
  );
}

let booted = false;
function App() {
  if (!booted) {
    booted = true;
    loadConfig();
    loadPage(true);
  }
  return (
    <View testID="app-root" class="flex-1 bg-background"
      onLayout={(e: any) => { const w = e?.nativeEvent?.layout?.width ?? e?.width; if (w) width.set(w); }}>
      <Storefront />
      <Pdp />
      <CartDrawer />
    </View>
  );
}

mount(App);
