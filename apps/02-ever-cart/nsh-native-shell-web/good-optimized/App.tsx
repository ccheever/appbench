import { mount, signal, View, Text } from "nsh";
import * as NSH from "nsh";

// ---------- Primitive resolution (robust against missing exports) ----------
const pick = (k: string): any => (NSH as any)[k];
const nativeMemo: any = pick("memo") || pick("computed") || pick("createMemo") || pick("derived");
const memo = <T,>(fn: () => T): (() => T) => (nativeMemo ? nativeMemo(fn) : fn);

function ScrollFallback(props: any) {
  const { horizontal, class: c, showsHorizontalScrollIndicator, scrollEventThrottle, ...rest } = props;
  return <View {...rest} class={`${c || ""} ${horizontal ? "overflow-x-auto" : "overflow-y-auto"}`} />;
}
function ImageFallback(props: any) {
  return (
    <View
      testID={props.testID}
      class={props.class}
      accessibilityLabel={props.alt}
      role="img"
      style={{ ...(props.style || {}), backgroundImage: `url("${props.src}")`, backgroundSize: "cover", backgroundPosition: "center" }}
    />
  );
}
function TextInputFallback(props: any) {
  return (
    <View testID={props.testID} role="textbox" accessibilityLabel={props.accessibilityLabel} class={props.class}>
      <Text class="text-muted-foreground">{props.value || props.placeholder}</Text>
    </View>
  );
}
const ScrollView: any = pick("ScrollView") || ScrollFallback;
const TextInput: any = pick("TextInput") || TextInputFallback;
const Image: any = pick("Image") || ImageFallback;

// ---------- Environment / fixture wiring ----------
const g: any = globalThis as any;
function qp(...names: string[]): string {
  const s = String(g.location?.search || "");
  for (const n of names) {
    const m = s.match(new RegExp("[?&]" + n + "=([^&]*)"));
    if (m && m[1]) return decodeURIComponent(m[1]);
  }
  return "";
}
const env = (k: string) => g[k] || g.process?.env?.[k] || g.__APPBENCH__?.[k] || "";
const BASE = String(
  qp("fixtureBaseUrl", "APPBENCH_FIXTURE_BASE_URL", "baseUrl") || env("APPBENCH_FIXTURE_BASE_URL") || "http://127.0.0.1:4747"
).replace(/\/$/, "");
const NONCE = String(qp("runNonce", "APPBENCH_RUN_NONCE", "nonce") || env("APPBENCH_RUN_NONCE") || "local-dev");
const HEADERS = { "X-AppBench-Run-Nonce": NONCE };
const enc = encodeURIComponent;

