use dioxus::prelude::*;
use serde::{de::DeserializeOwned, Deserialize};
use std::ops::Deref;
use std::rc::Rc;
use std::sync::OnceLock;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;

const DEFAULT_BASE: &str = "http://127.0.0.1:4747";
const DEFAULT_CATS: [&str; 7] = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
const GALLERY: [&str; 3] = ["main", "angle-2", "angle-3"];
const EAGER: usize = 8;

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
struct Hero { title: String, subtitle: String, image_url: String, svg_url: String }

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    season_id: String, product_count: u32, currency: String, tax_rate: f64,
    featured_category: String, discount_code: String, discount_pct: f64,
    categories: Vec<String>, hero_banner: Hero,
}

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(default)]
struct Spec { label: String, value: String }

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
struct Product {
    id: String, sku: String, title: String, brand: String, category: String,
    price_cents: i64, rating: f64, review_count: u32, in_stock: bool,
    badge: Option<String>, summary: String, description: String, specs: Vec<Spec>,
    image_url: String, gallery_urls: Vec<String>, accent_hex: String,
}

/// Shared product handle compared by pointer so memoized components skip cheaply.
#[derive(Clone)]
struct P(Rc<Product>);
impl PartialEq for P { fn eq(&self, o: &Self) -> bool { Rc::ptr_eq(&self.0, &o.0) } }
impl Deref for P { type Target = Product; fn deref(&self) -> &Product { &self.0 } }

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
struct ProductsPage { total: usize, offset: usize, limit: usize, has_more: bool, items: Vec<Product> }

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
struct CheckoutResp {
    order_id: String, accepted_at: String, promo_applied: bool,
    subtotal_cents: i64, discount_cents: i64, tax_cents: i64, total_cents: i64,
}

#[derive(Clone, PartialEq)]
struct CartLine { product: P, qty: u32 }

#[derive(Clone, Copy)]
struct St {
    theme: Signal<String>, config: Signal<Option<Config>>, error: Signal<Option<String>>,
    products: Signal<Vec<P>>, total: Signal<usize>, has_more: Signal<bool>, loading: Signal<bool>,
    req_gen: Signal<u64>, category: Signal<String>, query: Signal<String>, sort: Signal<String>,
    pdp: Signal<Option<P>>, gallery_idx: Signal<usize>, qty: Signal<u32>, pdp_added: Signal<bool>,
    cart: Signal<Vec<CartLine>>, cart_open: Signal<bool>, promo_input: Signal<String>,
    promo_applied: Signal<bool>, promo_msg: Signal<Option<(bool, String)>>,
    order: Signal<Option<CheckoutResp>>, checking_out: Signal<bool>, checkout_err: Signal<Option<String>>,
}

fn query_param(key: &str) -> Option<String> {
    let search = web_sys::window()?.location().search().ok()?;
    search.trim_start_matches('?').split('&').find_map(|pair| {
        let mut it = pair.splitn(2, '=');
        if it.next() == Some(key) {
            js_sys::decode_uri_component(it.next().unwrap_or("")).ok().map(String::from)
        } else {
            None
        }
    })
}

fn env() -> &'static (String, String) {
    static ENV: OnceLock<(String, String)> = OnceLock::new();
    ENV.get_or_init(|| {
        let base = query_param("fixtureBaseUrl").filter(|s| !s.is_empty()).unwrap_or_else(|| DEFAULT_BASE.into());
        (base.trim_end_matches('/').to_string(), query_param("runNonce").unwrap_or_default())
    })
}

fn enc(s: &str) -> String { String::from(js_sys::encode_uri_component(s)) }

fn asset(path: &str, extra: &str) -> String {
    let (base, nonce) = env();
    let sep = if path.contains('?') { '&' } else { '?' };
    format!("{base}{path}{sep}{extra}nonce={}", enc(nonce))
}

fn product_img(id: &str, view: &str, size: u32) -> String {
    asset(&format!("/assets/product/{id}/{view}.bmp"), &format!("size={size}&"))
}

fn money(c: i64) -> String {
    let (neg, c) = (c < 0, c.abs());
    let digits = (c / 100).to_string();
    let mut out = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 { out.push(','); }
        out.push(ch);
    }
    format!("{}${}.{:02}", if neg { "-" } else { "" }, out, c % 100)
}

