//! EverCart — AppBench app #2: storefront, product detail and cart drawer in Whisker.

use serde::Deserialize;
use std::cell::RefCell;
use whisker::css::{
    AlignItems, Color, ColorStop, Display, FlexDirection, FontWeight, Gradient, JustifyContent,
    LinearDirection,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;

// ---------- Models ----------
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Hero { title: String, subtitle: String, image_url: String, svg_url: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    season_id: String, product_count: u32, currency: String, tax_rate: f64,
    featured_category: String, discount_code: String, discount_pct: f64,
    categories: Vec<String>, hero_banner: Hero,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
struct Spec { label: String, value: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Product {
    id: String, sku: String, title: String, brand: String, category: String,
    price_cents: i64, rating: f64, review_count: u32, in_stock: bool,
    badge: Option<String>, summary: String, description: String, specs: Vec<Spec>,
    image_url: String, gallery_urls: Vec<String>, accent_hex: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Page { total: usize, has_more: bool, items: Vec<Product> }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Order { order_id: String, promo_applied: bool, subtotal_cents: i64, discount_cents: i64, tax_cents: i64, total_cents: i64 }

#[derive(Clone, Debug, Default, PartialEq)]
struct CartLine { product: Product, qty: u32 }

#[derive(Clone, Debug, Default, PartialEq)]
struct GridCell { key: String, product: Option<Product> }

#[derive(Clone, Debug, Default, PartialEq)]
struct GridRow { key: String, cells: Vec<GridCell> }

const SORTS: [(&str, &str); 4] = [
    ("featured", "Featured"), ("price_asc", "Price: Low→High"),
    ("price_desc", "Price: High→Low"), ("rating", "Rating"),
];
const SEARCHES: [&str; 4] = ["", "Studio", "Pro", "Mini"];

// ---------- Store ----------
#[derive(Clone, Copy)]
struct Store {
    config: RwSignal<Option<Config>>, products: RwSignal<Vec<Product>>, total: RwSignal<usize>,
    loading: RwSignal<bool>, generation: RwSignal<u32>, category: RwSignal<String>,
    query: RwSignal<usize>, sort: RwSignal<usize>, cols: RwSignal<usize>,
    selected: RwSignal<Option<Product>>, gallery: RwSignal<usize>, qty: RwSignal<u32>,
    pdp_msg: RwSignal<String>, cart: RwSignal<Vec<CartLine>>, cart_open: RwSignal<bool>,
    promo_input: RwSignal<String>, promo_applied: RwSignal<bool>, promo_msg: RwSignal<String>,
    order: RwSignal<Option<Order>>, busy: RwSignal<bool>, error: RwSignal<String>,
}

thread_local! { static STORE: RefCell<Option<Store>> = RefCell::new(None); }
fn st() -> Store { STORE.with(|c| c.borrow().expect("store not initialised")) }

// ---------- Helpers ----------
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

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{:02X}", b) }).collect()
}

fn parse_hex(h: &str) -> u32 { u32::from_str_radix(h.trim_start_matches('#'), 16).unwrap_or(0x2563eb) }
fn lighten(c: u32) -> u32 {
    let f = |s: u32| (((c >> s) & 0xff) + 255) / 2;
    (f(16) << 16) | (f(8) << 8) | f(0)
}

fn cart_count(s: Store) -> u32 { s.cart.get().iter().map(|l| l.qty).sum() }

fn totals(s: Store) -> (i64, i64, i64, i64) {
    let cfg = s.config.get().unwrap_or_default();
    let sub: i64 = s.cart.get().iter().map(|l| l.product.price_cents * l.qty as i64).sum();
    let disc = if s.promo_applied.get() { (sub as f64 * cfg.discount_pct / 100.0).round() as i64 } else { 0 };
    let tax = ((sub - disc) as f64 * cfg.tax_rate).round() as i64;
    (sub, disc, tax, sub - disc + tax)
}

// ---------- Networking ----------
fn env() -> (String, String) {
    #[cfg(target_arch = "wasm32")]
    {
        let (mut base, mut nonce) = ("http://127.0.0.1:4747".to_string(), "dev-local".to_string());
        let search = web_sys::window().and_then(|w| w.location().search().ok()).unwrap_or_default();
        for pair in search.trim_start_matches('?').split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                let v = js_sys::decode_uri_component(v).map(String::from).unwrap_or_else(|_| v.to_string());
                match k { "fixtureBaseUrl" => base = v, "runNonce" => nonce = v, _ => {} }
            }
        }
        (base.trim_end_matches('/').to_string(), nonce)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let base = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
        let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
        (base.trim_end_matches('/').to_string(), nonce)
    }
}

#[cfg(target_arch = "wasm32")]
async fn wasm_fetch(method: &str, url: String, nonce: String, body: Option<String>) -> Option<String> {
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;
    let w = web_sys::window()?;
    let init = web_sys::RequestInit::new();
    init.set_method(method);
    init.set_mode(web_sys::RequestMode::Cors);
    let headers = web_sys::Headers::new().ok()?;
    headers.set("X-AppBench-Run-Nonce", &nonce).ok()?;
    if let Some(b) = &body {
        headers.set("Content-Type", "application/json").ok()?;
        init.set_body(&wasm_bindgen::JsValue::from_str(b));
    }
    init.set_headers(&headers);
    let req = web_sys::Request::new_with_str_and_init(&url, &init).ok()?;
    let resp: web_sys::Response = JsFuture::from(w.fetch_with_request(&req)).await.ok()?.dyn_into().ok()?;
    if !resp.ok() { return None; }
    JsFuture::from(resp.text().ok()?).await.ok()?.as_string()
}

fn http<F: FnOnce(Option<String>) + Send + 'static>(method: &'static str, path: String, body: Option<String>, cb: F) {
    let (base, nonce) = env();
    let url = format!("{base}{path}");
    #[cfg(target_arch = "wasm32")]
    wasm_bindgen_futures::spawn_local(async move { cb(wasm_fetch(method, url, nonce, body).await) });
    #[cfg(not(target_arch = "wasm32"))]
    {
        let disp = runtime_dispatcher();
        std::thread::spawn(move || {
            let req = if method == "POST" { ureq::post(&url) } else { ureq::get(&url) }.set("X-AppBench-Run-Nonce", &nonce);
            let res = match body {
                Some(b) => req.set("Content-Type", "application/json").send_string(&b),
                None => req.call(),
            };
            let text = res.ok().and_then(|r| r.into_string().ok());
            if let Some(d) = disp { d.dispatch(move || cb(text)); }
        });
    }
}