async function api(path: string, init: any = {}): Promise<any> {
  const res = await fetch(BASE + path, { ...init, headers: { ...HEADERS, ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const asset = (path: string, size: number) =>
  `${BASE}${path}${path.includes("?") ? "&" : "?"}size=${size}&nonce=${enc(NONCE)}`;
const bmp = (id: string, view: string, size: number) => asset(`/assets/product/${id}/${view}.bmp`, size);
const VIEWS = ["main", "angle-2", "angle-3"];

function money(cents: number): string {
  const s = (Math.abs(cents) / 100).toFixed(2).split(".");
  return (cents < 0 ? "-" : "") + "$" + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + s[1];
}
const readText = (v: any) => (typeof v === "string" ? v : v?.target?.value ?? v?.nativeEvent?.text ?? "");

const SORTS = [
  { key: "featured", label: "Featured" },
  { key: "price_asc", label: "Price: Low→High" },
  { key: "price_desc", label: "Price: High→Low" },
  { key: "rating", label: "Rating" },
];
const DEFAULT_CATS = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];

// ---------- State ----------
const config = signal<any>(null);
const configError = signal("");
const items = signal<any[]>([]);
const total = signal(0);
const hasMore = signal(true);
const loading = signal(false);
const listError = signal("");
const category = signal("All");
const query = signal("");
const sort = signal("featured");
const sortOpen = signal(false);

const width = signal<number>(g.innerWidth || 390);
const vh = signal<number>(g.innerHeight || 800);
const scrollY = signal(0);

const selected = signal<any>(null);
const galleryIdx = signal(0);
const qty = signal(1);

const cart = signal<{ p: any; q: number }[]>([]);
const cartOpen = signal(false);
const promoInput = signal("");
const promoApplied = signal(false);
const promoMsg = signal("");
const checkingOut = signal(false);
const order = signal<any>(null);
const checkoutError = signal("");
const toast = signal("");

g.addEventListener?.("resize", () => {
  width.set(g.innerWidth || width());
  vh.set(g.innerHeight || vh());
});

// ---------- Layout math ----------
const cols = memo(() => (width() >= 1200 ? 4 : width() >= 900 ? 3 : 2));
const wide = memo(() => width() >= 900);
const PAD = 16;
const GAP = 12;
const INFO_H = 136;
const cardW = memo(() => Math.floor((Math.min(width(), 1280) - PAD * 2 - GAP * (cols() - 1)) / cols()));
const rowH = memo(() => cardW() + INFO_H + GAP);
const heroH = memo(() => (wide() ? 280 : 190));
const headerEst = memo(() => heroH() + 90);

const rows = memo(() => {
  const list = items();
  const c = cols();
  const out: any[][] = [];
  for (let i = 0; i < list.length; i += c) out.push(list.slice(i, i + c));
  return out;
});
// Quantized window (multiples of 4 rows) so scroll only re-renders on chunk boundaries
const winStart = memo(() => {
  const top = scrollY() - headerEst() - vh();
  return Math.max(0, Math.floor(top / rowH() / 4) * 4);
});
const winEnd = memo(() => {
  const bottom = scrollY() - headerEst() + vh() * 2;
  return Math.min(rows().length, Math.max(8, Math.ceil(bottom / rowH() / 4) * 4 + 4));
});
const visibleRows = memo(() => {
  const s = winStart();
  return rows().slice(s, winEnd()).map((r, i) => ({ r, idx: s + i }));
});

// ---------- Cart math ----------
const cartCount = memo(() => cart().reduce((n, l) => n + l.q, 0));
const subtotal = memo(() => cart().reduce((n, l) => n + l.p.priceCents * l.q, 0));
const discount = memo(() => (promoApplied() && config() ? Math.round((subtotal() * config().discountPct) / 100) : 0));
const tax = memo(() => Math.round((subtotal() - discount()) * (config()?.taxRate ?? 0)));
const grandTotal = memo(() => subtotal() - discount() + tax());

let toastTimer: any = null;
function showToast(msg: string) {
  toast.set(msg);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(""), 1800);
}
function addToCart(p: any, n = 1) {
  order.set(null);
  cart.update((lines) => {
    const i = lines.findIndex((l) => l.p.id === p.id);
    if (i < 0) return [...lines, { p, q: n }];
    return lines.map((l, j) => (j === i ? { p: l.p, q: l.q + n } : l));
  });
  showToast(`Added ${n} × ${p.title}`);
}
function setLineQty(id: string, q: number) {
  cart.update((lines) => (q <= 0 ? lines.filter((l) => l.p.id !== id) : lines.map((l) => (l.p.id === id ? { p: l.p, q } : l))));
}

// ---------- Data loading ----------
let reqId = 0;
let seen = new Set<string>();
let scrollRef: any = null;

async function loadConfig() {
  configError.set("");
  try {
    config.set(await api("/api/v1/evercart/config"));
  } catch (e: any) {
    configError.set(String(e?.message || e));
  }
}

async function loadPage(reset: boolean) {
  if (!reset && (loading() || !hasMore())) return;
  const id = ++reqId;
  if (reset) {
    seen = new Set();
    items.set([]);
    hasMore.set(true);
    scrollY.set(0);
    try { scrollRef?.scrollTo?.({ x: 0, y: 0, top: 0, left: 0, animated: false }); } catch {}
  }
  const offset = reset ? 0 : items().length;
  loading.set(true);
  listError.set("");
  try {
    const res = await api(
      `/api/v1/evercart/products?offset=${offset}&limit=40&category=${enc(category())}&q=${enc(query())}&sort=${enc(sort())}`
    );
    if (id !== reqId) return;
    const fresh = (res.items || []).filter((p: any) => !seen.has(p.id) && (seen.add(p.id), true));
    items.update((a) => [...a, ...fresh]);
    total.set(res.total ?? 0);
    hasMore.set(!!res.hasMore && fresh.length > 0);
  } catch (e: any) {
    if (id === reqId) listError.set(String(e?.message || e));
  } finally {
    if (id === reqId) loading.set(false);
  }
}

let searchTimer: any = null;
function onSearch(v: any) {
  const text = readText(v);
  if (text === query()) return;
  query.set(text);
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadPage(true), 300);
}
function pickCategory(c: string) {
  if (c === category()) return;
  category.set(c);
  loadPage(true);
}
function pickSort(k: string) {
  sortOpen.set(false);
  if (k === sort()) return;
  sort.set(k);
  loadPage(true);
}

function onGridScroll(e: any) {
  const ev = e?.nativeEvent ?? e;
  const y = ev?.contentOffset?.y ?? ev?.target?.scrollTop ?? ev?.scrollTop ?? ev?.y;
  if (typeof y !== "number") return;
  scrollY.set(y);
  const lh = ev?.layoutMeasurement?.height ?? ev?.target?.clientHeight;
  if (lh && lh !== vh()) vh.set(lh);
  const ch = ev?.contentSize?.height ?? ev?.target?.scrollHeight ?? headerEst() + rows().length * rowH();
  if (y + vh() > ch - vh() * 1.5) loadPage(false);
}

async function openProduct(p: any) {
  selected.set(p);
  galleryIdx.set(0);
  qty.set(1);
  try {
    const full = await api(`/api/v1/evercart/products/${enc(p.id)}`);
    if (selected()?.id === p.id) selected.set({ ...p, ...full });
  } catch {}
}

function applyPromo() {
  const code = promoInput().trim().toUpperCase();
  const valid = String(config()?.discountCode || "").toUpperCase();
  if (code && code === valid) {
    promoApplied.set(true);
    promoMsg.set(`${valid} applied — ${config().discountPct}% off`);
  } else {
    promoApplied.set(false);
    promoMsg.set(code ? "Invalid promo code" : "Enter a promo code");
  }
}

async function checkout() {
  if (!cart().length || checkingOut()) return;
  checkingOut.set(true);
  checkoutError.set("");
  try {
    const body: any = { items: cart().map((l) => ({ productId: l.p.id, quantity: l.q })) };
    if (promoApplied()) body.promoCode = config()?.discountCode;
    const res = await api("/api/v1/evercart/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    order.set(res);
    cart.set([]);
    promoApplied.set(false);
    promoInput.set("");
    promoMsg.set("");
  } catch (e: any) {
    checkoutError.set(String(e?.message || e));
  } finally {
    checkingOut.set(false);
  }
}

// ---------- Components ----------
function Badge(props: { label: string }) {
  const tone =
    props.label === "New" ? "bg-emerald-600 text-white" : props.label === "Best Seller" ? "bg-amber-400 text-black" : "bg-primary text-primary-foreground";
  return (
    <View class={`absolute top-2 left-2 px-2 py-1 rounded-md ${tone}`}>
      <Text class="text-xs font-bold">{props.label}</Text>
    </View>
  );
}

function Stars(props: { rating: number; count: number }) {
  const r = Math.max(0, Math.min(5, Math.round(props.rating || 0)));
  return (
    <Text class="text-xs text-muted-foreground">
      <Text class="text-amber-500">{"★".repeat(r) + "☆".repeat(5 - r)}</Text>
      {` ${(props.rating || 0).toFixed(1)} (${props.count ?? 0})`}
    </Text>
  );
}

function ProductCard(props: { p: any; w: number; eager: boolean }) {
  const p = props.p;
  const out = p.inStock === false;
  return (
    <View testID={`product-card-${p.id}`} class="rounded-xl bg-card border border-border overflow-hidden" style={{ width: props.w }}>
      <View role="button" accessibilityLabel={p.title} onPress={() => openProduct(p)}>
        <View class="w-full bg-muted" style={{ height: props.w, backgroundColor: (p.accentHex || "#888888") + "22" }}>
          <Image
            src={bmp(p.id, "main", 256)}
            resizeMode="cover"
            loading={props.eager ? "eager" : "lazy"}
            fetchPriority={props.eager ? "high" : "low"}
            decoding="async"
            class="w-full h-full object-cover"
            style={{ width: props.w, height: props.w }}
            alt={p.title}
          />
          {p.badge ? <Badge label={p.badge} /> : null}
          {out ? (
            <View class="absolute bottom-2 right-2 px-2 py-1 rounded-md bg-black/70">
              <Text class="text-xs text-white">Sold out</Text>
            </View>
          ) : null}
        </View>
        <View class="px-3 pt-2 gap-1" style={{ height: 82 }}>
          <Text class="text-xs uppercase tracking-wide text-muted-foreground" numberOfLines={1}>{p.brand}</Text>
          <Text class="text-sm font-semibold text-foreground leading-tight" numberOfLines={2}>{p.title}</Text>
          <Stars rating={p.rating} count={p.reviewCount} />
        </View>
      </View>
      <View class="flex-row items-center justify-between px-3 pb-3" style={{ height: 48 }}>
        <Text class="text-base font-bold text-foreground">{money(p.priceCents)}</Text>
        <View
          testID={`btn-quick-add-${p.id}`}
          role="button"
          accessibilityLabel={`Add ${p.title} to cart`}
          onPress={() => !out && addToCart(p, 1)}
          class={`px-3 py-2 rounded-lg ${out ? "bg-muted" : "bg-primary"}`}
        >
          <Text class={`text-sm font-semibold ${out ? "text-muted-foreground" : "text-primary-foreground"}`}>Add</Text>
        </View>
      </View>
    </View>
  );
}

function Hero() {
  return (
    <View testID="hero-banner" class="rounded-2xl overflow-hidden bg-muted" style={{ height: heroH() }}>
      {() => {
        const c = config();
        if (!c) {
          const err = configError();
          return (
            <View class="flex-1 items-center justify-center gap-2">
              <Text class="text-muted-foreground">{err ? `Couldn't load store: ${err}` : "Loading store…"}</Text>
              {err ? (
                <View role="button" onPress={loadConfig} class="px-3 py-2 rounded-lg bg-primary">
                  <Text class="text-primary-foreground">Retry</Text>
                </View>
              ) : null}
            </View>
          );
        }
        return (
          <View class="flex-1">
            <Image src={asset(c.heroBanner.imageUrl, 512)} loading="eager" fetchPriority="high" resizeMode="cover" class="absolute inset-0 w-full h-full object-cover" style={{ width: "100%", height: heroH() }} alt="Hero" />
            <View class="absolute inset-0 bg-black/45 p-6 justify-end gap-1">
              <Text class="text-xs font-bold uppercase tracking-widest text-white/80">{`Featured · ${c.featuredCategory}`}</Text>
              <Text class="text-2xl font-extrabold text-white">{c.heroBanner.title}</Text>
              <Text class="text-sm text-white/90">{c.heroBanner.subtitle}</Text>
              <View role="button" testID="hero-shop" onPress={() => pickCategory(c.featuredCategory)} class="mt-2 self-start px-4 py-2 rounded-full bg-white">
                <Text class="text-sm font-semibold text-black">{`Shop ${c.featuredCategory}`}</Text>
              </View>
            </View>
          </View>
        );
      }}
    </View>
  );
}

function Chips() {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} class="py-3">
      {() => {
        const cur = category();
        const cats: string[] = config()?.categories ?? DEFAULT_CATS;
        return (
          <View class="flex-row gap-2">
            {cats.map((c) => (
              <View
                testID={`cat-chip-${c.toLowerCase()}`}
                role="button"
                accessibilityState={{ selected: cur === c }}
                onPress={() => pickCategory(c)}
                class={`px-4 py-2 rounded-full border ${cur === c ? "bg-primary border-primary" : "bg-card border-border"}`}
              >
                <Text class={`text-sm font-medium ${cur === c ? "text-primary-foreground" : "text-foreground"}`}>{c}</Text>
              </View>
            ))}
          </View>
        );
      }}
    </ScrollView>
  );
}