fn js_err(e: JsValue) -> String { format!("{e:?}") }

fn storage() -> Option<web_sys::Storage> { web_sys::window()?.local_storage().ok().flatten() }

fn store_el() -> Option<web_sys::Element> { web_sys::window()?.document()?.get_element_by_id("store-scroll") }

async fn fetch_json<T: DeserializeOwned>(path: &str, method: &str, body: Option<String>) -> Result<T, String> {
    let (base, nonce) = env();
    let opts = web_sys::RequestInit::new();
    opts.set_method(method);
    opts.set_mode(web_sys::RequestMode::Cors);
    if let Some(b) = &body { opts.set_body(&JsValue::from_str(b)); }
    let req = web_sys::Request::new_with_str_and_init(&format!("{base}{path}"), &opts).map_err(js_err)?;
    req.headers().set("X-AppBench-Run-Nonce", nonce).map_err(js_err)?;
    if body.is_some() { req.headers().set("Content-Type", "application/json").map_err(js_err)?; }
    let win = web_sys::window().ok_or("no window")?;
    let resp: web_sys::Response = JsFuture::from(win.fetch_with_request(&req)).await.map_err(js_err)?.dyn_into().map_err(js_err)?;
    if !resp.ok() { return Err(format!("HTTP {}", resp.status())); }
    let text = JsFuture::from(resp.text().map_err(js_err)?).await.map_err(js_err)?.as_string().unwrap_or_default();
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn load(mut s: St, reset: bool) {
    spawn(async move {
        if reset {
            s.req_gen += 1;
            s.products.set(Vec::new());
            s.has_more.set(true);
            s.error.set(None);
            if let Some(el) = store_el() { el.set_scroll_top(0); }
        } else if *s.loading.peek() || !*s.has_more.peek() {
            return;
        }
        let gen = *s.req_gen.peek();
        s.loading.set(true);
        let offset = if reset { 0 } else { s.products.peek().len() };
        let mut url = format!("/api/v1/evercart/products?offset={offset}&limit=40");
        let cat = s.category.peek().clone();
        if cat != "All" { url.push_str(&format!("&category={}", enc(&cat))); }
        let q = s.query.peek().trim().to_string();
        if !q.is_empty() { url.push_str(&format!("&q={}", enc(&q))); }
        url.push_str(&format!("&sort={}", enc(&s.sort.peek())));
        let res = fetch_json::<ProductsPage>(&url, "GET", None).await;
        if *s.req_gen.peek() != gen { return; }
        match res {
            Ok(page) => {
                let len = {
                    let mut list = s.products.write();
                    for it in page.items {
                        if !list.iter().any(|p| p.id == it.id) { list.push(P(Rc::new(it))); }
                    }
                    list.len()
                };
                s.total.set(page.total);
                s.has_more.set(page.has_more && len < page.total);
            }
            Err(e) => s.error.set(Some(format!("Could not load products: {e}"))),
        }
        s.loading.set(false);
    });
}

fn add_to_cart(mut s: St, p: P, n: u32) {
    let mut c = s.cart.write();
    match c.iter_mut().find(|l| l.product.id == p.id) {
        Some(l) => l.qty += n,
        None => c.push(CartLine { product: p, qty: n }),
    }
}

fn change_qty(mut s: St, id: &str, delta: i32) {
    s.cart.write().retain_mut(|l| {
        if l.product.id == id { l.qty = (l.qty as i32 + delta).max(0) as u32; }
        l.qty > 0
    });
}

fn open_pdp(mut s: St, p: P) {
    let id = p.id.clone();
    s.pdp.set(Some(p));
    s.gallery_idx.set(0);
    s.qty.set(1);
    s.pdp_added.set(false);
    spawn(async move {
        if let Ok(full) = fetch_json::<Product>(&format!("/api/v1/evercart/products/{}", enc(&id)), "GET", None).await {
            let same = s.pdp.peek().as_ref().map(|x| x.id == id).unwrap_or(false);
            if same { s.pdp.set(Some(P(Rc::new(full)))); }
        }
    });
}

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

fn app() -> Element {
    let st = St {
        theme: use_signal(|| storage().and_then(|s| s.get_item("evercart-theme").ok().flatten()).unwrap_or_else(|| "light".into())),
        config: use_signal(|| None), error: use_signal(|| None), products: use_signal(Vec::new),
        total: use_signal(|| 0), has_more: use_signal(|| true), loading: use_signal(|| false),
        req_gen: use_signal(|| 0), category: use_signal(|| "All".to_string()), query: use_signal(String::new),
        sort: use_signal(|| "featured".to_string()), pdp: use_signal(|| None), gallery_idx: use_signal(|| 0),
        qty: use_signal(|| 1), pdp_added: use_signal(|| false), cart: use_signal(Vec::new),
        cart_open: use_signal(|| false), promo_input: use_signal(String::new), promo_applied: use_signal(|| false),
        promo_msg: use_signal(|| None), order: use_signal(|| None), checking_out: use_signal(|| false),
        checkout_err: use_signal(|| None),
    };
    use_context_provider(|| st);
    use_hook(move || {
        let mut s = st;
        spawn(async move {
            match fetch_json::<Config>("/api/v1/evercart/config", "GET", None).await {
                Ok(c) => s.config.set(Some(c)),
                Err(e) => s.error.set(Some(format!("Could not load store config: {e}"))),
            }
        });
        load(st, true);
    });
    let theme_cls = st.theme.read().clone();
    let show_pdp = st.pdp.read().is_some();
    let show_cart = *st.cart_open.read();
    rsx! {
        div { class: "app {theme_cls}", "data-testid": "app-root",
            style { "{CSS}" }
            Storefront {}
            if show_pdp { Pdp {} }
            if show_cart { Drawer {} }
        }
    }
}

#[component]
fn Storefront() -> Element {
    let s = use_context::<St>();
    let loaded = s.products.read().len();
    let total = *s.total.read();
    let err = s.error.read().clone();
    let loading = *s.loading.read();
    let has_more = *s.has_more.read();
    rsx! {
        div { id: "store-scroll", class: "store", "data-testid": "screen-storefront",
            onscroll: move |_| {
                if *s.has_more.peek() && !*s.loading.peek() {
                    if let Some(el) = store_el() {
                        if el.scroll_height() - el.scroll_top() - el.client_height() < 1400 { load(s, false); }
                    }
                }
            },
            TopBar {}
            main { class: "content",
                if let Some(e) = err.clone() { div { class: "error", role: "alert", "{e}" } }
                HeroBanner {}
                Chips {}
                div { class: "status muted", "Showing {loaded} of {total} products" }
                Grid {}
                div { class: "status muted center",
                    if loading { "Loading more products…" }
                    else if loaded == 0 && err.is_none() { "No products match your filters." }
                    else if !has_more { "You've reached the end of the catalog." }
                }
            }
        }
    }
}

#[component]
fn TopBar() -> Element {
    let mut s = use_context::<St>();
    let count: u32 = s.cart.read().iter().map(|l| l.qty).sum();
    let dark = *s.theme.read() == "dark";
    rsx! {
        header { class: "topbar",
            div { class: "logo", "Ever", span { "Cart" } }
            input { class: "search", r#type: "search", "data-testid": "input-search", "aria-label": "Search products",
                placeholder: "Search products, brands…", value: "{s.query}",
                oninput: move |e| { s.query.set(e.value()); load(s, true); } }
            select { class: "sort", "data-testid": "select-sort", "aria-label": "Sort products", value: "{s.sort}",
                onchange: move |e| { s.sort.set(e.value()); load(s, true); },
                option { value: "featured", "Featured" }
                option { value: "price_asc", "Price: Low→High" }
                option { value: "price_desc", "Price: High→Low" }
                option { value: "rating", "Rating" }
            }
            button { class: "icon-btn", r#type: "button", "aria-label": "Toggle theme",
                onclick: move |_| {
                    let next = if *s.theme.peek() == "dark" { "light" } else { "dark" };
                    if let Some(st) = storage() { let _ = st.set_item("evercart-theme", next); }
                    s.theme.set(next.to_string());
                },
                if dark { "☀" } else { "☾" }
            }
            button { class: "cart-btn", r#type: "button", "data-testid": "btn-open-cart", "aria-label": "Open cart, {count} items",
                onclick: move |_| s.cart_open.set(true),
                "🛒 Cart"
                span { class: "cart-badge", "data-testid": "cart-badge", "{count}" }
            }
        }
    }
}

#[component]
fn HeroBanner() -> Element {
    let mut s = use_context::<St>();
    let cfg = s.config.read();
    let featured = cfg.as_ref().map(|c| c.featured_category.clone()).unwrap_or_default();
    let fb = featured.clone();
    let title = cfg.as_ref().map(|c| c.hero_banner.title.clone()).unwrap_or_default();
    let sub = cfg.as_ref().map(|c| c.hero_banner.subtitle.clone()).unwrap_or_default();
    let img = cfg.as_ref().map(|c| c.hero_banner.image_url.clone()).filter(|u| !u.is_empty()).map(|u| asset(&u, ""));
    drop(cfg);
    rsx! {
        section { class: "hero", "data-testid": "hero-banner",
            div { class: "hero-text",
                span { class: "eyebrow", "Featured collection · {featured}" }
                h1 { "{title}" }
                p { "{sub}" }
                button { class: "btn primary", r#type: "button",
                    onclick: move |_| { s.category.set(fb.clone()); load(s, true); },
                    "Shop {featured}" }
            }
            div { class: "hero-img ph",
                if let Some(src) = img { img { src: "{src}", alt: "{title}", "decoding": "async", "fetchpriority": "high", width: "512", height: "512" } }
            }
        }
    }
}

#[component]
fn Chips() -> Element {
    let mut s = use_context::<St>();
    let cats: Vec<String> = s.config.read().as_ref().map(|c| c.categories.clone()).filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_CATS.iter().map(|c| c.to_string()).collect());
    let cur = s.category.read().clone();
    rsx! {
        nav { class: "chips", "aria-label": "Categories",
            for c in cats {
                {
                    let c2 = c.clone();
                    let tid = format!("cat-chip-{}", c.to_lowercase());
                    let on = c == cur;
                    rsx! { button { key: "{tid}", class: if on { "chip active" } else { "chip" }, r#type: "button", "data-testid": "{tid}",
                        "aria-pressed": if on { "true" } else { "false" },
                        onclick: move |_| { s.category.set(c2.clone()); load(s, true); }, "{c}" } }
                }
            }
        }
    }
}

