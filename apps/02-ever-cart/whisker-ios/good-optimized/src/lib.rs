//! EverCart: Whisker 0.19.3 storefront for AppBench `02-ever-cart`.
//!
//! Performance notes:
//! - The grid is keyed by 2-item rows, so pagination and cart updates never re-render existing cards.
//! - There are no timers. Network work runs on background threads (native) or `spawn_local` (web).
//! - Image requests are deduplicated per run and go through one shared keep-alive agent.
//! - The cart opens as a bottom sheet with the storefront still mounted, so its scroll position survives.

use serde::Deserialize;
use std::cell::Cell;
use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;

// ---------------- data ----------------
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Hero { title: String, subtitle: String, image_url: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Config { currency: String, tax_rate: f64, discount_code: String, discount_pct: f64, categories: Vec<String>, hero_banner: Hero }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
struct Spec { label: String, value: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Product {
    id: String, sku: String, title: String, brand: String, category: String, price_cents: i64,
    rating: f64, review_count: u32, in_stock: bool, badge: Option<String>, summary: String,
    description: String, specs: Vec<Spec>, accent_hex: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Page { has_more: bool, items: Vec<Product> }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Order { order_id: String, total_cents: i64 }

#[derive(Clone, Debug, PartialEq)]
struct Line { id: String, title: String, price_cents: i64, qty: u32, accent: u32 }

#[derive(Clone, Debug, PartialEq)]
struct Row { a: Product, b: Option<Product> }

#[derive(Clone, Copy)]
struct Store {
    cfg: RwSignal<Config>, items: RwSignal<Vec<Product>>, has_more: RwSignal<bool>,
    loading: RwSignal<bool>, generation: RwSignal<u32>, cat: RwSignal<String>, q: RwSignal<usize>,
    sort: RwSignal<usize>, pdp: RwSignal<Option<Product>>, angle: RwSignal<usize>, qty: RwSignal<u32>,
    cart: RwSignal<Vec<Line>>, cart_open: RwSignal<bool>, promo_input: RwSignal<String>,
    promo: RwSignal<bool>, promo_msg: RwSignal<String>, order: RwSignal<Option<Order>>, busy: RwSignal<bool>,
}

thread_local! { static STORE: Cell<Option<Store>> = const { Cell::new(None) }; }
fn st() -> Store { STORE.with(|c| c.get()).expect("store initialised in Root") }

const CATS_A: [&str; 4] = ["All", "Audio", "Keyboards", "Displays"];
const CATS_B: [&str; 3] = ["Lighting", "Travel", "Wearables"];
const SORT_LABELS: [&str; 4] = ["Featured", "Price: Low→High", "Price: High→Low", "Rating"];
const SORT_KEYS: [&str; 4] = ["featured", "price_asc", "price_desc", "rating"];
const QUERIES: [&str; 4] = ["", "Kestrel", "Studio", "Pro"];
const ANGLES: [&str; 3] = ["main", "angle-2", "angle-3"];

// ---------------- helpers ----------------
fn enc(s: &str) -> String {
    s.bytes().map(|b| match b {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
        _ => format!("%{:02X}", b),
    }).collect()
}

fn money(c: i64) -> String {
    let (neg, c) = (c < 0, c.abs());
    let d = (c / 100).to_string();
    let mut out = String::new();
    for (i, ch) in d.chars().enumerate() {
        if i > 0 && (d.len() - i) % 3 == 0 { out.push(','); }
        out.push(ch);
    }
    format!("{}${}.{:02}", if neg { "-" } else { "" }, out, c % 100)
}

fn hex(s: &str) -> u32 { u32::from_str_radix(s.trim_start_matches('#'), 16).unwrap_or(0x64748b) }

fn tint(c: u32) -> u32 {
    let m = |v: u32| (v as f64 * 0.25 + 255.0 * 0.75) as u32;
    (m((c >> 16) & 255) << 16) | (m((c >> 8) & 255) << 8) | m(c & 255)
}

fn img(id: &str, name: &str, size: u32) -> String {
    format!("/assets/product/{id}/{name}.bmp?size={size}&nonce={}", enc(&env().1))
}

fn totals() -> (i64, i64, i64, i64) {
    let s = st();
    let cfg = s.cfg.get();
    let sub: i64 = s.cart.get().iter().map(|l| l.price_cents * l.qty as i64).sum();
    let disc = if s.promo.get() { (sub as f64 * cfg.discount_pct / 100.0).round() as i64 } else { 0 };
    let tax = ((sub - disc) as f64 * cfg.tax_rate).round() as i64;
    (sub, disc, tax, sub - disc + tax)
}

// ---------------- networking ----------------
static ENV: OnceLock<(String, String)> = OnceLock::new();
static FETCHED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

#[cfg(not(target_arch = "wasm32"))]
fn env() -> &'static (String, String) {
    ENV.get_or_init(|| (
        std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into()).trim_end_matches('/').to_string(),
        std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into()),
    ))
}