function TopBar() {
  return (
    <View class="px-4 pt-3 pb-2 gap-2 bg-background border-b border-border">
      <View class="flex-row items-center gap-3">
        <Text class="text-2xl font-extrabold text-foreground">EverCart</Text>
        <View class="flex-1" />
        <View testID="select-sort" role="button" accessibilityLabel="Sort" onPress={() => sortOpen.update((v) => !v)} class="flex-row items-center gap-1 px-3 py-2 rounded-lg bg-card border border-border">
          <Text class="text-sm text-foreground">{() => SORTS.find((s) => s.key === sort())?.label}</Text>
          <Text class="text-xs text-muted-foreground">{() => (sortOpen() ? "▲" : "▼")}</Text>
        </View>
        <View testID="btn-open-cart" role="button" accessibilityLabel="Open cart" onPress={() => cartOpen.set(true)} class="flex-row items-center gap-2 px-3 py-2 rounded-lg bg-primary">
          <Text class="text-primary-foreground text-base">🛒</Text>
          <View class="min-w-6 px-2 rounded-full bg-background items-center">
            <Text testID="cart-badge" class="text-xs font-bold text-foreground">{() => String(cartCount())}</Text>
          </View>
        </View>
      </View>
      <TextInput testID="input-search" accessibilityLabel="Search products" placeholder="Search products, brands…" value={query()} onChangeText={onSearch} onInput={onSearch} class="px-3 py-2 rounded-lg bg-card border border-border text-foreground" />
      {() => {
        if (!sortOpen()) return null;
        const cur = sort();
        return (
          <View class="flex-row flex-wrap gap-2">
            {SORTS.map((s) => (
              <View testID={`sort-option-${s.key}`} role="button" onPress={() => pickSort(s.key)} class={`px-3 py-1 rounded-md border ${cur === s.key ? "bg-primary border-primary" : "bg-card border-border"}`}>
                <Text class={`text-sm ${cur === s.key ? "text-primary-foreground" : "text-foreground"}`}>{s.label}</Text>
              </View>
            ))}
          </View>
        );
      }}
    </View>
  );
}