#[component]
fn Grid() -> Element {
    let s = use_context::<St>();
    let list = s.products.read().clone();
    rsx! {
        div { class: "grid", "data-testid": "product-grid", role: "list",
            for (i, p) in list.into_iter().enumerate() {
                Card { key: "{p.id}", p: p.clone(), eager: i < EAGER }
            }
        }
    }
}

#[component]
fn Card(p: P, eager: bool) -> Element {
    let s = use_context::<St>();
    let (p1, p2) = (p.clone(), p.clone());
    let id = &p.id;
    let price = money(p.price_cents);
    let rating = format!("{:.1}", p.rating);
    let img = product_img(id, "main", 256);
    let badge = p.badge.clone().filter(|b| !b.is_empty());
    let badge_cls = badge.as_ref().map(|b| format!("badge b-{}", b.to_lowercase().replace(' ', "-"))).unwrap_or_default();
    let ld = if eager { "eager" } else { "lazy" };
    let pr = if eager { "high" } else { "auto" };
    rsx! {
        div { class: "card", role: "listitem", tabindex: "0", "data-testid": "product-card-{id}",
            "aria-label": "{p.brand} {p.title}", onclick: move |_| open_pdp(s, p1.clone()),
            div { class: "ph",
                img { src: "{img}", alt: "{p.title}", "loading": "{ld}", "fetchpriority": "{pr}", "decoding": "async", width: "256", height: "256" }
                if let Some(b) = badge { span { class: "{badge_cls}", "{b}" } }
            }
            div { class: "card-body",
                div { class: "brand", "{p.brand}" }
                div { class: "title", "{p.title}" }
                div { class: "meta", span { class: "stars", "★ {rating}" } span { class: "muted", " ({p.review_count})" } }
                div { class: "row",
                    span { class: "price", "{price}" }
                    button { class: "btn small", r#type: "button", "data-testid": "btn-quick-add-{id}", disabled: !p.in_stock,
                        "aria-label": "Add {p.title} to cart",
                        onclick: move |e| { e.stop_propagation(); add_to_cart(s, p2.clone(), 1); },
                        if p.in_stock { "Add" } else { "Sold out" }
                    }
                }
            }
        }
    }
}