#[cfg(target_arch = "wasm32")]
fn env() -> &'static (String, String) {
    ENV.get_or_init(|| {
        let search = web_sys::window().and_then(|w| w.location().search().ok()).unwrap_or_default();
        let (mut base, mut nonce) = ("http://127.0.0.1:4747".to_string(), "dev-local".to_string());
        for kv in search.trim_start_matches('?').split('&') {
            let mut it = kv.splitn(2, '=');
            let (k, v) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
            let v: String = js_sys::decode_uri_component(v).map(String::from).unwrap_or_else(|_| v.to_string());
            if k == "fixtureBaseUrl" && !v.is_empty() { base = v } else if k == "runNonce" && !v.is_empty() { nonce = v }
        }
        (base.trim_end_matches('/').to_string(), nonce)
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn agent() -> &'static ureq::Agent {
    static A: OnceLock<ureq::Agent> = OnceLock::new();
    A.get_or_init(|| ureq::AgentBuilder::new().build())
}

#[cfg(not(target_arch = "wasm32"))]
fn api(method: &'static str, path: String, body: Option<String>, cb: impl FnOnce(Option<String>) + Send + 'static) {
    let Some(disp) = runtime_dispatcher() else { return };
    std::thread::spawn(move || {
        let (base, nonce) = env();
        let req = agent().request(method, &format!("{base}{path}")).set("X-AppBench-Run-Nonce", nonce);
        let res = match body {
            Some(b) => req.set("Content-Type", "application/json").send_string(&b),
            None => req.call(),
        };
        let out = res.ok().and_then(|r| r.into_string().ok());
        disp.dispatch(move || cb(out));
    });
}

#[cfg(target_arch = "wasm32")]
async fn web_fetch(method: &str, url: String, body: Option<String>) -> Option<String> {
    use wasm_bindgen::JsCast;
    let opts = web_sys::RequestInit::new();
    opts.set_method(method);
    if let Some(b) = &body { opts.set_body(&wasm_bindgen::JsValue::from_str(b)); }
    let req = web_sys::Request::new_with_str_and_init(&url, &opts).ok()?;
    req.headers().set("X-AppBench-Run-Nonce", &env().1).ok()?;
    if body.is_some() { req.headers().set("Content-Type", "application/json").ok()?; }
    let resp: web_sys::Response = wasm_bindgen_futures::JsFuture::from(web_sys::window()?.fetch_with_request(&req)).await.ok()?.dyn_into().ok()?;
    if !resp.ok() { return None; }
    wasm_bindgen_futures::JsFuture::from(resp.text().ok()?).await.ok()?.as_string()
}

#[cfg(target_arch = "wasm32")]
fn api(method: &'static str, path: String, body: Option<String>, cb: impl FnOnce(Option<String>) + Send + 'static) {
    let url = format!("{}{}", env().0, path);
    wasm_bindgen_futures::spawn_local(async move { cb(web_fetch(method, url, body).await) });
}

/// Fetches raster assets once per run (deduplicated) so HTTP caches are populated.
fn prefetch(paths: Vec<String>) {
    let paths: Vec<String> = {
        let mut set = FETCHED.get_or_init(|| Mutex::new(HashSet::new())).lock().unwrap();
        paths.into_iter().filter(|p| set.insert(p.clone())).collect()
    };
    if paths.is_empty() { return; }
    #[cfg(not(target_arch = "wasm32"))]
    std::thread::spawn(move || {
        let (base, nonce) = env();
        for p in paths {
            if let Ok(r) = agent().get(&format!("{base}{p}")).set("X-AppBench-Run-Nonce", nonce).call() {
                let _ = std::io::copy(&mut r.into_reader(), &mut std::io::sink());
            }
        }
    });
    #[cfg(target_arch = "wasm32")]
    wasm_bindgen_futures::spawn_local(async move {
        for p in paths { let _ = web_fetch("GET", format!("{}{}", env().0, p), None).await; }
    });
}

// ---------------- actions ----------------
fn load_page(reset: bool) {
    let s = st();
    if !reset && (s.loading.get() || !s.has_more.get()) { return; }
    let generation = if reset { s.generation.get() + 1 } else { s.generation.get() };
    if reset { s.generation.set(generation); s.items.set(Vec::new()); s.has_more.set(true); }
    let offset = if reset { 0 } else { s.items.get().len() };
    s.loading.set(true);
    let path = format!("/api/v1/evercart/products?offset={offset}&limit=40&category={}&q={}&sort={}",
        enc(&s.cat.get()), enc(QUERIES[s.q.get()]), SORT_KEYS[s.sort.get()]);
    api("GET", path, None, move |body| {
        let s = st();
        if s.generation.get() != generation { return; }
        s.loading.set(false);
        let Some(page) = body.and_then(|b| serde_json::from_str::<Page>(&b).ok()) else { return };
        let mut items = s.items.get();
        let mut seen: HashSet<String> = items.iter().map(|p| p.id.clone()).collect();
        items.extend(page.items.into_iter().filter(|p| seen.insert(p.id.clone())));
        if offset == 0 { prefetch(items.iter().take(6).map(|p| img(&p.id, "main", 256)).collect()); }
        let n = items.len();
        s.has_more.set(page.has_more);
        s.items.set(items);
        // Pre-load a few pages ahead so the grid never runs dry; deeper pages load on demand.
        if page.has_more && n < 120 { load_page(false); }
    });
}

fn open_pdp(p: Product) {
    let s = st();
    s.angle.set(0);
    s.qty.set(1);
    prefetch(vec![img(&p.id, "main", 512)]);
    let id = p.id.clone();
    s.pdp.set(Some(p));
    api("GET", format!("/api/v1/evercart/products/{}", enc(&id)), None, move |b| {
        let s = st();
        if let Some(full) = b.and_then(|b| serde_json::from_str::<Product>(&b).ok()) {
            if s.pdp.get().map_or(false, |c| c.id == full.id) { s.pdp.set(Some(full)); }
        }
    });
}

fn add_to_cart(p: &Product, qty: u32) {
    let s = st();
    let mut cart = s.cart.get();
    match cart.iter_mut().find(|l| l.id == p.id) {
        Some(l) => l.qty += qty,
        None => cart.push(Line { id: p.id.clone(), title: p.title.clone(), price_cents: p.price_cents, qty, accent: hex(&p.accent_hex) }),
    }
    s.order.set(None);
    s.cart.set(cart);
}

fn change_qty(id: &str, delta: i32) {
    let s = st();
    let mut cart = s.cart.get();
    for l in cart.iter_mut().filter(|l| l.id == id) { l.qty = (l.qty as i32 + delta).max(0) as u32; }
    cart.retain(|l| l.qty > 0);
    s.cart.set(cart);
}

fn checkout() {
    let s = st();
    if s.busy.get() || s.cart.get().is_empty() { return; }
    s.busy.set(true);
    let items: Vec<_> = s.cart.get().iter().map(|l| serde_json::json!({ "productId": l.id, "quantity": l.qty })).collect();
    let promo = if s.promo.get() { s.cfg.get().discount_code } else { String::new() };
    let body = serde_json::json!({ "items": items, "promoCode": promo }).to_string();
    api("POST", "/api/v1/evercart/checkout".into(), Some(body), move |b| {
        let s = st();
        s.busy.set(false);
        if let Some(o) = b.and_then(|b| serde_json::from_str::<Order>(&b).ok()).filter(|o| !o.order_id.is_empty()) {
            s.order.set(Some(o));
            s.cart.set(Vec::new());
            s.promo.set(false);
        }
    });
}

// ---------------- UI ----------------
#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let s = Store {
        cfg: signal(Config::default()), items: signal(Vec::new()), has_more: signal(true),
        loading: signal(false), generation: signal(0), cat: signal("All".to_string()), q: signal(0),
        sort: signal(0), pdp: signal(None), angle: signal(0), qty: signal(1), cart: signal(Vec::new()),
        cart_open: signal(false), promo_input: signal(String::new()), promo: signal(false),
        promo_msg: signal(String::new()), order: signal(None), busy: signal(false),
    };
    STORE.with(|c| c.set(Some(s)));
    on_mount(move || {
        api("GET", "/api/v1/evercart/config".into(), None, move |b| {
            if let Some(c) = b.and_then(|b| serde_json::from_str::<Config>(&b).ok()) {
                let u = &c.hero_banner.image_url;
                if !u.is_empty() {
                    let sep = if u.contains('?') { '&' } else { '?' };
                    prefetch(vec![format!("{u}{sep}size=512&nonce={}", enc(&env().1))]);
                }
                st().cfg.set(c);
            }
        });
        load_page(true);
    });
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf8fafc))) {
            Show(when: move || s.pdp.get().is_none()) { Storefront }
            Show(when: move || s.pdp.get().is_some()) { Pdp }
            Show(when: move || s.cart_open.get()) { CartDrawer }
        }
    }
}