function Footer() {
  return (
    <View class="items-center py-6 gap-2">
      {() =>
        listError() ? (
          <View role="button" testID="btn-retry" onPress={() => loadPage(!items().length)} class="px-4 py-2 rounded-lg bg-destructive">
            <Text class="text-white">{`Error: ${listError()} — Retry`}</Text>
          </View>
        ) : loading() ? (
          <Text class="text-muted-foreground">Loading more…</Text>
        ) : hasMore() ? (
          <View testID="btn-load-more" role="button" onPress={() => loadPage(false)} class="px-4 py-2 rounded-lg bg-card border border-border">
            <Text class="text-foreground">Load more</Text>
          </View>
        ) : (
          <Text class="text-muted-foreground">{items().length ? `You've seen all ${items().length} items` : "No products match your search"}</Text>
        )
      }
    </View>
  );
}

function Storefront() {
  return (
    <View testID="screen-storefront" class="flex-1 bg-background">
      <TopBar />
      <ScrollView testID="product-grid" role="list" ref={(r: any) => (scrollRef = r)} onScroll={onGridScroll} scrollEventThrottle={16} class="flex-1">
        <View class="self-center w-full" style={{ maxWidth: 1280, paddingLeft: PAD, paddingRight: PAD, paddingTop: PAD }}>
          <Hero />
          <Chips />
          <Text class="text-sm text-muted-foreground pb-2">{() => (loading() && !items().length ? "Loading products…" : `${total()} products · ${category()}`)}</Text>
          {() => {
            const rh = rowH();
            const w = cardW();
            const s = winStart();
            const vis = visibleRows();
            const after = Math.max(0, rows().length - winEnd());
            return (
              <View>
                <View style={{ height: s * rh }} />
                {vis.map(({ r, idx }) => (
                  <View class="flex-row gap-3" style={{ height: rh - GAP, marginBottom: GAP }}>
                    {r.map((p: any) => <ProductCard p={p} w={w} eager={idx < 3} />)}
                  </View>
                ))}
                <View style={{ height: after * rh }} />
              </View>
            );
          }}
          <Footer />
        </View>
      </ScrollView>
    </View>
  );
}