#[component]
fn Pdp() -> Element {
    let mut s = use_context::<St>();
    let Some(p) = s.pdp.read().clone() else { return rsx! {} };
    let idx = *s.gallery_idx.read();
    let main_img = product_img(&p.id, GALLERY[idx.min(2)], 512);
    let price = money(p.price_cents);
    let rating = format!("{:.1}", p.rating);
    let (stock_cls, stock_txt) = if p.in_stock { ("stock ok", "● In stock") } else { ("stock out", "● Out of stock") };
    let q = *s.qty.read();
    let added = *s.pdp_added.read();
    rsx! {
        div { class: "pdp", "data-testid": "screen-pdp",
            div { class: "pdp-bar",
                button { class: "btn ghost", r#type: "button", "data-testid": "btn-pdp-back", onclick: move |_| s.pdp.set(None), "← Back" }
                span { class: "muted", "{p.category}" }
            }
            div { class: "pdp-body",
                div { class: "gallery",
                    div { class: "ph main-img", img { src: "{main_img}", alt: "{p.title}", "decoding": "async", "fetchpriority": "high", width: "512", height: "512" } }
                    div { class: "thumbs",
                        for (i, v) in GALLERY.iter().enumerate() {
                            button { key: "{i}", class: if i == idx { "thumb active" } else { "thumb" }, r#type: "button",
                                "data-testid": "pdp-thumb-{i}", "aria-label": "View image {i}",
                                onclick: move |_| s.gallery_idx.set(i),
                                img { src: "{product_img(&p.id, v, 256)}", alt: "", "decoding": "async", width: "256", height: "256" } }
                        }
                    }
                }
                div { class: "info",
                    div { class: "brand", "{p.brand}" }
                    h2 { "{p.title}" }
                    div { class: "muted", "SKU {p.sku}" }
                    div { class: "meta", span { class: "stars", "★ {rating}" } span { class: "muted", " · {p.review_count} reviews" } }
                    div { class: "pdp-price", "{price}" }
                    div { class: "{stock_cls}", "{stock_txt}" }
                    p { class: "desc", "{p.description}" }
                    if !p.specs.is_empty() {
                        table { class: "specs",
                            tbody { for sp in p.specs.iter() { tr { th { "{sp.label}" } td { "{sp.value}" } } } }
                        }
                    }
                    div { class: "buy",
                        div { class: "stepper",
                            button { r#type: "button", "data-testid": "pdp-qty-dec", "aria-label": "Decrease quantity", onclick: move |_| { let v = *s.qty.peek(); s.qty.set(v.saturating_sub(1).max(1)); }, "−" }
                            span { "data-testid": "pdp-qty-value", "{q}" }
                            button { r#type: "button", "data-testid": "pdp-qty-inc", "aria-label": "Increase quantity", onclick: move |_| { let v = *s.qty.peek(); s.qty.set((v + 1).min(99)); }, "+" }
                        }
                        button { class: "btn primary grow", r#type: "button", "data-testid": "btn-pdp-add-cart", disabled: !p.in_stock,
                            onclick: move |_| {
                                let cur = s.pdp.peek().clone();
                                if let Some(p) = cur { let n = *s.qty.peek(); add_to_cart(s, p, n); s.pdp_added.set(true); }
                            },
                            "Add to Cart"
                        }
                    }
                    if added { div { class: "ok-msg", role: "status", "✓ Added to cart" } }
                }
            }
        }
    }
}

#[component]
fn Drawer() -> Element {
    let mut s = use_context::<St>();
    let cart_val = s.cart.read().clone();
    let (tax_rate, pct) = s.config.read().as_ref().map(|c| (c.tax_rate, c.discount_pct)).unwrap_or((0.0, 0.0));
    let subtotal: i64 = cart_val.iter().map(|l| l.product.price_cents * l.qty as i64).sum();
    let discount = if *s.promo_applied.read() { (subtotal as f64 * pct / 100.0).round() as i64 } else { 0 };
    let tax = ((subtotal - discount) as f64 * tax_rate).round() as i64;
    let grand = subtotal - discount + tax;
    let tax_label = format!("Tax ({:.2}%)", tax_rate * 100.0);
    let order_val = s.order.read().clone();
    let busy = *s.checking_out.read();
    rsx! {
        div { class: "backdrop", onclick: move |_| s.cart_open.set(false) }
        aside { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": "Shopping cart", "data-testid": "drawer-cart",
            div { class: "drawer-head",
                h2 { "Your Cart" }
                button { class: "icon-btn", r#type: "button", "aria-label": "Close cart", onclick: move |_| s.cart_open.set(false), "✕" }
            }
            if let Some(o) = order_val {
                div { class: "confirm", role: "status",
                    strong { "Order confirmed 🎉" }
                    div { "Order ID: " span { "data-testid": "order-confirmation-id", "{o.order_id}" } }
                    div { class: "muted", "Charged {money(o.total_cents)} · {o.accepted_at}" }
                }
            }
            div { class: "lines",
                if cart_val.is_empty() { div { class: "muted center pad", "Your cart is empty." } }
                for l in cart_val.iter() {
                    {
                        let id = l.product.id.clone();
                        let (id1, id2, id3) = (id.clone(), id.clone(), id.clone());
                        let img = product_img(&id, "main", 256);
                        rsx! {
                            div { key: "{id}", class: "line", "data-testid": "cart-line-{id}",
                                div { class: "ph line-img", img { src: "{img}", alt: "", "decoding": "async", width: "256", height: "256" } }
                                div { class: "line-info",
                                    div { class: "title", "{l.product.title}" }
                                    div { class: "muted", "{money(l.product.price_cents)}" }
                                    div { class: "stepper small",
                                        button { r#type: "button", "data-testid": "cart-dec-{id}", "aria-label": "Decrease", onclick: move |_| change_qty(s, &id1, -1), "−" }
                                        span { "{l.qty}" }
                                        button { r#type: "button", "data-testid": "cart-inc-{id}", "aria-label": "Increase", onclick: move |_| change_qty(s, &id2, 1), "+" }
                                    }
                                }
                                button { class: "link", r#type: "button", "data-testid": "cart-remove-{id}", onclick: move |_| change_qty(s, &id3, -10000), "Remove" }
                            }
                        }
                    }
                }
            }
            div { class: "summary",
                div { class: "promo",
                    input { "data-testid": "input-promo", "aria-label": "Promo code", placeholder: "Promo code", value: "{s.promo_input}",
                        oninput: move |e| s.promo_input.set(e.value()) }
                    button { class: "btn", r#type: "button", "data-testid": "btn-apply-promo",
                        onclick: move |_| {
                            let code = s.promo_input.peek().trim().to_uppercase();
                            let expected = s.config.peek().as_ref().map(|c| c.discount_code.to_uppercase()).unwrap_or_default();
                            if !code.is_empty() && code == expected {
                                s.promo_applied.set(true);
                                s.promo_msg.set(Some((true, format!("{code} applied — {pct}% off"))));
                            } else {
                                s.promo_applied.set(false);
                                s.promo_msg.set(Some((false, "Invalid promo code".into())));
                            }
                        },
                        "Apply"
                    }
                }
                if let Some((ok, m)) = s.promo_msg.read().clone() { div { class: if ok { "ok-msg" } else { "err-msg" }, "{m}" } }
                div { class: "sum-row", span { "Subtotal" } span { "{money(subtotal)}" } }
                if discount > 0 { div { class: "sum-row discount", span { "Discount" } span { "−{money(discount)}" } } }
                div { class: "sum-row", span { "{tax_label}" } span { "{money(tax)}" } }
                div { class: "sum-row grand", span { "Total" } span { "data-testid": "cart-total", "{money(grand)}" } }
                if let Some(e) = s.checkout_err.read().clone() { div { class: "err-msg", "Checkout failed: {e}" } }
                button { class: "btn primary full", r#type: "button", "data-testid": "btn-checkout",
                    disabled: cart_val.is_empty() || busy,
                    onclick: move |_| {
                        if s.cart.peek().is_empty() || *s.checking_out.peek() { return; }
                        let items: Vec<serde_json::Value> = s.cart.peek().iter()
                            .map(|l| serde_json::json!({ "productId": l.product.id, "quantity": l.qty })).collect();
                        let promo = if *s.promo_applied.peek() { s.config.peek().as_ref().map(|c| c.discount_code.clone()) } else { None };
                        let body = serde_json::json!({ "items": items, "promoCode": promo }).to_string();
                        s.checking_out.set(true);
                        s.checkout_err.set(None);
                        spawn(async move {
                            match fetch_json::<CheckoutResp>("/api/v1/evercart/checkout", "POST", Some(body)).await {
                                Ok(r) => {
                                    s.order.set(Some(r));
                                    s.cart.set(Vec::new());
                                    s.promo_applied.set(false);
                                    s.promo_input.set(String::new());
                                    s.promo_msg.set(None);
                                }
                                Err(e) => s.checkout_err.set(Some(e)),
                            }
                            s.checking_out.set(false);
                        });
                    },
                    if busy { "Placing order…" } else { "Checkout" }
                }
            }
        }
    }
}

const CSS: &str = r#"
*{box-sizing:border-box}
html,body{margin:0;height:100%;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif}
.app{--accent:#2563eb;height:100vh;background:var(--bg);color:var(--text)}
.light{--bg:#f4f6fb;--card:#fff;--text:#0f172a;--muted:#64748b;--border:#e2e8f0;--ph:#e6e9f1;--chip:#fff;--link:#1d4ed8}
.dark{--bg:#0a0f1d;--card:#141a2d;--text:#f1f5f9;--muted:#9aa8bd;--border:#27314b;--ph:#1c2440;--chip:#18203a;--link:#93c5fd}
.muted{color:var(--muted)}.center{text-align:center}.pad{padding:32px 0}
.store{height:100vh;overflow-y:auto}
.topbar{position:sticky;top:0;z-index:10;display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 20px;background:var(--card);border-bottom:1px solid var(--border)}
.logo{font-weight:800;font-size:22px;letter-spacing:-.5px}.logo span{color:var(--accent)}
.search{flex:1 1 220px;min-width:0;padding:10px 14px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:14px}
.sort,.promo input{padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--bg);color:var(--text);font-size:14px}
button{font:inherit;cursor:pointer}button:disabled{opacity:.5;cursor:not-allowed}
button:focus-visible,.card:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.icon-btn{width:40px;height:40px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text)}
.cart-btn{display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:10px;border:none;background:var(--accent);color:#fff;font-weight:600}
.cart-badge{min-width:22px;padding:2px 7px;border-radius:999px;background:#fff;color:#1e3a8a;font-size:12px;font-weight:800;text-align:center}
.content{max-width:1320px;margin:0 auto;padding:20px}
.error{padding:12px 16px;border-radius:10px;background:#fee2e2;color:#991b1b;margin-bottom:16px}
.hero{display:grid;grid-template-columns:1fr;gap:20px;align-items:center;padding:24px;border-radius:20px;background:linear-gradient(135deg,#1e3a8a,#2563eb 60%,#7c3aed);color:#fff;overflow:hidden}
@media(min-width:700px){.hero{grid-template-columns:1.3fr 1fr}}
.hero h1{margin:8px 0;font-size:32px;line-height:1.15}.hero p{margin:0 0 16px;opacity:.9;font-size:16px}
.eyebrow{font-size:12px;text-transform:uppercase;letter-spacing:1.5px;opacity:.85;font-weight:700}
.hero-img{border-radius:16px;max-width:320px;width:100%;justify-self:center;background:rgba(255,255,255,.15)}
.ph{position:relative;aspect-ratio:1/1;background:var(--ph);overflow:hidden}
.ph img{display:block;width:100%;height:100%;object-fit:cover}
.chips{display:flex;gap:8px;overflow-x:auto;padding:18px 0 8px;scrollbar-width:none}
.chip{flex:0 0 auto;padding:8px 16px;border-radius:999px;border:1px solid var(--border);background:var(--chip);color:var(--text);font-weight:600;font-size:14px}
.chip.active{background:var(--accent);border-color:var(--accent);color:#fff}
.status{font-size:13px;padding:8px 0}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(min-width:900px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}}
@media(min-width:1200px){.grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;overflow:hidden;cursor:pointer;content-visibility:auto;contain-intrinsic-size:auto 360px;transition:transform .15s,box-shadow .15s}
.card:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(15,23,42,.12)}
.badge{position:absolute;top:8px;left:8px;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:800;color:#fff;background:#2563eb}
.b-new{background:#059669}.b-best-seller{background:#b45309}
.card-body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:4px}
.brand{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.8px;color:var(--muted)}
.title{font-size:14px;font-weight:600;line-height:1.3;min-height:2.6em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.meta{font-size:13px}.stars{color:#d97706;font-weight:700}
.row{display:flex;justify-content:space-between;align-items:center;margin-top:4px}
.price{font-size:17px;font-weight:800;font-variant-numeric:tabular-nums}
.btn{padding:10px 16px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font-weight:700}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.hero .btn.primary{background:#fff;color:#1e3a8a;border-color:#fff}
.btn.small{padding:6px 14px;background:var(--accent);border-color:var(--accent);color:#fff;font-size:13px}
.btn.ghost{background:transparent}.btn.full{width:100%;margin-top:12px;padding:14px}.grow{flex:1}
.pdp{position:fixed;inset:0;z-index:20;background:var(--bg);overflow-y:auto}
.pdp-bar{position:sticky;top:0;display:flex;align-items:center;gap:12px;padding:12px 20px;background:var(--card);border-bottom:1px solid var(--border);z-index:1}
.pdp-body{max-width:1100px;margin:0 auto;padding:20px;display:grid;gap:28px;grid-template-columns:1fr}
@media(min-width:900px){.pdp-body{grid-template-columns:1fr 1fr}}
.main-img{border-radius:16px;border:1px solid var(--border)}
.thumbs{display:flex;gap:10px;margin-top:12px}
.thumb{width:76px;height:76px;padding:0;border-radius:10px;overflow:hidden;border:2px solid var(--border);background:var(--ph)}
.thumb.active{border-color:var(--accent)}.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.info h2{margin:4px 0 6px;font-size:26px}
.pdp-price{font-size:28px;font-weight:800;margin:12px 0 4px}
.stock{font-weight:700;font-size:14px}.stock.ok{color:#059669}.stock.out{color:#dc2626}
.desc{line-height:1.6}
.specs{width:100%;border-collapse:collapse;font-size:14px;margin:12px 0}
.specs th,.specs td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--border)}.specs th{color:var(--muted);width:40%;font-weight:600}
.buy{display:flex;gap:12px;align-items:center;margin-top:16px}
.stepper{display:flex;align-items:center;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:var(--card)}
.stepper button{width:40px;height:42px;border:none;background:transparent;color:var(--text);font-size:18px}
.stepper span{min-width:32px;text-align:center;font-weight:700}
.stepper.small{width:max-content;margin-top:6px}.stepper.small button{width:30px;height:30px}
.ok-msg{color:#059669;font-weight:600;margin-top:8px;font-size:14px}.err-msg{color:#dc2626;font-weight:600;margin-top:8px;font-size:14px}
.backdrop{position:fixed;inset:0;z-index:30;background:rgba(2,6,23,.55)}
.drawer{position:fixed;top:0;right:0;bottom:0;z-index:31;width:min(420px,100vw);background:var(--card);color:var(--text);display:flex;flex-direction:column;box-shadow:-12px 0 40px rgba(0,0,0,.25)}
.drawer-head{display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid var(--border)}.drawer-head h2{margin:0;font-size:20px}
.confirm{margin:12px 20px 0;padding:12px 14px;border-radius:12px;background:#dcfce7;color:#14532d;display:flex;flex-direction:column;gap:4px;font-size:14px}
.confirm .muted{color:#166534}
.lines{flex:1;overflow-y:auto;padding:8px 20px}
.line{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-bottom:1px solid var(--border)}
.line-img{width:64px;flex:0 0 64px;border-radius:10px}.line-info{flex:1;min-width:0}
.link{border:none;background:none;color:var(--link);font-weight:600;font-size:13px}
.summary{padding:16px 20px;border-top:1px solid var(--border)}
.promo{display:flex;gap:8px}.promo input{flex:1;min-width:0}
.sum-row{display:flex;justify-content:space-between;padding:5px 0;font-size:14px;font-variant-numeric:tabular-nums}
.discount{color:#059669}.grand{font-size:18px;font-weight:800;border-top:1px solid var(--border);margin-top:6px;padding-top:10px}
"#;