/// Requests a raster asset through the fixture server (HTTP cache honoured by the platform stack).
fn fetch_asset(path: &str, size: u32) {
    if path.is_empty() { return; }
    let sep = if path.contains('?') { '&' } else { '?' };
    let nonce = env().1;
    http("GET", format!("{path}{sep}size={size}&nonce={}", enc(&nonce)), None, |_| {});
}

// ---------- Actions ----------
fn boot() {
    #[cfg(target_arch = "wasm32")]
    {
        let w = web_sys::window().and_then(|w| w.inner_width().ok()).and_then(|v| v.as_f64()).unwrap_or(390.0);
        st().cols.set(if w >= 1200.0 { 4 } else if w >= 900.0 { 3 } else { 2 });
    }
    http("GET", "/api/v1/evercart/config".into(), None, |body| {
        let s = st();
        match body.and_then(|b| serde_json::from_str::<Config>(&b).ok()) {
            Some(cfg) => { fetch_asset(&cfg.hero_banner.image_url, 512); s.config.set(Some(cfg)); }
            None => s.error.set("Couldn't load store config".into()),
        }
    });
    reload();
}

fn reload() {
    let s = st();
    s.generation.set(s.generation.get() + 1);
    s.products.set(vec![]);
    s.total.set(0);
    load_page(0);
}

fn load_page(offset: usize) {
    let s = st();
    let g = s.generation.get();
    s.loading.set(true);
    let mut path = format!("/api/v1/evercart/products?offset={offset}&limit=40&sort={}", SORTS[s.sort.get()].0);
    let cat = s.category.get();
    if cat != "All" { path.push_str(&format!("&category={}", enc(&cat))); }
    let q = SEARCHES[s.query.get()];
    if !q.is_empty() { path.push_str(&format!("&q={}", enc(q))); }
    http("GET", path, None, move |body| {
        let s = st();
        if s.generation.get() != g { return; }
        s.loading.set(false);
        let Some(page) = body.and_then(|b| serde_json::from_str::<Page>(&b).ok()) else {
            s.error.set("Couldn't load products".into());
            return;
        };
        let mut list = s.products.get();
        let start = list.len();
        for it in page.items {
            if !list.iter().any(|p| p.id == it.id) { list.push(it); }
        }
        let first_count = if start == 0 { 8 } else { 4 };
        for p in list.iter().skip(start).take(first_count) {
            fetch_asset(&format!("/assets/product/{}/main.bmp", p.id), 256);
        }
        let n = list.len();
        s.total.set(page.total);
        s.products.set(list);
        if page.has_more && n < page.total && n > start { load_page(n); }
    });
}