function Pdp() {
  return (
    <View testID="screen-pdp" class="absolute inset-0 bg-background">
      <View class="flex-row items-center gap-3 px-4 py-3 border-b border-border">
        <View testID="btn-pdp-back" role="button" accessibilityLabel="Back" onPress={() => selected.set(null)} class="px-3 py-2 rounded-lg bg-card border border-border">
          <Text class="text-foreground">← Back</Text>
        </View>
        <Text class="flex-1 font-semibold text-foreground" numberOfLines={1}>{() => selected()?.brand || ""}</Text>
        <View role="button" testID="btn-pdp-open-cart" onPress={() => cartOpen.set(true)} class="px-3 py-2 rounded-lg bg-primary">
          <Text class="text-primary-foreground">{() => `🛒 ${cartCount()}`}</Text>
        </View>
      </View>
      <ScrollView class="flex-1">
        {() => {
          const p = selected();
          if (!p) return null;
          const gs = Math.min(wide() ? 560 : width() - 32, 560);
          const out = p.inStock === false;
          return (
            <View class={`self-center w-full p-4 gap-6 ${wide() ? "flex-row" : ""}`} style={{ maxWidth: 1200 }}>
              <View class="gap-3" style={{ width: gs }}>
                <View class="rounded-2xl overflow-hidden bg-muted" style={{ width: gs, height: gs }}>
                  {() => {
                    const i = galleryIdx();
                    return <Image testID="pdp-main-image" src={bmp(p.id, VIEWS[i], 512)} loading="eager" fetchPriority="high" resizeMode="cover" class="w-full h-full object-cover" style={{ width: gs, height: gs }} alt={`${p.title} view ${i + 1}`} />;
                  }}
                </View>
                {() => {
                  const cur = galleryIdx();
                  return (
                    <View class="flex-row gap-3">
                      {VIEWS.map((v, i) => (
                        <View testID={`pdp-thumb-${i}`} role="button" accessibilityLabel={`Gallery image ${i + 1}`} onPress={() => galleryIdx.set(i)} class={`rounded-lg overflow-hidden border-2 ${cur === i ? "border-primary" : "border-border"}`}>
                          <Image src={bmp(p.id, v, 512)} resizeMode="cover" class="object-cover" style={{ width: 72, height: 72 }} alt={`Thumbnail ${i + 1}`} />
                        </View>
                      ))}
                    </View>
                  );
                }}
              </View>
              <View class="flex-1 gap-3">
                <Text class="text-2xl font-extrabold text-foreground">{p.title}</Text>
                <Text class="text-sm text-muted-foreground">{`SKU ${p.sku} · ${p.category}`}</Text>
                <Stars rating={p.rating} count={p.reviewCount} />
                <Text class="text-3xl font-bold text-foreground">{money(p.priceCents)}</Text>
                <Text class={`text-sm font-semibold ${out ? "text-destructive" : "text-emerald-600"}`}>{out ? "● Out of stock" : "● In stock"}</Text>
                <Text class="text-base text-foreground leading-relaxed">{p.description || p.summary || ""}</Text>
                <View class="rounded-xl border border-border overflow-hidden">
                  {(p.specs || []).map((s: any, i: number) => (
                    <View class={`flex-row px-3 py-2 ${i % 2 ? "bg-card" : "bg-muted"}`}>
                      <Text class="w-1/3 text-sm text-muted-foreground">{s.label}</Text>
                      <Text class="flex-1 text-sm text-foreground">{s.value}</Text>
                    </View>
                  ))}
                </View>
                <View class="flex-row items-center gap-3 pt-2">
                  <View testID="pdp-qty-dec" role="button" accessibilityLabel="Decrease quantity" onPress={() => qty.update((n) => Math.max(1, n - 1))} class="w-10 h-10 items-center justify-center rounded-lg bg-card border border-border">
                    <Text class="text-lg text-foreground">−</Text>
                  </View>
                  <Text testID="pdp-qty-value" class="w-8 text-center text-lg font-semibold text-foreground">{() => String(qty())}</Text>
                  <View testID="pdp-qty-inc" role="button" accessibilityLabel="Increase quantity" onPress={() => qty.update((n) => Math.min(99, n + 1))} class="w-10 h-10 items-center justify-center rounded-lg bg-card border border-border">
                    <Text class="text-lg text-foreground">+</Text>
                  </View>
                  <View testID="btn-pdp-add-cart" role="button" onPress={() => !out && addToCart(selected() || p, qty())} class={`flex-1 h-12 items-center justify-center rounded-xl ${out ? "bg-muted" : "bg-primary"}`}>
                    <Text class={`font-bold ${out ? "text-muted-foreground" : "text-primary-foreground"}`}>{out ? "Out of stock" : "Add to Cart"}</Text>
                  </View>
                </View>
              </View>
            </View>
          );
        }}
      </ScrollView>
    </View>
  );
}

