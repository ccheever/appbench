use dioxus::prelude::*;
use serde::{de::DeserializeOwned, Deserialize};
use std::sync::OnceLock;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;

const DEFAULT_BASE: &str = "http://127.0.0.1:4747";
const DEFAULT_CATS: [&str; 7] = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
const GALLERY: [&str; 3] = ["main", "angle-2", "angle-3"];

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
struct CartLine { product: Product, qty: u32 }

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

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

fn app() -> Element {
    let mut theme = use_signal(|| storage().and_then(|s| s.get_item("evercart-theme").ok().flatten()).unwrap_or_else(|| "light".into()));
    let mut config = use_signal(|| None::<Config>);
    let mut error = use_signal(|| None::<String>);
    let mut products = use_signal(Vec::<Product>::new);
    let mut total = use_signal(|| 0usize);
    let mut has_more = use_signal(|| true);
    let mut loading = use_signal(|| false);
    let mut req_gen = use_signal(|| 0u64);
    let mut category = use_signal(|| "All".to_string());
    let mut query = use_signal(String::new);
    let mut sort = use_signal(|| "featured".to_string());
    let mut pdp = use_signal(|| None::<Product>);
    let mut gallery_idx = use_signal(|| 0usize);
    let mut qty = use_signal(|| 1u32);
    let mut pdp_added = use_signal(|| false);
    let mut cart = use_signal(Vec::<CartLine>::new);
    let mut cart_open = use_signal(|| false);
    let mut promo_input = use_signal(String::new);
    let mut promo_applied = use_signal(|| false);
    let mut promo_msg = use_signal(|| None::<(bool, String)>);
    let mut order = use_signal(|| None::<CheckoutResp>);
    let mut checking_out = use_signal(|| false);
    let mut checkout_err = use_signal(|| None::<String>);

    let mut load = move |reset: bool| {
        spawn(async move {
            if reset {
                req_gen += 1;
                products.set(Vec::new());
                has_more.set(true);
                error.set(None);
                if let Some(el) = store_el() { el.set_scroll_top(0); }
            } else if *loading.peek() || !*has_more.peek() {
                return;
            }
            let gen = *req_gen.peek();
            loading.set(true);
            let offset = if reset { 0 } else { products.peek().len() };
            let mut url = format!("/api/v1/evercart/products?offset={offset}&limit=40");
            let cat = category.peek().clone();
            if cat != "All" { url.push_str(&format!("&category={}", enc(&cat))); }
            let q = query.peek().trim().to_string();
            if !q.is_empty() { url.push_str(&format!("&q={}", enc(&q))); }
            url.push_str(&format!("&sort={}", enc(&sort.peek())));
            let res = fetch_json::<ProductsPage>(&url, "GET", None).await;
            if *req_gen.peek() != gen { return; }
            match res {
                Ok(page) => {
                    let len = {
                        let mut list = products.write();
                        for it in page.items {
                            if !list.iter().any(|p| p.id == it.id) { list.push(it); }
                        }
                        list.len()
                    };
                    total.set(page.total);
                    has_more.set(page.has_more && len < page.total);
                }
                Err(e) => error.set(Some(format!("Could not load products: {e}"))),
            }
            loading.set(false);
        });
    };

    use_effect(move || {
        spawn(async move {
            match fetch_json::<Config>("/api/v1/evercart/config", "GET", None).await {
                Ok(c) => config.set(Some(c)),
                Err(e) => error.set(Some(format!("Could not load store config: {e}"))),
            }
        });
        load(true);
    });

    let mut add_to_cart = move |p: Product, n: u32| {
        let mut c = cart.write();
        match c.iter_mut().find(|l| l.product.id == p.id) {
            Some(l) => l.qty += n,
            None => c.push(CartLine { product: p, qty: n }),
        }
    };
    let mut change_qty = move |id: String, delta: i32| {
        cart.write().retain_mut(|l| {
            if l.product.id == id { l.qty = (l.qty as i32 + delta).max(0) as u32; }
            l.qty > 0
        });
    };
    let mut open_pdp = move |p: Product| {
        let id = p.id.clone();
        pdp.set(Some(p));
        gallery_idx.set(0);
        qty.set(1);
        pdp_added.set(false);
        spawn(async move {
            if let Ok(full) = fetch_json::<Product>(&format!("/api/v1/evercart/products/{}", enc(&id)), "GET", None).await {
                let same = pdp.peek().as_ref().map(|x| x.id == id).unwrap_or(false);
                if same { pdp.set(Some(full)); }
            }
        });
    };

    let theme_cls = theme();
    let cfg = config.read().clone();
    let cats: Vec<String> = cfg.as_ref().map(|c| c.categories.clone()).filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_CATS.iter().map(|s| s.to_string()).collect());
    let cur_cat = category();
    let featured = cfg.as_ref().map(|c| c.featured_category.clone()).unwrap_or_default();
    let featured_btn = featured.clone();
    let hero_title = cfg.as_ref().map(|c| c.hero_banner.title.clone()).unwrap_or_default();
    let hero_sub = cfg.as_ref().map(|c| c.hero_banner.subtitle.clone()).unwrap_or_default();
    let hero_img = cfg.as_ref().map(|c| c.hero_banner.image_url.clone()).filter(|s| !s.is_empty()).map(|u| asset(&u, ""));
    let tax_rate = cfg.as_ref().map(|c| c.tax_rate).unwrap_or(0.0);
    let pct = cfg.as_ref().map(|c| c.discount_pct).unwrap_or(0.0);
    let cart_val = cart.read().clone();
    let count: u32 = cart_val.iter().map(|l| l.qty).sum();
    let subtotal: i64 = cart_val.iter().map(|l| l.product.price_cents * l.qty as i64).sum();
    let discount = if promo_applied() { (subtotal as f64 * pct / 100.0).round() as i64 } else { 0 };
    let tax = ((subtotal - discount) as f64 * tax_rate).round() as i64;
    let grand = subtotal - discount + tax;
    let loaded = products.read().len();
    let pdp_val = pdp.read().clone();
    let order_val = order.read().clone();
    let tax_label = format!("Tax ({:.2}%)", tax_rate * 100.0);

    rsx! {
        div { class: "app {theme_cls}", "data-testid": "app-root",
            style { "{CSS}" }
            div { id: "store-scroll", class: "store", "data-testid": "screen-storefront",
                onscroll: move |_| {
                    if let Some(el) = store_el() {
                        let remaining = el.scroll_height() - el.scroll_top() - el.client_height();
                        if remaining < 1400 && *has_more.peek() && !*loading.peek() { load(false); }
                    }
                },
                header { class: "topbar",
                    div { class: "logo", "Ever", span { "Cart" } }
                    input { class: "search", r#type: "search", "data-testid": "input-search", "aria-label": "Search products",
                        placeholder: "Search products, brands…", value: "{query}",
                        oninput: move |e| { query.set(e.value()); load(true); } }
                    select { class: "sort", "data-testid": "select-sort", "aria-label": "Sort products", value: "{sort}",
                        onchange: move |e| { sort.set(e.value()); load(true); },
                        option { value: "featured", "Featured" }
                        option { value: "price_asc", "Price: Low→High" }
                        option { value: "price_desc", "Price: High→Low" }
                        option { value: "rating", "Rating" }
                    }
                    button { class: "icon-btn", r#type: "button", "aria-label": "Toggle theme",
                        onclick: move |_| {
                            let next = if theme() == "dark" { "light" } else { "dark" };
                            if let Some(s) = storage() { let _ = s.set_item("evercart-theme", next); }
                            theme.set(next.to_string());
                        },
                        if theme_cls == "dark" { "☀" } else { "☾" }
                    }
                    button { class: "cart-btn", r#type: "button", "data-testid": "btn-open-cart", "aria-label": "Open cart, {count} items",
                        onclick: move |_| cart_open.set(true),
                        "🛒 Cart"
                        span { class: "cart-badge", "data-testid": "cart-badge", "{count}" }
                    }
                }
                main { class: "content",
                    if let Some(e) = error() { div { class: "error", role: "alert", "{e}" } }
                    section { class: "hero", "data-testid": "hero-banner",
                        div { class: "hero-text",
                            span { class: "eyebrow", "Featured collection · {featured}" }
                            h1 { "{hero_title}" }
                            p { "{hero_sub}" }
                            button { class: "btn primary", r#type: "button",
                                onclick: move |_| { category.set(featured_btn.clone()); load(true); },
                                "Shop {featured}" }
                        }
                        div { class: "hero-img ph",
                            if let Some(src) = hero_img { img { src: "{src}", alt: "{hero_title}", "decoding": "async", width: "512", height: "512" } }
                        }
                    }
                    nav { class: "chips", "aria-label": "Categories",
                        {cats.iter().map(|c| {
                            let c2 = c.clone();
                            let tid = format!("cat-chip-{}", c.to_lowercase());
                            let cls = if *c == cur_cat { "chip active" } else { "chip" };
                            let pressed = if *c == cur_cat { "true" } else { "false" };
                            rsx! { button { key: "{tid}", class: "{cls}", r#type: "button", "data-testid": "{tid}", "aria-pressed": "{pressed}",
                                onclick: move |_| { category.set(c2.clone()); load(true); }, "{c}" } }
                        })}
                    }
                    div { class: "status muted", "Showing {loaded} of {total} products" }
                    div { class: "grid", "data-testid": "product-grid", role: "list",
                        {products.read().iter().map(|p| {
                            let (p1, p2, id) = (p.clone(), p.clone(), p.id.clone());
                            let (title, brand) = (p.title.clone(), p.brand.clone());
                            let price = money(p.price_cents);
                            let rating = format!("{:.1}", p.rating);
                            let reviews = p.review_count;
                            let img = product_img(&p.id, "main", 256);
                            let badge = p.badge.clone().filter(|b| !b.is_empty());
                            let badge_cls = badge.as_ref().map(|b| format!("badge b-{}", b.to_lowercase().replace(' ', "-"))).unwrap_or_default();
                            let in_stock = p.in_stock;
                            rsx! {
                                div { key: "{id}", class: "card", role: "listitem", tabindex: "0", "data-testid": "product-card-{id}",
                                    "aria-label": "{brand} {title}", onclick: move |_| open_pdp(p1.clone()),
                                    div { class: "ph",
                                        img { src: "{img}", alt: "{title}", "loading": "lazy", "decoding": "async", width: "256", height: "256" }
                                        if let Some(b) = badge { span { class: "{badge_cls}", "{b}" } }
                                    }
                                    div { class: "card-body",
                                        div { class: "brand", "{brand}" }
                                        div { class: "title", "{title}" }
                                        div { class: "meta", span { class: "stars", "★ {rating}" } span { class: "muted", " ({reviews})" } }
                                        div { class: "row",
                                            span { class: "price", "{price}" }
                                            button { class: "btn small", r#type: "button", "data-testid": "btn-quick-add-{id}", disabled: !in_stock,
                                                "aria-label": "Add {title} to cart",
                                                onclick: move |e| { e.stop_propagation(); add_to_cart(p2.clone(), 1); },
                                                if in_stock { "Add" } else { "Sold out" }
                                            }
                                        }
                                    }
                                }
                            }
                        })}
                    }
                    div { class: "status muted center",
                        if loading() { "Loading more products…" }
                        else if loaded == 0 && error().is_none() { "No products match your filters." }
                        else if !has_more() { "You've reached the end of the catalog." }
                    }
                }
            }

            if let Some(p) = pdp_val {
                {
                    let idx = gallery_idx();
                    let main_img = product_img(&p.id, GALLERY[idx.min(2)], 512);
                    let price = money(p.price_cents);
                    let rating = format!("{:.1}", p.rating);
                    let stock_cls = if p.in_stock { "stock ok" } else { "stock out" };
                    let stock_txt = if p.in_stock { "● In stock" } else { "● Out of stock" };
                    let pid = p.id.clone();
                    rsx! {
                        div { class: "pdp", "data-testid": "screen-pdp",
                            div { class: "pdp-bar",
                                button { class: "btn ghost", r#type: "button", "data-testid": "btn-pdp-back", onclick: move |_| pdp.set(None), "← Back" }
                                span { class: "muted", "{p.category}" }
                            }
                            div { class: "pdp-body",
                                div { class: "gallery",
                                    div { class: "ph main-img", img { src: "{main_img}", alt: "{p.title}", "decoding": "async", width: "512", height: "512" } }
                                    div { class: "thumbs",
                                        {GALLERY.iter().enumerate().map(|(i, v)| {
                                            let src = product_img(&pid, v, 256);
                                            let cls = if i == idx { "thumb active" } else { "thumb" };
                                            rsx! { button { key: "{i}", class: "{cls}", r#type: "button", "data-testid": "pdp-thumb-{i}", "aria-label": "View image {i}",
                                                onclick: move |_| gallery_idx.set(i),
                                                img { src: "{src}", alt: "", "decoding": "async", width: "256", height: "256" } } }
                                        })}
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
                                            tbody {
                                                for s in p.specs.iter() { tr { th { "{s.label}" } td { "{s.value}" } } }
                                            }
                                        }
                                    }
                                    div { class: "buy",
                                        div { class: "stepper",
                                            button { r#type: "button", "data-testid": "pdp-qty-dec", "aria-label": "Decrease quantity", onclick: move |_| qty.set(qty().saturating_sub(1).max(1)), "−" }
                                            span { "data-testid": "pdp-qty-value", "{qty}" }
                                            button { r#type: "button", "data-testid": "pdp-qty-inc", "aria-label": "Increase quantity", onclick: move |_| qty.set((qty() + 1).min(99)), "+" }
                                        }
                                        button { class: "btn primary grow", r#type: "button", "data-testid": "btn-pdp-add-cart", disabled: !p.in_stock,
                                            onclick: move |_| {
                                                let cur = pdp.peek().clone();
                                                if let Some(p) = cur { add_to_cart(p, qty()); pdp_added.set(true); }
                                            },
                                            "Add to Cart"
                                        }
                                    }
                                    if pdp_added() { div { class: "ok-msg", role: "status", "✓ Added to cart" } }
                                }
                            }
                        }
                    }
                }
            }

            if cart_open() {
                div { class: "backdrop", onclick: move |_| cart_open.set(false) }
                aside { class: "drawer", role: "dialog", "aria-modal": "true", "aria-label": "Shopping cart", "data-testid": "drawer-cart",
                    div { class: "drawer-head",
                        h2 { "Your Cart" }
                        button { class: "icon-btn", r#type: "button", "aria-label": "Close cart", onclick: move |_| cart_open.set(false), "✕" }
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
                        {cart_val.iter().map(|l| {
                            let (id1, id2, id3) = (l.product.id.clone(), l.product.id.clone(), l.product.id.clone());
                            let id = l.product.id.clone();
                            let img = product_img(&l.product.id, "main", 256);
                            let unit = money(l.product.price_cents);
                            let q = l.qty;
                            let title = l.product.title.clone();
                            rsx! {
                                div { key: "{id}", class: "line", "data-testid": "cart-line-{id}",
                                    div { class: "ph line-img", img { src: "{img}", alt: "", width: "256", height: "256" } }
                                    div { class: "line-info",
                                        div { class: "title", "{title}" }
                                        div { class: "muted", "{unit}" }
                                        div { class: "stepper small",
                                            button { r#type: "button", "data-testid": "cart-dec-{id}", "aria-label": "Decrease", onclick: move |_| change_qty(id1.clone(), -1), "−" }
                                            span { "{q}" }
                                            button { r#type: "button", "data-testid": "cart-inc-{id}", "aria-label": "Increase", onclick: move |_| change_qty(id2.clone(), 1), "+" }
                                        }
                                    }
                                    button { class: "link", r#type: "button", "data-testid": "cart-remove-{id}", onclick: move |_| change_qty(id3.clone(), -10000), "Remove" }
                                }
                            }
                        })}
                    }
                    div { class: "summary",
                        div { class: "promo",
                            input { "data-testid": "input-promo", "aria-label": "Promo code", placeholder: "Promo code", value: "{promo_input}",
                                oninput: move |e| promo_input.set(e.value()) }
                            button { class: "btn", r#type: "button", "data-testid": "btn-apply-promo",
                                onclick: move |_| {
                                    let code = promo_input.read().trim().to_uppercase();
                                    let expected = config.read().as_ref().map(|c| c.discount_code.to_uppercase()).unwrap_or_default();
                                    if !code.is_empty() && code == expected {
                                        promo_applied.set(true);
                                        promo_msg.set(Some((true, format!("{code} applied — {pct}% off"))));
                                    } else {
                                        promo_applied.set(false);
                                        promo_msg.set(Some((false, "Invalid promo code".into())));
                                    }
                                },
                                "Apply"
                            }
                        }
                        if let Some((ok, m)) = promo_msg() { div { class: if ok { "ok-msg" } else { "err-msg" }, "{m}" } }
                        div { class: "sum-row", span { "Subtotal" } span { "{money(subtotal)}" } }
                        if discount > 0 { div { class: "sum-row discount", span { "Discount" } span { "−{money(discount)}" } } }
                        div { class: "sum-row", span { "{tax_label}" } span { "{money(tax)}" } }
                        div { class: "sum-row grand", span { "Total" } span { "data-testid": "cart-total", "{money(grand)}" } }
                        if let Some(e) = checkout_err() { div { class: "err-msg", "Checkout failed: {e}" } }
                        button { class: "btn primary full", r#type: "button", "data-testid": "btn-checkout",
                            disabled: cart_val.is_empty() || checking_out(),
                            onclick: move |_| {
                                if cart.read().is_empty() || checking_out() { return; }
                                let items: Vec<serde_json::Value> = cart.read().iter()
                                    .map(|l| serde_json::json!({ "productId": l.product.id, "quantity": l.qty })).collect();
                                let promo = if promo_applied() { config.read().as_ref().map(|c| c.discount_code.clone()) } else { None };
                                let body = serde_json::json!({ "items": items, "promoCode": promo }).to_string();
                                checking_out.set(true);
                                checkout_err.set(None);
                                spawn(async move {
                                    match fetch_json::<CheckoutResp>("/api/v1/evercart/checkout", "POST", Some(body)).await {
                                        Ok(r) => {
                                            order.set(Some(r));
                                            cart.set(Vec::new());
                                            promo_applied.set(false);
                                            promo_input.set(String::new());
                                            promo_msg.set(None);
                                        }
                                        Err(e) => checkout_err.set(Some(e)),
                                    }
                                    checking_out.set(false);
                                });
                            },
                            if checking_out() { "Placing order…" } else { "Checkout" }
                        }
                    }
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