fn select_category(c: String) { let s = st(); if s.category.get() != c { s.category.set(c); reload(); } }

fn open_pdp(p: Product) {
    let s = st();
    let id = p.id.clone();
    fetch_asset(&format!("/assets/product/{id}/main.bmp"), 512);
    s.gallery.set(0);
    s.qty.set(1);
    s.pdp_msg.set(String::new());
    s.selected.set(Some(p));
    http("GET", format!("/api/v1/evercart/products/{}", enc(&id)), None, move |body| {
        let s = st();
        if let Some(full) = body.and_then(|b| serde_json::from_str::<Product>(&b).ok()) {
            if s.selected.get().map(|c| c.id == id).unwrap_or(false) { s.selected.set(Some(full)); }
        }
    });
}

fn select_angle(i: usize) {
    let s = st();
    s.gallery.set(i);
    if let Some(p) = s.selected.get() {
        let name = ["main", "angle-2", "angle-3"][i.min(2)];
        fetch_asset(&format!("/assets/product/{}/{name}.bmp", p.id), 512);
    }
}

fn add_to_cart(p: Product, n: u32) {
    let s = st();
    let mut cart = s.cart.get();
    match cart.iter_mut().find(|l| l.product.id == p.id) {
        Some(l) => l.qty += n,
        None => cart.push(CartLine { product: p, qty: n }),
    }
    s.order.set(None);
    s.cart.set(cart);
}

fn change_qty(id: String, delta: i32) {
    let s = st();
    let mut cart = s.cart.get();
    if let Some(l) = cart.iter_mut().find(|l| l.product.id == id) { l.qty = (l.qty as i32 + delta).max(0) as u32; }
    cart.retain(|l| l.qty > 0);
    s.cart.set(cart);
}

fn apply_promo() {
    let s = st();
    let cfg = s.config.get().unwrap_or_default();
    if !cfg.discount_code.is_empty() && s.promo_input.get().trim().eq_ignore_ascii_case(&cfg.discount_code) {
        s.promo_applied.set(true);
        s.promo_msg.set(format!("{} applied — {}% off", cfg.discount_code, cfg.discount_pct));
    } else {
        s.promo_applied.set(false);
        s.promo_msg.set("Invalid promo code".into());
    }
}

fn checkout() {
    let s = st();
    let cart = s.cart.get();
    if cart.is_empty() || s.busy.get() { return; }
    let items: Vec<_> = cart.iter().map(|l| serde_json::json!({ "productId": l.product.id, "quantity": l.qty })).collect();
    let promo = if s.promo_applied.get() { s.config.get().map(|c| c.discount_code).unwrap_or_default() } else { String::new() };
    let body = serde_json::json!({ "items": items, "promoCode": promo }).to_string();
    s.busy.set(true);
    http("POST", "/api/v1/evercart/checkout".into(), Some(body), |b| {
        let s = st();
        s.busy.set(false);
        match b.and_then(|b| serde_json::from_str::<Order>(&b).ok()) {
            Some(o) => { s.order.set(Some(o)); s.cart.set(vec![]); s.promo_applied.set(false); s.promo_msg.set(String::new()); }
            None => s.error.set("Checkout failed — please retry".into()),
        }
    });
}

fn rows(s: Store) -> Vec<GridRow> {
    let c = s.cols.get().max(1);
    s.products.get().chunks(c).enumerate().map(|(ri, ch)| {
        let mut cells: Vec<GridCell> = ch.iter().map(|p| GridCell { key: p.id.clone(), product: Some(p.clone()) }).collect();
        while cells.len() < c { cells.push(GridCell { key: format!("pad-{ri}-{}", cells.len()), product: None }); }
        GridRow { key: format!("{c}-{}-{}", ch[0].id, ch.len()), cells }
    }).collect()
}

