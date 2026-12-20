use dioxus::prelude::*;
use wasm_bindgen::prelude::*;
use serde::Deserialize;

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

#[derive(Debug, Clone, Deserialize, Default, PartialEq)]
struct HeroBanner { #[serde(default)] title: String, #[serde(default)] subtitle: String, #[serde(default)] imageUrl: String, #[serde(default)] svgUrl: String }
#[derive(Debug, Clone, Deserialize, Default, PartialEq)]
struct StoreConfig { #[serde(default)] seasonId: String, #[serde(default)] productCount: i32, #[serde(default)] currency: String, #[serde(default)] taxRate: f64, #[serde(default)] featuredCategory: String, #[serde(default)] discountCode: String, #[serde(default)] discountPct: f64, #[serde(default)] categories: Vec<String>, #[serde(default)] heroBanner: HeroBanner }
#[derive(Debug, Clone, Deserialize, Default, PartialEq)]
struct Spec { #[serde(default)] label: String, #[serde(default)] value: String }
#[derive(Debug, Clone, Deserialize, Default, PartialEq)]
struct ProductItem { #[serde(default)] id: String, #[serde(default)] sku: String, #[serde(default)] title: String, #[serde(default)] brand: String, #[serde(default)] category: String, #[serde(default)] priceCents: i64, #[serde(default)] rating: f64, #[serde(default)] reviewCount: i64, #[serde(default)] inStock: bool, #[serde(default)] badge: Option<String>, #[serde(default)] summary: String, #[serde(default)] description: String, #[serde(default)] specs: Vec<Spec>, #[serde(default)] imageUrl: String, #[serde(default)] galleryUrls: Vec<String>, #[serde(default)] accentHex: String }
#[derive(Debug, Clone, Deserialize)]
struct ProductsResp { #[serde(default)] total: i32, #[serde(default)] offset: i32, #[serde(default)] limit: i32, #[serde(default)] hasMore: bool, #[serde(default)] items: Vec<ProductItem> }
#[derive(Debug, Clone, Deserialize, PartialEq)]
struct CheckoutResp { #[serde(default)] orderId: String, #[serde(default)] acceptedAt: String, #[serde(default)] promoApplied: bool, #[serde(default)] subtotalCents: i64, #[serde(default)] discountCents: i64, #[serde(default)] taxCents: i64, #[serde(default)] totalCents: i64 }
#[derive(Debug, Clone, Default, PartialEq)]
struct CartLine { id: String, qty: i32, item: Option<ProductItem> }

fn fmt_price(cents: i64) -> String {
    let neg = cents < 0;
    let a = cents.abs();
    let d = a / 100; let c = a % 100;
    let s = d.to_string();
    let mut out = String::new();
    for (i,ch) in s.chars().rev().enumerate() { if i>0 && i%3==0 { out.push(','); } out.push(ch); }
    let r: String = out.chars().rev().collect();
    format!("{}${}.{:02}", if neg {"-"} else {""}, r, c)
}
fn enc(s: &str) -> String { js_sys::encode_uri_component(s).as_string().unwrap_or_default() }

async fn http_get(url: String, nonce: String) -> Option<String> {
    use wasm_bindgen_futures::JsFuture;
    use web_sys::{Request, RequestInit, RequestMode, Headers};
    let opts = RequestInit::new();
    opts.set_method("GET"); opts.set_mode(RequestMode::Cors);
    let h = Headers::new().ok()?;
    let _ = h.set("X-AppBench-Run-Nonce", &nonce);
    opts.set_headers(&h);
    let req = Request::new_with_str_and_init(&url, &opts).ok()?;
    let w = web_sys::window()?;
    let r = JsFuture::from(w.fetch_with_request(&req)).await.ok()?;
    let resp: web_sys::Response = r.dyn_into().ok()?;
    let t = JsFuture::from(resp.text().ok()?).await.ok()?;
    t.as_string()
}
async fn http_post(url: String, nonce: String, body: String) -> Option<String> {
    use wasm_bindgen_futures::JsFuture;
    use web_sys::{Request, RequestInit, RequestMode, Headers};
    let opts = RequestInit::new();
    opts.set_method("POST"); opts.set_mode(RequestMode::Cors);
    let h = Headers::new().ok()?;
    let _ = h.set("Content-Type", "application/json");
    let _ = h.set("X-AppBench-Run-Nonce", &nonce);
    opts.set_headers(&h); opts.set_body(&JsValue::from_str(&body));
    let req = Request::new_with_str_and_init(&url, &opts).ok()?;
    let w = web_sys::window()?;
    let r = JsFuture::from(w.fetch_with_request(&req)).await.ok()?;
    let resp: web_sys::Response = r.dyn_into().ok()?;
    let t = JsFuture::from(resp.text().ok()?).await.ok()?;
    t.as_string()
}
fn query_params() -> (String, String) {
    let mut base = "http://127.0.0.1:4747".to_string();
    let mut nonce = String::new();
    if let Some(w) = web_sys::window() {
        if let Ok(loc) = w.location().search() {
            for p in loc.trim_start_matches('?').split('&') {
                let mut it = p.splitn(2,'=');
                let (k,v) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
                if k=="fixtureBaseUrl" && !v.is_empty() { if let Ok(d) = js_sys::decode_uri_component(v) { if let Some(s) = d.as_string() { base = s; } } }
                if k=="runNonce" && !v.is_empty() { nonce = v.to_string(); }
            }
        }
    }
    (base.trim_end_matches('/').to_string(), nonce)
}
fn img_url(base: &str, id: &str, file: &str, size: u32, nonce: &str) -> String {
    format!("{}/assets/product/{}/{}?size={}&nonce={}", base, id, file, size, enc(nonce))
}

fn app() -> Element {
    let mut base = use_signal(|| "http://127.0.0.1:4747".to_string());
    let mut nonce = use_signal(|| String::new());
    let mut cfg = use_signal(|| None::<StoreConfig>);
    let mut items = use_signal(|| Vec::<ProductItem>::new());
    let mut total = use_signal(|| 500i32);
    let mut has_more = use_signal(|| true);
    let mut loading = use_signal(|| false);
    let mut category = use_signal(|| "All".to_string());
    let mut query = use_signal(|| String::new());
    let mut sort = use_signal(|| "featured".to_string());
    let mut sel = use_signal(|| None::<String>);
    let mut pdp = use_signal(|| None::<ProductItem>);
    let mut gal = use_signal(|| 0usize);
    let mut qty = use_signal(|| 1i32);
    let mut cart = use_signal(|| Vec::<CartLine>::new());
    let mut cart_open = use_signal(|| false);
    let promo = use_signal(|| String::new());
    let promo_ok = use_signal(|| false);
    let promo_msg = use_signal(|| String::new());
    let mut order = use_signal(|| None::<CheckoutResp>);

    use_effect(move || {
        let (b,n) = query_params();
        base.set(b.clone()); nonce.set(n.clone());
        spawn(async move {
            if let Some(t) = http_get(format!("{}/api/v1/evercart/config", b), n.clone()).await {
                if let Ok(c) = serde_json::from_str::<StoreConfig>(&t) { cfg.set(Some(c)); }
            }
            let url = format!("{}/api/v1/evercart/products?offset=0&limit=40&category=&q=&sort=featured", b);
            if let Some(t) = http_get(url, n.clone()).await {
                if let Ok(r) = serde_json::from_str::<ProductsResp>(&t) {
                    total.set(r.total); has_more.set(r.hasMore); items.set(r.items);
                }
            }
        });
    });

    let do_reload = Callback::new(move |reset: bool| {
        let b = base.read().clone(); let n = nonce.read().clone();
        let cat = category.read().clone(); let q = query.read().clone(); let s = sort.read().clone();
        let off = if reset { 0 } else { items.read().len() as i32 };
        loading.set(true);
        spawn(async move {
            let cq = if cat=="All" { "".to_string() } else { cat.clone() };
            let url = format!("{}/api/v1/evercart/products?offset={}&limit=40&category={}&q={}&sort={}", b, off, enc(&cq), enc(&q), enc(&s));
            if let Some(t) = http_get(url, n).await {
                if let Ok(r) = serde_json::from_str::<ProductsResp>(&t) {
                    total.set(r.total); has_more.set(r.hasMore);
                    if reset { items.set(r.items); } else { items.write().extend(r.items); }
                }
            }
            loading.set(false);
        });
    });

    let open_pdp = Callback::new(move |id: String| {
        let b = base.read().clone(); let n = nonce.read().clone();
        if let Some(p) = items.read().iter().find(|x| x.id==id).cloned() { pdp.set(Some(p)); }
        sel.set(Some(id.clone())); gal.set(0); qty.set(1);
        spawn(async move {
            let url = format!("{}/api/v1/evercart/products/{}", b, enc(&id));
            if let Some(t) = http_get(url, n).await {
                if let Ok(p) = serde_json::from_str::<ProductItem>(&t) { pdp.set(Some(p)); }
            }
        });
    });

    let cart_count: i32 = cart.read().iter().map(|l| l.qty).sum();
    let subtotal: i64 = cart.read().iter().map(|l| l.item.as_ref().map(|p| p.priceCents * l.qty as i64).unwrap_or(0)).sum();
    let disc_pct = cfg.read().as_ref().map(|c| c.discountPct).unwrap_or(15.0);
    let disc: i64 = if *promo_ok.read() { ((subtotal as f64)*disc_pct/100.0).round() as i64 } else { 0 };
    let tax_rate = cfg.read().as_ref().map(|c| c.taxRate).unwrap_or(0.0825);
    let tax: i64 = (((subtotal-disc) as f64)*tax_rate).round() as i64;
    let grand = subtotal - disc + tax;
    let cats: Vec<String> = cfg.read().as_ref().map(|c| if c.categories.is_empty() { vec!["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"].into_iter().map(|s| s.to_string()).collect() } else { c.categories.clone() }).unwrap_or(vec!["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"].into_iter().map(|s| s.to_string()).collect());
    let hero = cfg.read().as_ref().map(|c| c.heroBanner.clone()).unwrap_or_default();
    let hero_img = format!("{}{}{}nonce={}", base.read(), hero.imageUrl, if hero.imageUrl.contains('?') {"&"} else {"?"}, enc(&nonce.read()));
    let grid: Vec<ProductItem> = items.read().clone();
    let qval = query.read().clone();
    let sval = sort.read().clone();
    let catval = category.read().clone();

    let do_checkout = Callback::new(move |_| {
        let b = base.read().clone(); let n = nonce.read().clone();
        let lines: Vec<_> = cart.read().iter().map(|l| serde_json::json!({"productId": l.id, "quantity": l.qty})).collect();
        let code = if *promo_ok.read() { promo.read().clone() } else { String::new() };
        spawn(async move {
            let body = serde_json::json!({"items": lines, "promoCode": code}).to_string();
            if let Some(t) = http_post(format!("{}/api/v1/evercart/checkout", b), n, body).await {
                if let Ok(r) = serde_json::from_str::<CheckoutResp>(&t) { order.set(Some(r)); }
            }
        });
    });

    if sel.read().is_some() {
        let p = pdp.read().clone().unwrap_or_default();
        let files = ["main.bmp","angle-2.bmp","angle-3.bmp"];
        let gi: usize = (*gal.read()).min(2);
        let main_src = img_url(&base.read(), &p.id, files[gi], 512, &nonce.read());
        let t0 = img_url(&base.read(), &p.id, files[0], 128, &nonce.read());
        let t1 = img_url(&base.read(), &p.id, files[1], 128, &nonce.read());
        let t2 = img_url(&base.read(), &p.id, files[2], 128, &nonce.read());
        let qv = *qty.read();
        let pc_add = p.clone();
        let is_open = *cart_open.read();
        return rsx! {
            div { "data-testid": "app-root", style: "font-family:system-ui;min-height:100vh;background:#f6f7f9;color:#111;",
                div { "data-testid": "screen-pdp", style: "max-width:900px;margin:0 auto;padding:16px;",
                    button { "data-testid": "btn-pdp-back", onclick: move |_| sel.set(None), style: "padding:8px 14px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer;", "← Back" }
                    h2 { "{p.brand} {p.title}" }
                    div { style: "color:#666;font-size:13px;", "{p.sku} · {p.category}" }
                    div { style: "display:flex;gap:12px;margin:12px 0;",
                        button { "data-testid": "pdp-thumb-0", onclick: move |_| gal.set(0), style: "border:1px solid #ddd;border-radius:8px;overflow:hidden;padding:0;background:#fff;cursor:pointer;",
                            img { src: "{t0}", style: "width:72px;height:72px;object-fit:cover;display:block;", alt: "thumb" } }
                        button { "data-testid": "pdp-thumb-1", onclick: move |_| gal.set(1), style: "border:1px solid #ddd;border-radius:8px;overflow:hidden;padding:0;background:#fff;cursor:pointer;",
                            img { src: "{t1}", style: "width:72px;height:72px;object-fit:cover;display:block;", alt: "thumb" } }
                        button { "data-testid": "pdp-thumb-2", onclick: move |_| gal.set(2), style: "border:1px solid #ddd;border-radius:8px;overflow:hidden;padding:0;background:#fff;cursor:pointer;",
                            img { src: "{t2}", style: "width:72px;height:72px;object-fit:cover;display:block;", alt: "thumb" } }
                    }
                    img { src: "{main_src}", style: "width:100%;max-width:560px;aspect-ratio:1;object-fit:cover;border-radius:12px;background:#e5e7eb;", alt: "gallery" }
                    div { style: "font-size:24px;font-weight:800;margin:10px 0;", "{fmt_price(p.priceCents)}" }
                    div { style: if p.inStock {"color:#15803d;"} else {"color:#b91c1c;"}, if p.inStock {"In stock"} else {"Out of stock"} }
                    p { style: "color:#333;", "{p.description}" }
                    div {
                        for s in p.specs.iter() { div { style: "display:flex;gap:8px;border-top:1px solid #eee;padding:6px 0;font-size:14px;", b { "{s.label}: " } span { "{s.value}" } } }
                    }
                    div { style: "display:flex;align-items:center;gap:10px;margin:12px 0;",
                        button { "data-testid": "pdp-qty-dec", onclick: move |_| { qty.set(((*qty.read()).max(1)-1).max(1)); }, style: "width:36px;height:36px;border-radius:8px;border:1px solid #ccc;background:#fff;", "-" }
                        span { "data-testid": "pdp-qty-value", "{qv}" }
                        button { "data-testid": "pdp-qty-inc", onclick: move |_| qty.set(*qty.read()+1), style: "width:36px;height:36px;border-radius:8px;border:1px solid #ccc;background:#fff;", "+" }
                        button { "data-testid": "btn-pdp-add-cart", onclick: move |_| {
                            let qv2 = *qty.read();
                            let mut c = cart.write();
                            if let Some(l) = c.iter_mut().find(|l| l.id==pc_add.id) { l.qty += qv2; if l.item.is_none() { l.item = Some(pc_add.clone()); } } else { c.push(CartLine{id: pc_add.id.clone(), qty: qv2, item: Some(pc_add.clone())}); }
                        }, style: "flex:1;padding:12px;background:#2563eb;color:#fff;border:none;border-radius:10px;font-weight:700;cursor:pointer;", "Add to Cart" }
                    }
                }
                if is_open { CartDrawer { base: base.read().clone(), cart: cart.clone(), cart_open: cart_open.clone(), promo: promo.clone(), promo_ok: promo_ok.clone(), promo_msg: promo_msg.clone(), cfg: cfg.read().clone(), subtotal: subtotal, disc: disc, tax: tax, grand: grand, order: order.clone(), do_checkout: do_checkout.clone() } }
            }
        };
    }

    let hm = *has_more.read();
    let ld = *loading.read();
    let nitems = grid.len();
    let is_open2 = *cart_open.read();
    rsx! {
        div { "data-testid": "app-root", style: "font-family:system-ui;min-height:100vh;background:#f6f7f9;color:#111;",
            div { "data-testid": "screen-storefront", style: "max-width:1100px;margin:0 auto;padding:0 16px 60px;",
                header { style: "display:flex;align-items:center;gap:10px;padding:14px 0;position:sticky;top:0;background:#f6f7f9;z-index:5;flex-wrap:wrap;",
                    h1 { style: "margin:0;font-size:22px;", "EverCart" }
                    input { "data-testid": "input-search", value: "{qval}", placeholder: "Search products…", oninput: move |e| query.set(e.value()), style: "flex:1;min-width:140px;padding:9px 12px;border:1px solid #ccc;border-radius:9px;" }
                    select { "data-testid": "select-sort", value: "{sval}", onchange: move |e| { sort.set(e.value()); do_reload.call(true); }, style: "padding:9px;border:1px solid #ccc;border-radius:9px;",
                        option { value: "featured", "Featured" }
                        option { value: "price-asc", "Price: Low→High" }
                        option { value: "price-desc", "Price: High→Low" }
                        option { value: "rating", "Rating" }
                    }
                    button { "data-testid": "btn-open-cart", onclick: move |_| cart_open.set(true), style: "position:relative;padding:9px 14px;border-radius:9px;border:1px solid #ccc;background:#fff;cursor:pointer;", "Cart ",
                        span { "data-testid": "cart-badge", style: "background:#2563eb;color:#fff;border-radius:99px;padding:1px 8px;font-size:12px;margin-left:4px;", "{cart_count}" }
                    }
                }
                div { "data-testid": "hero-banner", style: "display:flex;gap:16px;align-items:center;background:#1e293b;color:#fff;border-radius:14px;padding:20px;margin:8px 0 14px;overflow:hidden;",
                    div { style: "flex:1;",
                        h2 { style: "margin:0 0 6px;", "{hero.title}" }
                        p { style: "margin:0;opacity:.85;", "{hero.subtitle}" }
                    }
                    img { src: "{hero_img}", style: "width:140px;height:140px;object-fit:cover;border-radius:10px;background:#334155;", alt: "hero" }
                }
                div { style: "display:flex;gap:8px;overflow-x:auto;padding:4px 0 12px;",
                    for c in cats.clone() {
                        {
                            let label = c.clone();
                            let tid = format!("cat-chip-{}", label.to_lowercase());
                            let active = catval == label;
                            rsx! {
                                button { key: "{label}", "data-testid": "{tid}", onclick: move |_| { category.set(label.clone()); do_reload.call(true); },
                                    style: if active {"padding:8px 14px;border-radius:99px;border:none;background:#2563eb;color:#fff;white-space:nowrap;cursor:pointer;"} else {"padding:8px 14px;border-radius:99px;border:1px solid #ccc;background:#fff;white-space:nowrap;cursor:pointer;"},
                                    "{label}" }
                            }
                        }
                    }
                }
                div { "data-testid": "product-grid", style: "display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;",
                    for pc in grid.clone() {
                        ProductCard { key: "{pc.id}", item: pc.clone(), base: base.read().clone(), nonce: nonce.read().clone(), cart: cart.clone(), open: open_pdp.clone() }
                    }
                }
                if hm {
                    button { onclick: move |_| do_reload.call(false), style: "display:block;margin:20px auto;padding:10px 22px;border-radius:9px;border:1px solid #ccc;background:#fff;cursor:pointer;", if ld {"Loading…"} else {"Load more ({nitems}/{total})"} }
                }
            }
            if is_open2 { CartDrawer { base: base.read().clone(), cart: cart.clone(), cart_open: cart_open.clone(), promo: promo.clone(), promo_ok: promo_ok.clone(), promo_msg: promo_msg.clone(), cfg: cfg.read().clone(), subtotal: subtotal, disc: disc, tax: tax, grand: grand, order: order.clone(), do_checkout: do_checkout.clone() } }
        }
    }
}

#[component]
fn ProductCard(item: ProductItem, base: String, nonce: String, cart: Signal<Vec<CartLine>>, open: Callback<String>) -> Element {
    let src = img_url(&base, &item.id, "main.bmp", 256, &nonce);
    let card = format!("product-card-{}", item.id);
    let qid = format!("btn-quick-add-{}", item.id);
    let idc = item.id.clone();
    let it = item.clone();
    let bdg = item.badge.clone();
    rsx! {
        div { "data-testid": "{card}", onclick: move |_| open.call(idc.clone()), style: "background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;cursor:pointer;display:flex;flex-direction:column;",
            div { style: "position:relative;background:#e5e7eb;aspect-ratio:1;",
                img { src: "{src}", loading: "lazy", style: "width:100%;height:100%;object-fit:cover;display:block;aspect-ratio:1;", alt: "product" }
                if let Some(b) = bdg { span { style: "position:absolute;top:8px;left:8px;background:#f59e0b;color:#fff;font-size:11px;padding:2px 8px;border-radius:99px;", "{b}" } }
            }
            div { style: "padding:10px;display:flex;flex-direction:column;gap:4px;flex:1;",
                div { style: "font-size:12px;color:#666;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;", "{item.brand} · {item.title}" }
                div { style: "font-size:14px;font-weight:600;min-height:36px;overflow:hidden;", "{item.title}" }
                div { style: "font-weight:800;", "{fmt_price(item.priceCents)}" }
                div { style: "font-size:12px;color:#666;", "★ {item.rating:.1} ({item.reviewCount})" }
                button { "data-testid": "{qid}", onclick: move |e| { e.stop_propagation(); let mut c = cart.write(); if let Some(l) = c.iter_mut().find(|l| l.id==it.id) { l.qty += 1; if l.item.is_none() { l.item = Some(it.clone()); } } else { c.push(CartLine{id: it.id.clone(), qty: 1, item: Some(it.clone())}); } },
                    style: "margin-top:auto;padding:8px;background:#111;color:#fff;border:none;border-radius:8px;cursor:pointer;", "Add" }
            }
        }
    }
}

#[component]
fn CartDrawer(base: String, cart: Signal<Vec<CartLine>>, cart_open: Signal<bool>, promo: Signal<String>, promo_ok: Signal<bool>, promo_msg: Signal<String>, cfg: Option<StoreConfig>, subtotal: i64, disc: i64, tax: i64, grand: i64, order: Signal<Option<CheckoutResp>>, do_checkout: Callback<()>) -> Element {
    let lines: Vec<CartLine> = cart.read().clone();
    let pval = promo.read().clone();
    let pmsg = promo_msg.read().clone();
    let ord = order.read().clone();
    let expect = cfg.as_ref().map(|c| c.discountCode.clone()).unwrap_or("WINTER15".to_string());
    rsx! {
        div { "data-testid": "drawer-cart", style: "position:fixed;inset:0;z-index:50;display:flex;justify-content:flex-end;background:rgba(0,0,0,.4);",
            div { onclick: move |_| cart_open.set(false), style: "flex:1;" }
            div { style: "width:min(420px,92vw);background:#fff;height:100%;overflow-y:auto;padding:18px;display:flex;flex-direction:column;gap:10px;",
                div { style: "display:flex;justify-content:space-between;align-items:center;", h2 { style:"margin:0;", "Cart" } button { onclick: move |_| cart_open.set(false), style: "border:1px solid #ccc;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;", "Close" } }
                for l in lines.clone() {
                    CartRow { key: "{l.id}", line: l.clone(), base: base.clone(), cart: cart.clone() }
                }
                div { style: "display:flex;gap:8px;",
                    input { "data-testid": "input-promo", value: "{pval}", oninput: move |e| promo.set(e.value()), placeholder: "Promo code", style: "flex:1;padding:9px;border:1px solid #ccc;border-radius:8px;" }
                    button { "data-testid": "btn-apply-promo", onclick: move |_| {
                        let code = promo.read().trim().to_uppercase();
                        if !code.is_empty() && code==expect.to_uppercase() { promo_ok.set(true); promo_msg.set("Promo applied".to_string()); } else { promo_ok.set(false); promo_msg.set("Invalid code".to_string()); }
                    }, style: "padding:9px 14px;background:#111;color:#fff;border:none;border-radius:8px;cursor:pointer;", "Apply" }
                }
                div { style: "font-size:13px;color:#666;", "{pmsg}" }
                div { style: "font-size:14px;display:flex;justify-content:space-between;", span { "Subtotal" } span { "{fmt_price(subtotal)}" } }
                if *promo_ok.read() { div { style: "font-size:14px;display:flex;justify-content:space-between;color:#15803d;", span { "Discount" } span { "-{fmt_price(disc)}" } } }
                div { style: "font-size:14px;display:flex;justify-content:space-between;", span { "Tax" } span { "{fmt_price(tax)}" } }
                div { "data-testid": "cart-total", style: "font-size:18px;font-weight:800;display:flex;justify-content:space-between;", span { "Total" } span { "{fmt_price(grand)}" } }
                button { "data-testid": "btn-checkout", onclick: move |_| do_checkout.call(()), style: "padding:13px;background:#2563eb;color:#fff;border:none;border-radius:10px;font-weight:700;cursor:pointer;", "Checkout" }
                if let Some(o) = ord {
                    div { style: "background:#ecfdf5;border:1px solid #6ee7b7;border-radius:10px;padding:10px;",
                        div { "Order confirmed!" }
                        div { "data-testid": "order-confirmation-id", style: "font-weight:800;", "{o.orderId}" }
                    }
                }
            }
        }
    }
}

#[component]
fn CartRow(line: CartLine, base: String, cart: Signal<Vec<CartLine>>) -> Element {
    let t = line.item.as_ref().map(|p| p.title.clone()).unwrap_or(line.id.clone());
    let up = line.item.as_ref().map(|p| p.priceCents).unwrap_or(0);
    let th = format!("{}/assets/product/{}/main.bmp?size=128", base, line.id);
    let id1 = line.id.clone(); let id2 = line.id.clone(); let id3 = line.id.clone();
    let q = line.qty;
    rsx! {
        div { style: "display:flex;gap:10px;border:1px solid #eee;border-radius:10px;padding:8px;align-items:center;",
            img { src: "{th}", style: "width:52px;height:52px;object-fit:cover;border-radius:8px;background:#eee;", alt: "t" }
            div { style: "flex:1;", div { style: "font-size:13px;font-weight:600;", "{t}" } div { style: "font-size:12px;color:#666;", "{fmt_price(up)}" } }
            button { onclick: move |_| { let mut c = cart.write(); if let Some(x) = c.iter_mut().find(|x| x.id==id1) { x.qty = (x.qty-1).max(0); } c.retain(|x| x.qty>0); }, style: "width:28px;height:28px;border:1px solid #ccc;border-radius:6px;background:#fff;", "-" }
            span { "{q}" }
            button { onclick: move |_| { let mut c = cart.write(); if let Some(x) = c.iter_mut().find(|x| x.id==id2) { x.qty += 1; } }, style: "width:28px;height:28px;border:1px solid #ccc;border-radius:6px;background:#fff;", "+" }
            button { onclick: move |_| { let mut c = cart.write(); c.retain(|x| x.id!=id3); }, style: "border:none;background:none;color:#b91c1c;cursor:pointer;", "X" }
        }
    }
}