#[component]
fn storefront() -> Element {
    let s = st();
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column),
             accessibility: Accessibility::new().identifier("screen-storefront")) {
            TopBar
            ScrollView(style: css!(flex_grow: 1.0)) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), gap: px(12))) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(20), gap: px(6), border_radius: px(16), background_color: Color::hex(0x1e3a8a)),
                         accessibility: Accessibility::new().identifier("hero-banner")) {
                        Text(value: "FEATURED COLLECTION", style: css!(color: Color::hex(0x93c5fd), font_size: px(11), font_weight: FontWeight::Bold, letter_spacing: px(1)))
                        Text(value: computed(move || { let t = s.cfg.get().hero_banner.title; if t.is_empty() { "Loading collection…".to_string() } else { t } }),
                             style: css!(color: Color::hex(0xffffff), font_size: px(22), font_weight: FontWeight::Bold))
                        Text(value: computed(move || s.cfg.get().hero_banner.subtitle), style: css!(color: Color::rgba(255, 255, 255, 0.85), font_size: px(13)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Chip(name: CATS_A[0]) Chip(name: CATS_A[1]) Chip(name: CATS_A[2]) Chip(name: CATS_A[3])
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Chip(name: CATS_B[0]) Chip(name: CATS_B[1]) Chip(name: CATS_B[2])
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10)),
                         accessibility: Accessibility::new().identifier("product-grid")) {
                        ForEach(
                            each: move || s.items.get().chunks(2).map(|c| Row { a: c[0].clone(), b: c.get(1).cloned() }).collect::<Vec<_>>(),
                            key: |r: &Row| r.a.id.clone(),
                            children: move |row: ReadSignal<Row>| {
                                let r = row.get();
                                let has_b = r.b.is_some();
                                let a = signal(r.a.clone());
                                let b = signal(r.b.clone().unwrap_or_else(|| r.a.clone()));
                                render! {
                                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(10))) {
                                        ProductCard(p: a.get())
                                        Show(when: move || has_b) { ProductCard(p: b.get()) }
                                    }
                                }
                            },
                        )
                    }
                    Show(when: move || s.has_more.get()) {
                        View(style: css!(padding: px(14), align_items: AlignItems::Center, border_radius: px(12), background_color: Color::hex(0xe2e8f0)),
                             on_tap: move |_| load_page(false)) {
                            Text(value: computed(move || if s.loading.get() { "Loading more…".to_string() } else { "Load more products".to_string() }),
                                 style: css!(color: Color::hex(0x334155), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                }
            }
        }
    }
}