// ---------- UI ----------
#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let s = Store {
        config: signal(None), products: signal(vec![]), total: signal(0), loading: signal(true),
        generation: signal(0), category: signal("All".to_string()), query: signal(0), sort: signal(0),
        cols: signal(2), selected: signal(None), gallery: signal(0), qty: signal(1),
        pdp_msg: signal(String::new()), cart: signal(vec![]), cart_open: signal(false),
        promo_input: signal(String::new()), promo_applied: signal(false), promo_msg: signal(String::new()),
        order: signal(None), busy: signal(false), error: signal(String::new()),
    };
    STORE.with(|c| *c.borrow_mut() = Some(s));
    on_mount(move || boot());
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf1f5f9))) {
            TopBar
            Show(when: move || !s.error.get().is_empty()) {
                View(style: css!(padding: (px(8), px(16)), background_color: Color::hex(0xfee2e2)), on_tap: move |_| s.error.set(String::new())) {
                    Text(value: computed(move || format!("⚠ {} (tap to dismiss)", s.error.get())), style: css!(color: Color::hex(0x991b1b), font_size: px(13)))
                }
            }
            Show(when: move || s.cart_open.get()) { CartDrawer }
            Show(when: move || s.selected.get().is_none()) { Storefront }
            Show(when: move || s.selected.get().is_some()) { Pdp }
        }
    }
}

#[component]
fn top_bar() -> Element {
    let s = st();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), padding: (px(14), px(16)), background_color: Color::hex(0x0f172a))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column)) {
                    Text(value: "EverCart", style: css!(color: Color::hex(0xffffff), font_size: px(22), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.config.get().map(|c| format!("Season {}", c.season_id)).unwrap_or_else(|| "Loading store…".into())), style: css!(color: Color::hex(0x94a3b8), font_size: px(11)))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8), align_items: AlignItems::Center)) {
                    View(accessibility: Accessibility::new().identifier("select-sort"), on_tap: move |_| { s.sort.set((s.sort.get() + 1) % SORTS.len()); reload(); },
                         style: css!(padding: (px(8), px(10)), border_radius: px(10), background_color: Color::hex(0x1e293b))) {
                        Text(value: computed(move || format!("⇅ {}", SORTS[s.sort.get()].1)), style: css!(color: Color::hex(0xe2e8f0), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                    }
                    View(accessibility: Accessibility::new().identifier("btn-open-cart"), on_tap: move |_| s.cart_open.set(!s.cart_open.get()),
                         style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(6), padding: (px(8), px(10)), border_radius: px(10), background_color: Color::hex(0x2563eb))) {
                        Text(value: "🛒", style: css!(font_size: px(14)))
                        View(style: css!(padding: (px(1), px(7)), border_radius: px(10), background_color: Color::hex(0xffffff))) {
                            Text(value: computed(move || cart_count(s).to_string()), accessibility: Accessibility::new().identifier("cart-badge"),
                                 style: css!(color: Color::hex(0x1d4ed8), font_size: px(12), font_weight: FontWeight::Bold))
                        }
                    }
                }
            }
            View(accessibility: Accessibility::new().identifier("input-search"), on_tap: move |_| { s.query.set((s.query.get() + 1) % SEARCHES.len()); reload(); },
                 style: css!(padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0x1e293b))) {
                Text(value: computed(move || { let q = SEARCHES[s.query.get()]; if q.is_empty() { "🔍 Search products (tap for suggestions)".to_string() } else { format!("🔍 \"{q}\" — tap to change") } }),
                     style: css!(color: Color::hex(0xe2e8f0), font_size: px(13)))
            }
        }
    }
}