function Row(props: { label: string; value: string; strong?: boolean; testID?: string; tone?: string }) {
  const c = `${props.strong ? "text-lg font-bold" : "text-sm"} ${props.tone || "text-foreground"}`;
  return (
    <View class="flex-row justify-between">
      <Text class={c}>{props.label}</Text>
      <Text testID={props.testID} class={c}>{props.value}</Text>
    </View>
  );
}

function CartLines() {
  return (
    <View class="p-4 gap-3">
      {() => {
        const o = order();
        return o ? (
          <View testID="order-confirmation" class="rounded-xl p-4 bg-emerald-600 gap-1">
            <Text class="text-white font-bold text-lg">Order confirmed 🎉</Text>
            <Text testID="order-confirmation-id" class="text-white font-mono text-base">{String(o.orderId)}</Text>
            <Text class="text-white/90 text-sm">{`Total charged ${money(o.totalCents)}${o.promoApplied ? ` · saved ${money(o.discountCents)}` : ""}`}</Text>
          </View>
        ) : null;
      }}
      {() => {
        const lines = cart();
        if (!lines.length) return order() ? null : <Text class="text-center text-muted-foreground py-8">Your cart is empty.</Text>;
        return (
          <View class="gap-3">
            {lines.map((l) => (
              <View testID={`cart-line-${l.p.id}`} class="flex-row gap-3 p-2 rounded-xl bg-card border border-border items-center">
                <Image src={bmp(l.p.id, "main", 256)} resizeMode="cover" class="rounded-lg bg-muted object-cover" style={{ width: 64, height: 64 }} alt={l.p.title} />
                <View class="flex-1 gap-1">
                  <Text class="text-sm font-semibold text-foreground" numberOfLines={2}>{l.p.title}</Text>
                  <Text class="text-xs text-muted-foreground">{`${money(l.p.priceCents)} each`}</Text>
                  <View class="flex-row items-center gap-2">
                    <View testID={`cart-dec-${l.p.id}`} role="button" onPress={() => setLineQty(l.p.id, l.q - 1)} class="w-8 h-8 items-center justify-center rounded-md bg-muted">
                      <Text class="text-foreground">−</Text>
                    </View>
                    <Text testID={`cart-qty-${l.p.id}`} class="w-6 text-center text-foreground">{String(l.q)}</Text>
                    <View testID={`cart-inc-${l.p.id}`} role="button" onPress={() => setLineQty(l.p.id, l.q + 1)} class="w-8 h-8 items-center justify-center rounded-md bg-muted">
                      <Text class="text-foreground">+</Text>
                    </View>
                  </View>
                </View>
                <View class="items-end gap-2">
                  <Text class="text-sm font-bold text-foreground">{money(l.p.priceCents * l.q)}</Text>
                  <View testID={`cart-remove-${l.p.id}`} role="button" accessibilityLabel={`Remove ${l.p.title}`} onPress={() => setLineQty(l.p.id, 0)} class="px-2 py-1 rounded-md">
                    <Text class="text-xs text-destructive">Remove</Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        );
      }}
    </View>
  );
}

function CartDrawer() {
  const w = wide();
  const onPromo = (v: any) => promoInput.set(readText(v));
  return (
    <View class={`absolute inset-0 ${w ? "flex-row justify-end" : "justify-end"}`}>
      <View class="absolute inset-0 bg-black/50" role="button" accessibilityLabel="Close cart" testID="cart-backdrop" onPress={() => cartOpen.set(false)} />
      <View testID="drawer-cart" role="dialog" accessibilityLabel="Shopping cart" class={`bg-background border-border ${w ? "h-full border-l" : "rounded-t-2xl border-t"}`} style={w ? { width: 420 } : { height: Math.round(vh() * 0.85) }}>
        <View class="flex-row items-center justify-between px-4 py-3 border-b border-border">
          <Text class="text-xl font-bold text-foreground">{() => `Your Cart (${cartCount()})`}</Text>
          <View testID="btn-close-cart" role="button" onPress={() => cartOpen.set(false)} class="px-3 py-1 rounded-lg bg-card border border-border">
            <Text class="text-foreground">✕</Text>
          </View>
        </View>
        <ScrollView class="flex-1">
          <CartLines />
        </ScrollView>
        <View class="p-4 gap-2 border-t border-border">
          <View class="flex-row gap-2">
            <TextInput testID="input-promo" accessibilityLabel="Promo code" placeholder="Promo code" autoCapitalize="characters" value={promoInput()} onChangeText={onPromo} onInput={onPromo} class="flex-1 px-3 py-2 rounded-lg bg-card border border-border text-foreground" />
            <View testID="btn-apply-promo" role="button" onPress={applyPromo} class="px-4 py-2 rounded-lg bg-card border border-primary items-center justify-center">
              <Text class="font-semibold text-primary">Apply</Text>
            </View>
          </View>
          {() => (promoMsg() ? <Text testID="promo-message" class={`text-xs ${promoApplied() ? "text-emerald-600" : "text-destructive"}`}>{promoMsg()}</Text> : null)}
          {() => (
            <View class="gap-2">
              <Row label="Subtotal" value={money(subtotal())} />
              {promoApplied() ? <Row label={`Discount (${config()?.discountCode})`} value={money(-discount())} tone="text-emerald-600" /> : null}
              <Row label={`Tax (${((config()?.taxRate ?? 0) * 100).toFixed(2)}%)`} value={money(tax())} />
              <Row label="Total" value={money(grandTotal())} strong testID="cart-total" />
            </View>
          )}
          {() => (checkoutError() ? <Text class="text-xs text-destructive">{`Checkout failed: ${checkoutError()}`}</Text> : null)}
          {() => {
            const has = cart().length > 0;
            return (
              <View testID="btn-checkout" role="button" onPress={checkout} class={`h-12 items-center justify-center rounded-xl ${has ? "bg-primary" : "bg-muted"}`}>
                <Text class={`font-bold ${has ? "text-primary-foreground" : "text-muted-foreground"}`}>{checkingOut() ? "Placing order…" : "Checkout"}</Text>
              </View>
            );
          }}
        </View>
      </View>
    </View>
  );
}

function App() {
  return (
    <View
      testID="app-root"
      class="flex-1 bg-background"
      onLayout={(e: any) => {
        const l = e?.nativeEvent?.layout ?? e?.layout;
        if (l?.width && l.width !== width()) width.set(l.width);
        if (l?.height && l.height !== vh()) vh.set(l.height);
      }}
    >
      {() => (cols(), <Storefront />)}
      {() => (selected() ? <Pdp /> : null)}
      {() => (cartOpen() ? <CartDrawer /> : null)}
      {() =>
        toast() ? (
          <View class="absolute bottom-6 left-0 right-0 items-center">
            <View testID="toast" class="px-4 py-2 rounded-full bg-foreground">
              <Text class="text-sm text-background">{toast()}</Text>
            </View>
          </View>
        ) : null
      }
    </View>
  );
}

// Kick off cold-launch requests in parallel, before mounting.
loadConfig();
loadPage(true);

mount(App);