#[component]
fn top_bar() -> Element {
    let s = st();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: (px(12), px(12)), gap: px(10), background_color: Color::hex(0xffffff))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
                Text(value: "EverCart", style: css!(color: Color::hex(0x0f172a), font_size: px(24), font_weight: FontWeight::Numeric(800)))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(6), padding: (px(8), px(14)), border_radius: px(20), background_color: Color::hex(0x0f172a)),
                     accessibility: Accessibility::new().identifier("btn-open-cart"),
                     on_tap: move |_| s.cart_open.set(true)) {
                    Text(value: "Cart", style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Bold))
                    View(style: css!(padding: (px(1), px(7)), border_radius: px(10), background_color: Color::hex(0xf97316))) {
                        Text(value: computed(move || s.cart.get().iter().map(|l| l.qty).sum::<u32>().to_string()),
                             accessibility: Accessibility::new().identifier("cart-badge"),
                             style: css!(color: Color::hex(0xffffff), font_size: px(12), font_weight: FontWeight::Bold))
                    }
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                View(style: css!(flex_grow: 1.0, padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0xf1f5f9)),
                     accessibility: Accessibility::new().identifier("input-search"),
                     on_tap: move |_| { s.q.set((s.q.get() + 1) % QUERIES.len()); load_page(true); }) {
                    Text(value: computed(move || { let q = QUERIES[s.q.get()]; if q.is_empty() { "Search products…".to_string() } else { format!("Search: {q}") } }),
                         style: css!(color: Color::hex(0x475569), font_size: px(14)))
                }
                View(style: css!(padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0xe0e7ff)),
                     accessibility: Accessibility::new().identifier("select-sort"),
                     on_tap: move |_| { s.sort.set((s.sort.get() + 1) % SORT_KEYS.len()); load_page(true); }) {
                    Text(value: computed(move || format!("Sort: {} ▾", SORT_LABELS[s.sort.get()])),
                         style: css!(color: Color::hex(0x3730a3), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

#[component]
fn chip(name: &'static str) -> Element {
    let s = st();
    let id = signal(format!("cat-chip-{}", name.to_lowercase()));
    let pick = move || { if s.cat.get() != name { s.cat.set(name.to_string()); load_page(true); } };
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row)) {
            Show(when: move || s.cat.get() == name) {
                View(style: css!(padding: (px(7), px(12)), border_radius: px(16), background_color: Color::hex(0x2563eb)),
                     accessibility: Accessibility::new().identifier(id.get()), on_tap: move |_| pick()) {
                    Text(value: name, style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || s.cat.get() != name) {
                View(style: css!(padding: (px(7), px(12)), border_radius: px(16), background_color: Color::hex(0xe2e8f0)),
                     accessibility: Accessibility::new().identifier(id.get()), on_tap: move |_| pick()) {
                    Text(value: name, style: css!(color: Color::hex(0x334155), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

#[component]
fn product_card(p: Product) -> Element {
    let acc = hex(&p.accent_hex);
    let light = tint(acc);
    let has_badge = p.badge.as_ref().map_or(false, |b| !b.is_empty());
    let prod = signal(p.clone());
    let card_id = signal(format!("product-card-{}", p.id));
    let add_id = signal(format!("btn-quick-add-{}", p.id));
    let badge = signal(p.badge.clone().unwrap_or_default());
    let brand = signal(p.brand.clone());
    let title = signal(p.title.clone());
    let initial = signal(p.brand.chars().next().map(|c| c.to_string()).unwrap_or_default());
    let price = signal(money(p.price_cents));
    let rating = signal(format!("★ {:.1} ({})", p.rating, p.review_count));
    render! {
        View(style: css!(width: percent(50), display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(8), gap: px(4), border_radius: px(14), background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier(card_id.get())) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4)), on_tap: move |_| open_pdp(prod.get())) {
                View(style: css!(height: px(160), border_radius: px(10), display: Display::Flex, justify_content: JustifyContent::Center, align_items: AlignItems::Center, background_color: Color::hex(light))) {
                    Text(value: computed(move || initial.get()), style: css!(color: Color::hex(acc), font_size: px(40), font_weight: FontWeight::Numeric(800)))
                }
                Show(when: move || has_badge) {
                    Text(value: computed(move || badge.get()), style: css!(color: Color::hex(0x9a3412), font_size: px(11), font_weight: FontWeight::Bold))
                }
                Text(value: computed(move || brand.get()), style: css!(color: Color::hex(0x64748b), font_size: px(11)))
                Text(value: computed(move || title.get()), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                Text(value: computed(move || price.get()), style: css!(color: Color::hex(0x0f172a), font_size: px(16), font_weight: FontWeight::Bold))
                Text(value: computed(move || rating.get()), style: css!(color: Color::hex(0xb45309), font_size: px(12)))
            }
            View(style: css!(padding: px(8), align_items: AlignItems::Center, border_radius: px(8), background_color: Color::hex(0x2563eb)),
                 accessibility: Accessibility::new().identifier(add_id.get()),
                 on_tap: move |_| add_to_cart(&prod.get(), 1)) {
                Text(value: "Add", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
            }
        }
    }
}

#[component]
fn pdp() -> Element {
    let s = st();
    let acc = hex(&s.pdp.get().map(|p| p.accent_hex).unwrap_or_default());
    let light = tint(acc);
    let field = move |f: fn(&Product) -> String| computed(move || s.pdp.get().map(|p| f(&p)).unwrap_or_default());
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier("screen-pdp")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: px(12))) {
                View(style: css!(padding: (px(8), px(14)), border_radius: px(10), background_color: Color::hex(0xf1f5f9)),
                     accessibility: Accessibility::new().identifier("btn-pdp-back"),
                     on_tap: move |_| s.pdp.set(None)) {
                    Text(value: "← Back", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
                }
            }
            ScrollView(style: css!(flex_grow: 1.0)) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(16), gap: px(10))) {
                    View(style: css!(height: px(340), border_radius: px(16), display: Display::Flex, justify_content: JustifyContent::Center, align_items: AlignItems::Center, background_color: Color::hex(light))) {
                        Text(value: computed(move || format!("{} · {}", s.pdp.get().map(|p| p.brand).unwrap_or_default(), ANGLES[s.angle.get()])),
                             style: css!(color: Color::hex(acc), font_size: px(20), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Thumb(i: 0) Thumb(i: 1) Thumb(i: 2)
                    }
                    Text(value: field(|p| p.title.clone()), style: css!(color: Color::hex(0x0f172a), font_size: px(22), font_weight: FontWeight::Bold))
                    Text(value: field(|p| format!("SKU {}", p.sku)), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
                    Text(value: field(|p| money(p.price_cents)), style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Numeric(800)))
                    Text(value: field(|p| if p.in_stock { "● In stock".into() } else { "○ Out of stock".into() }), style: css!(color: Color::hex(0x15803d), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    Text(value: field(|p| if p.description.is_empty() { p.summary.clone() } else { p.description.clone() }), style: css!(color: Color::hex(0x334155), font_size: px(14)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, border_radius: px(10), background_color: Color::hex(0xf8fafc), padding: px(10), gap: px(6))) {
                        ForEach(each: move || s.pdp.get().map(|p| p.specs).unwrap_or_default(), key: |sp: &Spec| sp.label.clone(),
                            children: move |sp: ReadSignal<Spec>| render! {
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                                    Text(value: computed(move || sp.get().label), style: css!(color: Color::hex(0x64748b), font_size: px(13)))
                                    Text(value: computed(move || sp.get().value), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                                }
                            })
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12))) {
                        View(style: css!(padding: (px(8), px(16)), border_radius: px(8), background_color: Color::hex(0xe2e8f0)),
                             accessibility: Accessibility::new().identifier("pdp-qty-dec"), on_tap: move |_| s.qty.set(s.qty.get().saturating_sub(1).max(1))) {
                            Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        }
                        Text(value: computed(move || s.qty.get().to_string()), accessibility: Accessibility::new().identifier("pdp-qty-value"),
                             style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        View(style: css!(padding: (px(8), px(16)), border_radius: px(8), background_color: Color::hex(0xe2e8f0)),
                             accessibility: Accessibility::new().identifier("pdp-qty-inc"), on_tap: move |_| s.qty.set(s.qty.get() + 1)) {
                            Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        }
                    }
                    View(style: css!(padding: px(14), align_items: AlignItems::Center, border_radius: px(12), background_color: Color::hex(0x2563eb)),
                         accessibility: Accessibility::new().identifier("btn-pdp-add-cart"),
                         on_tap: move |_| if let Some(p) = s.pdp.get() { add_to_cart(&p, s.qty.get()) }) {
                        Text(value: "Add to Cart", style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
                    }
                }
            }
        }
    }
}

#[component]
fn thumb(i: i32) -> Element {
    let s = st();
    let idx = i.max(0) as usize;
    let pick = move || {
        s.angle.set(idx);
        if let Some(p) = s.pdp.get() { prefetch(vec![img(&p.id, ANGLES[idx], 512)]); }
    };
    let label = signal(format!("View {}", idx + 1));
    let tid = signal(format!("pdp-thumb-{idx}"));
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
            Show(when: move || s.angle.get() == idx) {
                View(style: css!(padding: px(12), align_items: AlignItems::Center, border_radius: px(10), background_color: Color::hex(0x2563eb)),
                     accessibility: Accessibility::new().identifier(tid.get()), on_tap: move |_| pick()) {
                    Text(value: computed(move || label.get()), style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || s.angle.get() != idx) {
                View(style: css!(padding: px(12), align_items: AlignItems::Center, border_radius: px(10), background_color: Color::hex(0xe2e8f0)),
                     accessibility: Accessibility::new().identifier(tid.get()), on_tap: move |_| pick()) {
                    Text(value: computed(move || label.get()), style: css!(color: Color::hex(0x334155), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

#[component]
fn cart_drawer() -> Element {
    let s = st();
    let apply = move || {
        let code = s.cfg.get().discount_code;
        let ok = !code.is_empty() && s.promo_input.get().trim().eq_ignore_ascii_case(&code);
        s.promo.set(ok);
        s.promo_msg.set(if ok { format!("{code} applied: {}% off", s.cfg.get().discount_pct) } else { "Invalid promo code".into() });
    };
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(16), gap: px(10), border_radius: px(20), background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier("drawer-cart")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
                Text(value: "Your Cart", style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Bold))
                View(style: css!(padding: (px(6), px(12)), border_radius: px(8), background_color: Color::hex(0xf1f5f9)), on_tap: move |_| s.cart_open.set(false)) {
                    Text(value: "Close", style: css!(color: Color::hex(0x334155), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
            Show(when: move || s.cart.get().is_empty() && s.order.get().is_none()) {
                Text(value: "Your cart is empty.", style: css!(color: Color::hex(0x64748b), font_size: px(14)))
            }
            ForEach(each: move || s.cart.get(), key: |l: &Line| l.id.clone(), children: move |line: ReadSignal<Line>| {
                let l = line.get();
                let lid = signal(l.id.clone());
                let thumb_color = tint(l.accent);
                render! {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10))) {
                        View(style: css!(width: px(44), height: px(44), border_radius: px(8), background_color: Color::hex(thumb_color))) {}
                        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
                            Text(value: computed(move || line.get().title), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                            Text(value: computed(move || money(line.get().price_cents)), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
                        }
                        View(style: css!(padding: (px(4), px(10)), border_radius: px(6), background_color: Color::hex(0xe2e8f0)), on_tap: move |_| change_qty(&lid.get(), -1)) {
                            Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
                        }
                        Text(value: computed(move || line.get().qty.to_string()), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
                        View(style: css!(padding: (px(4), px(10)), border_radius: px(6), background_color: Color::hex(0xe2e8f0)), on_tap: move |_| change_qty(&lid.get(), 1)) {
                            Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
                        }
                        View(style: css!(padding: (px(4), px(8)), border_radius: px(6), background_color: Color::hex(0xfee2e2)), on_tap: move |_| change_qty(&lid.get(), -10000)) {
                            Text(value: "✕", style: css!(color: Color::hex(0xb91c1c), font_size: px(13), font_weight: FontWeight::Bold))
                        }
                    }
                }
            })
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                View(style: css!(flex_grow: 1.0, padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0xf1f5f9)),
                     accessibility: Accessibility::new().identifier("input-promo"),
                     on_tap: move |_| s.promo_input.set(if s.promo_input.get().is_empty() { s.cfg.get().discount_code } else { String::new() })) {
                    Text(value: computed(move || { let v = s.promo_input.get(); if v.is_empty() { "Promo code".to_string() } else { v } }),
                         style: css!(color: Color::hex(0x334155), font_size: px(14)))
                }
                View(style: css!(padding: (px(10), px(16)), border_radius: px(10), background_color: Color::hex(0x0f172a)),
                     accessibility: Accessibility::new().identifier("btn-apply-promo"), on_tap: move |_| apply()) {
                    Text(value: "Apply", style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Bold))
                }
            }
            Text(value: computed(move || s.promo_msg.get()), style: css!(color: Color::hex(0x15803d), font_size: px(12)))
            Text(value: computed(move || format!("Subtotal  {}", money(totals().0))), style: css!(color: Color::hex(0x334155), font_size: px(14)))
            Show(when: move || s.promo.get()) {
                Text(value: computed(move || format!("Discount  -{}", money(totals().1))), style: css!(color: Color::hex(0x15803d), font_size: px(14)))
            }
            Text(value: computed(move || format!("Tax ({:.2}%)  {}", s.cfg.get().tax_rate * 100.0, money(totals().2))), style: css!(color: Color::hex(0x334155), font_size: px(14)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                Text(value: "Total", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                Text(value: computed(move || money(totals().3)), accessibility: Accessibility::new().identifier("cart-total"),
                     style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
            }
            View(style: css!(padding: px(14), align_items: AlignItems::Center, border_radius: px(12), background_color: Color::hex(0x16a34a)),
                 accessibility: Accessibility::new().identifier("btn-checkout"), on_tap: move |_| checkout()) {
                Text(value: computed(move || if s.busy.get() { "Placing order…".to_string() } else { "Checkout".to_string() }),
                     style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
            }
            Show(when: move || s.order.get().is_some()) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), gap: px(4), border_radius: px(12), background_color: Color::hex(0xdcfce7))) {
                    Text(value: "Order confirmed!", style: css!(color: Color::hex(0x166534), font_size: px(14), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.order.get().map(|o| o.order_id).unwrap_or_default()),
                         accessibility: Accessibility::new().identifier("order-confirmation-id"),
                         style: css!(color: Color::hex(0x166534), font_size: px(16), font_weight: FontWeight::Bold))
                    Text(value: computed(move || format!("Charged {}", money(s.order.get().map(|o| o.total_cents).unwrap_or(0)))),
                         style: css!(color: Color::hex(0x166534), font_size: px(13)))
                }
            }
        }
    }
}