#[component]
fn storefront() -> Element {
    let s = st();
    render! {
        View(accessibility: Accessibility::new().identifier("screen-storefront"), style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
            ScrollView(style: css!(flex_grow: 1.0)) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(14), padding: px(16))) {
                    HeroBanner
                    ScrollView(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row)) {
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
                            ForEach(each: move || s.config.get().map(|c| c.categories).unwrap_or_else(|| vec!["All".into()]), key: |c: &String| c.clone(), children: move |c: ReadSignal<String>| chip_view(c.get()))
                        }
                    }
                    Text(value: computed(move || { let n = s.products.get().len(); if s.loading.get() && n == 0 { "Loading products…".to_string() } else { format!("{} · {} of {} products", s.category.get(), n, s.total.get()) } }),
                         style: css!(color: Color::hex(0x475569), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                    View(accessibility: Accessibility::new().identifier("product-grid"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12))) {
                        ForEach(each: move || rows(s), key: |r: &GridRow| r.key.clone(), children: move |row: ReadSignal<GridRow>| render! {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(12))) {
                                ForEach(each: move || row.get().cells, key: |c: &GridCell| c.key.clone(), children: move |cell: ReadSignal<GridCell>| slot_view(cell.get()))
                            }
                        })
                    }
                    Show(when: move || s.loading.get() && !s.products.get().is_empty()) {
                        Text(value: "Loading more…", style: css!(color: Color::hex(0x64748b), font_size: px(13)))
                    }
                    Show(when: move || !s.loading.get() && s.products.get().is_empty()) {
                        Text(value: "No products match this filter.", style: css!(color: Color::hex(0x64748b), font_size: px(14)))
                    }
                }
            }
        }
    }
}

#[component]
fn hero_banner() -> Element {
    let s = st();
    render! {
        View(accessibility: Accessibility::new().identifier("hero-banner"), on_tap: move |_| select_category(s.config.get().map(|c| c.featured_category).unwrap_or_else(|| "All".into())),
             style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(14), padding: px(18), border_radius: px(18),
                 background_image: Gradient::Linear { direction: LinearDirection::Angle(135.deg().into()), stops: vec![ColorStop::at(Color::hex(0x1e3a8a), percent(0)), ColorStop::at(Color::hex(0x7c3aed), percent(100))] })) {
            View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6))) {
                Text(value: computed(move || s.config.get().map(|c| c.hero_banner.title).unwrap_or_else(|| "Winter Collection".into())), style: css!(color: Color::hex(0xffffff), font_size: px(20), font_weight: FontWeight::Bold))
                Text(value: computed(move || s.config.get().map(|c| c.hero_banner.subtitle).unwrap_or_default()), style: css!(color: Color::rgba(255, 255, 255, 0.88), font_size: px(13)))
                Text(value: computed(move || s.config.get().map(|c| format!("Shop {} →", c.featured_category)).unwrap_or_default()), style: css!(color: Color::hex(0xfde68a), font_size: px(12), font_weight: FontWeight::Bold, margin_top: px(4)))
            }
            View(style: css!(width: px(96), height: px(96), border_radius: px(14), display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center, background_color: Color::rgba(255, 255, 255, 0.18))) {
                Text(value: "🎧", style: css!(font_size: px(40)))
            }
        }
    }
}

fn chip_view(name: String) -> Element {
    let s = st();
    let id = format!("cat-chip-{}", name.to_lowercase());
    let label = signal(name);
    render! {
        View(accessibility: Accessibility::new().identifier(id), on_tap: move |_| select_category(label.get())) {
            Show(when: move || s.category.get() == label.get()) {
                View(style: css!(padding: (px(7), px(14)), border_radius: px(16), background_color: Color::hex(0x0f172a))) {
                    Text(value: computed(move || label.get()), style: css!(color: Color::hex(0xffffff), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || s.category.get() != label.get()) {
                View(style: css!(padding: (px(7), px(14)), border_radius: px(16), background_color: Color::hex(0xe2e8f0))) {
                    Text(value: computed(move || label.get()), style: css!(color: Color::hex(0x334155), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

fn slot_view(cell: GridCell) -> Element {
    let has = cell.product.is_some();
    let ps = signal(cell.product.unwrap_or_default());
    render! {
        View(style: css!(flex_grow: 1.0, width: px(0), display: Display::Flex, flex_direction: FlexDirection::Column)) {
            Show(when: move || has) { ProductCard(p: ps.get()) }
        }
    }
}

#[component]
fn product_card(p: Product) -> Element {
    let accent = parse_hex(&p.accent_hex);
    let light = lighten(accent);
    let card_id = format!("product-card-{}", p.id);
    let add_id = format!("btn-quick-add-{}", p.id);
    let has_badge = p.badge.as_deref().map(|b| !b.is_empty()).unwrap_or(false);
    let ps = signal(p.clone());
    render! {
        View(accessibility: Accessibility::new().identifier(card_id), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6), padding: px(10), border_radius: px(16), background_color: Color::hex(0xffffff))) {
            View(on_tap: move |_| open_pdp(ps.get()), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4))) {
                View(style: css!(height: px(160), border_radius: px(12), padding: px(8), display: Display::Flex, flex_direction: FlexDirection::Column, justify_content: JustifyContent::SpaceBetween,
                     background_image: Gradient::Linear { direction: LinearDirection::Angle(135.deg().into()), stops: vec![ColorStop::at(Color::hex(light), percent(0)), ColorStop::at(Color::hex(accent), percent(100))] })) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row)) {
                        Show(when: move || has_badge) {
                            View(style: css!(padding: (px(3), px(8)), border_radius: px(8), background_color: Color::rgba(15, 23, 42, 0.85))) {
                                Text(value: computed(move || ps.get().badge.unwrap_or_default()), style: css!(color: Color::hex(0xffffff), font_size: px(10), font_weight: FontWeight::Bold))
                            }
                        }
                    }
                    Text(value: computed(move || ps.get().brand.chars().next().map(|c| c.to_string()).unwrap_or_default()), style: css!(color: Color::rgba(255, 255, 255, 0.92), font_size: px(40), font_weight: FontWeight::Numeric(800)))
                }
                Text(value: computed(move || ps.get().brand.to_uppercase()), style: css!(color: Color::hex(0x64748b), font_size: px(10), font_weight: FontWeight::Bold, letter_spacing: px(0.5)))
                Text(value: computed(move || ps.get().title), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                Text(value: computed(move || { let p = ps.get(); format!("★ {:.1}  ({})", p.rating, p.review_count) }), style: css!(color: Color::hex(0xb45309), font_size: px(12)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
                Text(value: computed(move || money(ps.get().price_cents)), style: css!(color: Color::hex(0x0f172a), font_size: px(16), font_weight: FontWeight::Bold))
                View(accessibility: Accessibility::new().identifier(add_id), on_tap: move |_| add_to_cart(ps.get(), 1),
                     style: css!(padding: (px(6), px(12)), border_radius: px(10), background_color: Color::hex(0x2563eb))) {
                    Text(value: "Add", style: css!(color: Color::hex(0xffffff), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
        }
    }
}

#[component]
fn pdp() -> Element {
    let s = st();
    let accent = s.selected.get().map(|p| parse_hex(&p.accent_hex)).unwrap_or(0x2563eb);
    let light = lighten(accent);
    render! {
        View(accessibility: Accessibility::new().identifier("screen-pdp"), style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, padding: (px(10), px(16)), background_color: Color::hex(0xffffff))) {
                View(accessibility: Accessibility::new().identifier("btn-pdp-back"), on_tap: move |_| s.selected.set(None),
                     style: css!(padding: (px(6), px(12)), border_radius: px(10), background_color: Color::hex(0xe2e8f0))) {
                    Text(value: "‹ Back", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
                }
            }
            ScrollView(style: css!(flex_grow: 1.0)) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), padding: px(16))) {
                    Show(when: move || s.gallery.get() == 0) { View(style: css!(height: px(320), border_radius: px(18), background_image: Gradient::Linear { direction: LinearDirection::Angle(135.deg().into()), stops: vec![ColorStop::at(Color::hex(light), percent(0)), ColorStop::at(Color::hex(accent), percent(100))] })) {} }
                    Show(when: move || s.gallery.get() == 1) { View(style: css!(height: px(320), border_radius: px(18), background_image: Gradient::Linear { direction: LinearDirection::Angle(45.deg().into()), stops: vec![ColorStop::at(Color::hex(accent), percent(0)), ColorStop::at(Color::hex(light), percent(100))] })) {} }
                    Show(when: move || s.gallery.get() == 2) { View(style: css!(height: px(320), border_radius: px(18), background_image: Gradient::Linear { direction: LinearDirection::Angle(225.deg().into()), stops: vec![ColorStop::at(Color::hex(0x0f172a), percent(0)), ColorStop::at(Color::hex(accent), percent(100))] })) {} }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Thumb(idx: 0usize)
                        Thumb(idx: 1usize)
                        Thumb(idx: 2usize)
                    }
                    Text(value: computed(move || s.selected.get().map(|p| p.brand.to_uppercase()).unwrap_or_default()), style: css!(color: Color::hex(0x64748b), font_size: px(11), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.selected.get().map(|p| p.title).unwrap_or_default()), style: css!(color: Color::hex(0x0f172a), font_size: px(22), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.selected.get().map(|p| format!("SKU {}  ·  ★ {:.1} ({} reviews)", p.sku, p.rating, p.review_count)).unwrap_or_default()), style: css!(color: Color::hex(0x475569), font_size: px(12)))
                    Text(value: computed(move || s.selected.get().map(|p| money(p.price_cents)).unwrap_or_default()), style: css!(color: Color::hex(0x0f172a), font_size: px(24), font_weight: FontWeight::Numeric(800)))
                    Text(value: computed(move || if s.selected.get().map(|p| p.in_stock).unwrap_or(false) { "● In stock".to_string() } else { "● Out of stock".to_string() }), style: css!(color: Color::hex(0x15803d), font_size: px(13), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.selected.get().map(|p| if p.description.is_empty() { p.summary } else { p.description }).unwrap_or_default()), style: css!(color: Color::hex(0x334155), font_size: px(14)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6), padding: px(12), border_radius: px(12), background_color: Color::hex(0xffffff))) {
                        ForEach(each: move || s.selected.get().map(|p| p.specs).unwrap_or_default(), key: |sp: &Spec| sp.label.clone(), children: move |sp: ReadSignal<Spec>| render! {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                                Text(value: computed(move || sp.get().label), style: css!(color: Color::hex(0x64748b), font_size: px(13)))
                                Text(value: computed(move || sp.get().value), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                            }
                        })
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12))) {
                        View(accessibility: Accessibility::new().identifier("pdp-qty-dec"), on_tap: move |_| s.qty.set(s.qty.get().saturating_sub(1).max(1)), style: css!(padding: (px(8), px(16)), border_radius: px(10), background_color: Color::hex(0xe2e8f0))) {
                            Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        }
                        Text(value: computed(move || s.qty.get().to_string()), accessibility: Accessibility::new().identifier("pdp-qty-value"), style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        View(accessibility: Accessibility::new().identifier("pdp-qty-inc"), on_tap: move |_| s.qty.set(s.qty.get() + 1), style: css!(padding: (px(8), px(16)), border_radius: px(10), background_color: Color::hex(0xe2e8f0))) {
                            Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                        }
                    }
                    View(accessibility: Accessibility::new().identifier("btn-pdp-add-cart"),
                         on_tap: move |_| if let Some(p) = s.selected.get() { let n = s.qty.get(); add_to_cart(p, n); s.pdp_msg.set(format!("Added {n} to cart ✓")); },
                         style: css!(display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center, padding: px(14), border_radius: px(14), background_color: Color::hex(0x2563eb))) {
                        Text(value: "Add to Cart", style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
                    }
                    Text(value: computed(move || s.pdp_msg.get()), style: css!(color: Color::hex(0x15803d), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

#[component]
fn thumb(idx: usize) -> Element {
    let s = st();
    let id = format!("pdp-thumb-{idx}");
    let label = ["Main", "Angle 2", "Angle 3"][idx.min(2)];
    render! {
        View(accessibility: Accessibility::new().identifier(id), on_tap: move |_| select_angle(idx)) {
            Show(when: move || s.gallery.get() == idx) {
                View(style: css!(padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(0x2563eb))) {
                    Text(value: label, style: css!(color: Color::hex(0xffffff), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || s.gallery.get() != idx) {
                View(style: css!(padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(0xe2e8f0))) {
                    Text(value: label, style: css!(color: Color::hex(0x334155), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                }
            }
        }
    }
}

#[component]
fn cart_drawer() -> Element {
    let s = st();
    render! {
        View(accessibility: Accessibility::new().identifier("drawer-cart"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), padding: px(16), background_color: Color::hex(0xffffff), border_radius: px(16), margin: px(8))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
                Text(value: computed(move || format!("Your Cart ({})", cart_count(s))), style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                View(on_tap: move |_| s.cart_open.set(false), style: css!(padding: (px(4), px(10)), border_radius: px(8), background_color: Color::hex(0xe2e8f0))) {
                    Text(value: "✕", style: css!(color: Color::hex(0x0f172a), font_size: px(14)))
                }
            }
            Show(when: move || s.order.get().is_some()) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4), padding: px(12), border_radius: px(12), background_color: Color::hex(0xdcfce7))) {
                    Text(value: "Order confirmed ✓", style: css!(color: Color::hex(0x166534), font_size: px(14), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.order.get().map(|o| o.order_id).unwrap_or_default()), accessibility: Accessibility::new().identifier("order-confirmation-id"), style: css!(color: Color::hex(0x14532d), font_size: px(16), font_weight: FontWeight::Bold))
                    Text(value: computed(move || s.order.get().map(|o| format!("Charged {}", money(o.total_cents))).unwrap_or_default()), style: css!(color: Color::hex(0x166534), font_size: px(12)))
                }
            }
            Show(when: move || s.cart.get().is_empty() && s.order.get().is_none()) {
                Text(value: "Your cart is empty.", style: css!(color: Color::hex(0x64748b), font_size: px(14)))
            }
            ForEach(each: move || s.cart.get(), key: |l: &CartLine| l.product.id.clone(), children: move |l: ReadSignal<CartLine>| line_view(l))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8), align_items: AlignItems::Center)) {
                View(accessibility: Accessibility::new().identifier("input-promo"), on_tap: move |_| s.promo_input.set(s.config.get().map(|c| c.discount_code).unwrap_or_default()),
                     style: css!(flex_grow: 1.0, padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0xf1f5f9))) {
                    Text(value: computed(move || { let v = s.promo_input.get(); if v.is_empty() { "Promo code (tap to enter)".to_string() } else { v } }), style: css!(color: Color::hex(0x334155), font_size: px(13)))
                }
                View(accessibility: Accessibility::new().identifier("btn-apply-promo"), on_tap: move |_| apply_promo(),
                     style: css!(padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(0x0f172a))) {
                    Text(value: "Apply", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
            }
            Text(value: computed(move || s.promo_msg.get()), style: css!(color: Color::hex(0x7c3aed), font_size: px(12), font_weight: FontWeight::Numeric(600)))
            SumRow(label: "Subtotal", which: 0usize)
            Show(when: move || s.promo_applied.get()) { SumRow(label: "Discount", which: 1usize) }
            SumRow(label: "Tax", which: 2usize)
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                Text(value: "Total", style: css!(color: Color::hex(0x0f172a), font_size: px(16), font_weight: FontWeight::Bold))
                Text(value: computed(move || money(totals(s).3)), accessibility: Accessibility::new().identifier("cart-total"), style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Numeric(800)))
            }
            View(accessibility: Accessibility::new().identifier("btn-checkout"), on_tap: move |_| checkout(),
                 style: css!(display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center, padding: px(14), border_radius: px(14), background_color: Color::hex(0x16a34a))) {
                Text(value: computed(move || if s.busy.get() { "Processing…".to_string() } else { "Checkout".to_string() }), style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
            }
        }
    }
}

#[component]
fn sum_row(label: &'static str, which: usize) -> Element {
    let s = st();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
            Text(value: label, style: css!(color: Color::hex(0x475569), font_size: px(13)))
            Text(value: computed(move || { let t = totals(s); match which { 0 => money(t.0), 1 => money(-t.1), _ => money(t.2) } }), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
        }
    }
}

fn line_view(l: ReadSignal<CartLine>) -> Element {
    let line = l.get();
    let accent = parse_hex(&line.product.accent_hex);
    let id = line.product.id;
    let (a, b, c) = (id.clone(), id.clone(), id);
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10), padding: px(8), border_radius: px(12), background_color: Color::hex(0xf8fafc))) {
            View(style: css!(width: px(44), height: px(44), border_radius: px(10), background_color: Color::hex(accent))) {}
            View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                Text(value: computed(move || l.get().product.title), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                Text(value: computed(move || format!("{} each", money(l.get().product.price_cents))), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
            }
            View(on_tap: move |_| change_qty(a.clone(), -1), style: css!(padding: (px(4), px(10)), border_radius: px(8), background_color: Color::hex(0xe2e8f0))) {
                Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
            }
            Text(value: computed(move || l.get().qty.to_string()), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
            View(on_tap: move |_| change_qty(b.clone(), 1), style: css!(padding: (px(4), px(10)), border_radius: px(8), background_color: Color::hex(0xe2e8f0))) {
                Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
            }
            View(on_tap: move |_| change_qty(c.clone(), -100_000), style: css!(padding: (px(4), px(8)), border_radius: px(8), background_color: Color::hex(0xfee2e2))) {
                Text(value: "🗑", style: css!(font_size: px(13)))
            }
        }
    }
}
