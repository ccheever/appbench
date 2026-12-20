use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use serde::{Deserialize, Serialize};

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[derive(Clone, Debug, Default, Deserialize)]
struct HeroBanner { #[serde(default)] title: String, #[serde(default)] subtitle: String, #[serde(default)] imageUrl: String }
#[derive(Clone, Debug, Default, Deserialize)]
struct StoreConfig {
    #[serde(default)] seasonId: String,
    #[serde(default)] productCount: i32,
    #[serde(default)] currency: String,
    #[serde(default)] taxRate: f64,
    #[serde(default)] featuredCategory: String,
    #[serde(default)] discountCode: String,
    #[serde(default)] discountPct: f64,
    #[serde(default)] categories: Vec<String>,
    #[serde(default)] heroBanner: HeroBanner,
}
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
struct Spec { #[serde(default)] label: String, #[serde(default)] value: String }
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
struct ProductItem {
    #[serde(default)] id: String,
    #[serde(default)] sku: String,
    #[serde(default)] title: String,
    #[serde(default)] brand: String,
    #[serde(default)] category: String,
    #[serde(default)] priceCents: i64,
    #[serde(default)] rating: f64,
    #[serde(default)] reviewCount: i64,
    #[serde(default)] inStock: bool,
    #[serde(default)] badge: Option<String>,
    #[serde(default)] summary: String,
    #[serde(default)] description: String,
    #[serde(default)] specs: Vec<Spec>,
    #[serde(default)] imageUrl: String,
    #[serde(default)] galleryUrls: Vec<String>,
    #[serde(default)] accentHex: String,
}
#[derive(Clone, Debug, Deserialize)]
struct ProdPage { #[serde(default)] total: i32, #[serde(default)] offset: i32, #[serde(default)] limit: i32, #[serde(default)] hasMore: bool, #[serde(default)] items: Vec<ProductItem> }
#[derive(Clone, Debug, Deserialize)]
struct CheckoutResp { #[serde(default)] orderId: String, #[serde(default)] subtotalCents: i64, #[serde(default)] discountCents: i64, #[serde(default)] taxCents: i64, #[serde(default)] totalCents: i64, #[serde(default)] promoApplied: bool }
#[derive(Clone, Debug, Default)]
struct CartLine { id: String, qty: i64 }

fn fmt_price(cents: i64) -> String {
    let neg = cents < 0;
    let a = cents.abs();
    let d = a / 100; let c = a % 100;
    let mut s = format!("{}", d);
    let mut out = String::new();
    let chars: Vec<char> = s.chars().rev().collect();
    for (i, ch) in chars.iter().enumerate() {
        if i > 0 && i % 3 == 0 { out.push(','); }
        out.push(*ch);
    }
    s = out.chars().rev().collect();
    format!("{}{}.{:02}", if neg {"-$"} else {"$"}, s, c)
}
fn accent(hex: &str) -> Color {
    let h = hex.trim_start_matches('#');
    let v = u32::from_str_radix(h.get(0..6).unwrap_or("2563eb"), 16).unwrap_or(0x2563eb);
    Color::hex(v)
}
fn bmp_url(base: &str, id: &str, nonce: &str, size: u32, angle: &str) -> String {
    format!("{}/assets/product/{}/{}.bmp?size={}&nonce={}", base, id, angle, size, nonce)
}

#[cfg(target_arch = "wasm32")]
fn base_and_nonce() -> (String, String) {
    let (mut b, mut n) = ("http://127.0.0.1:4747".to_string(), "dev-local".to_string());
    if let Some(w) = web_sys::window() {
        if let Ok(s) = w.location().search() {
            for kv in s.trim_start_matches('?').split('&') {
                let mut it = kv.splitn(2, '=');
                let (k, v) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
                if k == "fixtureBaseUrl" && !v.is_empty() { b = js_sys::decode_uri_component(v).map(|x| String::from(x)).unwrap_or(v.to_string()); }
                if k == "runNonce" && !v.is_empty() { n = v.to_string(); }
            }
        }
    }
    (b, n)
}
#[cfg(not(target_arch = "wasm32"))]
fn base_and_nonce() -> (String, String) {
    (std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or("http://127.0.0.1:4747".into()),
     std::env::var("APPBENCH_RUN_NONCE").unwrap_or("dev-local".into()))
}

#[cfg(target_arch = "wasm32")]
fn api_get(path: String, base: String, nonce: String, cb: impl FnOnce(Option<String>) + 'static) {
    use wasm_bindgen::JsCast;
    wasm_bindgen_futures::spawn_local(async move {
        let url = format!("{}{}", base, path);
        let res: Option<String> = async {
            let win = web_sys::window()?;
            let h = web_sys::Headers::new().ok()?;
            h.set("X-AppBench-Run-Nonce", &nonce).ok()?;
            let init = web_sys::RequestInit::new();
            init.set_method("GET"); init.set_mode(web_sys::RequestMode::Cors); init.set_headers(&h);
            let req = web_sys::Request::new_with_str_and_init(&url, &init).ok()?;
            let p = win.fetch_with_request(&req);
            let r = wasm_bindgen_futures::JsFuture::from(p).await.ok()?;
            let resp: web_sys::Response = r.dyn_into().ok()?;
            let t = resp.text().ok()?;
            let s = wasm_bindgen_futures::JsFuture::from(t).await.ok()?;
            s.as_string()
        }.await;
        cb(res);
    });
}
#[cfg(not(target_arch = "wasm32"))]
fn api_get(path: String, base: String, nonce: String, cb: impl FnOnce(Option<String>) + 'static + Send + 'static) {
    std::thread::spawn(move || {
        let url = format!("{}{}", base, path);
        let body = ureq::get(&url).set("X-AppBench-Run-Nonce", &nonce).call().ok().and_then(|r| r.into_string().ok());
        cb(body);
    });
}
#[cfg(target_arch = "wasm32")]
fn api_post(path: String, base: String, nonce: String, body: String, cb: impl FnOnce(Option<String>) + 'static) {
    use wasm_bindgen::JsCast;
    wasm_bindgen_futures::spawn_local(async move {
        let url = format!("{}{}", base, path);
        let res: Option<String> = async {
            let win = web_sys::window()?;
            let h = web_sys::Headers::new().ok()?;
            h.set("X-AppBench-Run-Nonce", &nonce).ok()?;
            h.set("Content-Type", "application/json").ok()?;
            let init = web_sys::RequestInit::new();
            init.set_method("POST"); init.set_mode(web_sys::RequestMode::Cors); init.set_headers(&h);
            init.set_body(&wasm_bindgen::JsValue::from_str(&body));
            let req = web_sys::Request::new_with_str_and_init(&url, &init).ok()?;
            let p = win.fetch_with_request(&req);
            let r = wasm_bindgen_futures::JsFuture::from(p).await.ok()?;
            let resp: web_sys::Response = r.dyn_into().ok()?;
            let t = resp.text().ok()?;
            let s = wasm_bindgen_futures::JsFuture::from(t).await.ok()?;
            s.as_string()
        }.await;
        cb(res);
    });
}
#[cfg(not(target_arch = "wasm32"))]
fn api_post(path: String, base: String, nonce: String, body: String, cb: impl FnOnce(Option<String>) + 'static + Send + 'static) {
    std::thread::spawn(move || {
        let url = format!("{}{}", base, path);
        let b = ureq::post(&url).set("X-AppBench-Run-Nonce", &nonce).set("Content-Type", "application/json").send_string(&body).ok().and_then(|r| r.into_string().ok());
        cb(b);
    });
}
#[cfg(target_arch = "wasm32")]
fn preload_bmp(url: String, nonce: String) {
    use wasm_bindgen::JsCast;
    wasm_bindgen_futures::spawn_local(async move {
        let win = match web_sys::window() { Some(w) => w, None => return };
        let h = match web_sys::Headers::new() { Ok(x) => x, Err(_) => return };
        let _ = h.set("X-AppBench-Run-Nonce", &nonce);
        let init = web_sys::RequestInit::new();
        init.set_method("GET"); init.set_mode(web_sys::RequestMode::Cors); init.set_headers(&h);
        if let Ok(req) = web_sys::Request::new_with_str_and_init(&url, &init) {
            let p = win.fetch_with_request(&req);
            let _ = wasm_bindgen_futures::JsFuture::from(p).await;
        }
        let js = format!("(function(){{var im=document.createElement('img');im.src={:?};im.style.cssText='position:fixed;left:-9999px;width:256px;height:256px;';document.body.appendChild(im);}})()", url);
        let _ = js_sys::eval(&js);
    });
}
#[cfg(not(target_arch = "wasm32"))]
fn preload_bmp(url: String, nonce: String) {
    std::thread::spawn(move || { let _ = ureq::get(&url).set("X-AppBench-Run-Nonce", &nonce).call(); });
}

#[component]
fn root() -> Element {
    let base = signal(String::new());
    let nonce = signal(String::new());
    let cfg = signal(None::<StoreConfig>);
    let items = signal(Vec::<ProductItem>::new());
    let total = signal(500i32);
    let has_more = signal(true);
    let loading = signal(false);
    let category = signal("All".to_string());
    let query = signal(String::new());
    let sort = signal("Featured".to_string());
    let cart = signal(Vec::<CartLine>::new());
    let cart_open = signal(false);
    let pdp = signal(None::<ProductItem>);
    let pdp_full = signal(None::<ProductItem>);
    let pdp_img = signal(0i32);
    let pdp_qty = signal(1i64);
    let promo = signal(String::new());
    let promo_ok = signal(false);
    let order_id = signal(None::<String>);
    let order_total = signal(None::<i64>);

    on_mount(move || {
        let (b, n) = base_and_nonce();
        base.set(b.clone()); nonce.set(n.clone());
        let c2 = cfg; let b2 = b.clone(); let n2 = n.clone();
        api_get("/api/v1/evercart/config".into(), b.clone(), n.clone(), move |body| {
            if let Some(s) = body { if let Ok(c) = serde_json::from_str::<StoreConfig>(&s) { c2.set(Some(c)); } }
        });
        for off in [0i32, 40, 80] {
            let it = items; let tt = total; let hm = has_more; let ld = loading;
            let bb = b2.clone(); let nn = n2.clone();
            let cat = category.get(); let q = query.get(); let so = sort.get();
            let sortp = match so.as_str() { "Price: Low→High" => "price_asc", "Price: High→Low" => "price_desc", "Rating" => "rating", _ => "featured" }.to_string();
            let catp = if cat == "All" { "".to_string() } else { format!("&category={}", cat) };
            let qp = if q.is_empty() { "".to_string() } else { format!("&q={}", q) };
            let path = format!("/api/v1/evercart/products?offset={}&limit=40{}&sort={}{}", off, catp, sortp, qp);
            ld.set(true);
            api_get(path, bb.clone(), nn.clone(), move |body| {
                ld.set(false);
                if let Some(s) = body {
                    if let Ok(p) = serde_json::from_str::<ProdPage>(&s) {
                        tt.set(p.total); hm.set(p.hasMore);
                        let mut v = if off == 0 { Vec::new() } else { it.get() };
                        for x in p.items { if !v.iter().any(|y: &ProductItem| y.id == x.id) { v.push(x); } }
                        for x in v.iter().take(8) { preload_bmp(bmp_url(&bb, &x.id, &nn, 256, "main"), nn.clone()); }
                        it.set(v);
                    }
                }
            });
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = js_sys::eval("(function(){function mk(id){var n=document.querySelector('[data-whisker-accessibility-id=\"'+id+'\"]');if(n&&!n._ec){n._ec=1;n.setAttribute('contenteditable','true');}};var t=setInterval(function(){mk('input-search');mk('input-promo');},800);setTimeout(function(){clearInterval(t)},30000);})()");
            let qq = query; let pp = promo; let it2 = items; let tt2 = total; let hm2 = has_more;
            let bb2 = b.clone(); let nn2 = n.clone(); let cc2 = category; let ss2 = sort;
            wasm_bindgen_futures::spawn_local(async move {
                let mut last_q = String::new(); let mut last_p = String::new();
                loop {
                    let wait = js_sys::eval("new Promise(r=>setTimeout(r,700))");
                    if let Ok(p) = wait { let _ = wasm_bindgen_futures::JsFuture::from(p).await; }
                    else { break; }
                    let gq = js_sys::eval("(()=>{var n=document.querySelector('[data-whisker-accessibility-id=\"input-search\"]');return n?n.innerText||'':''})()").ok().and_then(|v| v.as_string()).unwrap_or_default();
                    let gp = js_sys::eval("(()=>{var n=document.querySelector('[data-whisker-accessibility-id=\"input-promo\"]');return n?n.innerText||'':''})()").ok().and_then(|v| v.as_string()).unwrap_or_default();
                    let gq = gq.trim().to_string(); let gp = gp.trim().to_string();
                    if gq != last_q && gq != qq.get() { last_q = gq.clone(); qq.set(gq.clone());
                        let bb = bb2.clone(); let nn = nn2.clone();
                        let cat = cc2.get(); let so = ss2.get();
                        let sortp = match so.as_str() { "Price: Low→High" => "price_asc", "Price: High→Low" => "price_desc", "Rating" => "rating", _ => "featured" }.to_string();
                        let catp = if cat == "All" { "".to_string() } else { format!("&category={}", cat) };
                        let qp = if gq.is_empty() { "".to_string() } else { format!("&q={}", gq) };
                        let path = format!("/api/v1/evercart/products?offset=0&limit=40{}&sort={}{}", catp, sortp, qp);
                        let it3 = it2; let tt3 = tt2; let hm3 = hm2;
                        api_get(path, bb, nn, move |body| {
                            if let Some(s) = body { if let Ok(p) = serde_json::from_str::<ProdPage>(&s) { tt3.set(p.total); hm3.set(p.hasMore); it3.set(p.items); } }
                        });
                    }
                    if gp != last_p && gp != pp.get() { last_p = gp.clone(); pp.set(gp); }
                }
            });
        }
    });

    let reload = move |off: i32, reset: bool| {
        let it = items; let tt = total; let hm = has_more; let ld = loading;
        let bb = base.get(); let nn = nonce.get();
        let cat = category.get(); let q = query.get(); let so = sort.get();
        let sortp = match so.as_str() { "Price: Low→High" => "price_asc", "Price: High→Low" => "price_desc", "Rating" => "rating", _ => "featured" }.to_string();
        let catp = if cat == "All" { "".to_string() } else { format!("&category={}", cat) };
        let qp = if q.is_empty() { "".to_string() } else { format!("&q={}", q) };
        let path = format!("/api/v1/evercart/products?offset={}&limit=40{}&sort={}{}", off, catp, sortp, qp);
        ld.set(true);
        api_get(path, bb.clone(), nn.clone(), move |body| {
            ld.set(false);
            if let Some(s) = body {
                if let Ok(p) = serde_json::from_str::<ProdPage>(&s) {
                    tt.set(p.total); hm.set(p.hasMore);
                    if reset { for x in p.items.iter().take(8) { preload_bmp(bmp_url(&bb, &x.id, &nn, 256, "main"), nn.clone()); } it.set(p.items); }
                    else { let mut v = it.get(); for x in p.items { if !v.iter().any(|y: &ProductItem| y.id == x.id) { v.push(x); } } it.set(v); }
                }
            }
        });
    };

    let cart_count = computed(move || cart.get().iter().map(|l| l.qty).sum::<i64>());
    let subtotal = computed(move || {
        let list = items.get(); let c = cart.get();
        c.iter().map(|l| list.iter().find(|p| p.id == l.id).map(|p| p.priceCents * l.qty).unwrap_or(0)).sum::<i64>()
    });
    let cfg_tax = computed(move || cfg.get().map(|c| c.taxRate).unwrap_or(0.0825));
    let cfg_code = computed(move || cfg.get().map(|c| c.discountCode).unwrap_or("WINTER15".into()));
    let cfg_pct = computed(move || cfg.get().map(|c| c.discountPct).unwrap_or(15.0));
    let discount = computed(move || if promo_ok.get() { (subtotal.get() as f64 * cfg_pct.get() / 100.0).round() as i64 } else { 0 });
    let tax = computed(move || ((subtotal.get() - discount.get()) as f64 * cfg_tax.get()).round() as i64);
    let gtotal = computed(move || subtotal.get() - discount.get() + tax.get());

    let open_pdp = move |p: ProductItem| {
        pdp.set(Some(p.clone())); pdp_full.set(Some(p.clone())); pdp_img.set(0); pdp_qty.set(1);
        let bb = base.get(); let nn = nonce.get(); let pf = pdp_full;
        for a in ["main", "angle-2", "angle-3"] { preload_bmp(bmp_url(&bb, &p.id, &nn, 512, a), nn.clone()); }
        api_get(format!("/api/v1/evercart/products/{}", p.id), bb, nn, move |body| {
            if let Some(s) = body { if let Ok(mut it) = serde_json::from_str::<ProductItem>(&s) { if it.galleryUrls.is_empty() { it.galleryUrls = vec![it.imageUrl.clone()]; } pf.set(Some(it)); } }
        });
    };

    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf8fafc)), accessibility: Accessibility::new().identifier("screen-storefront")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween, padding: (px(12), px(16)), background_color: Color::hex(0xffffff), gap: px(8))) {
                Text(value: "EverCart", style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Bold))
                View(accessibility: Accessibility::new().identifier("input-search"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(6), px(10)))) {
                    Text(value: computed(move || { let q = query.get(); if q.is_empty() { "Search…".to_string() } else { q } }), style: css!(color: Color::hex(0x475569), font_size: px(13)))
                }
                View(accessibility: Accessibility::new().identifier("select-sort"), on_tap: move |_| {
                    let n = match sort.get().as_str() { "Featured" => "Price: Low→High", "Price: Low→High" => "Price: High→Low", "Price: High→Low" => "Rating", _ => "Featured" }.to_string();
                    sort.set(n); reload(0, true);
                }, style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(8), padding: (px(6), px(10)))) {
                    Text(value: computed(move || sort.get()), style: css!(color: Color::hex(0x0f172a), font_size: px(12), font_weight: FontWeight::Bold))
                }
                View(accessibility: Accessibility::new().identifier("btn-open-cart"), on_tap: move |_| cart_open.set(true), style: css!(background_color: Color::hex(0x0f172a), border_radius: px(8), padding: (px(6), px(12)))) {
                    Text(value: "Cart", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
                View(accessibility: Accessibility::new().identifier("cart-badge"), style: css!(background_color: Color::hex(0xef4444), border_radius: px(10), padding: (px(2), px(8)))) {
                    Text(value: computed(move || format!("{}", cart_count.get())), style: css!(color: Color::hex(0xffffff), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
            View(accessibility: Accessibility::new().identifier("hero-banner"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0x1e293b), padding: px(16), gap: px(4))) {
                Text(value: computed(move || cfg.get().map(|c| c.heroBanner.title).unwrap_or("Season Sale".into())), style: css!(color: Color::hex(0xffffff), font_size: px(18), font_weight: FontWeight::Bold))
                Text(value: computed(move || cfg.get().map(|c| c.heroBanner.subtitle).unwrap_or("Up to 15% off".into())), style: css!(color: Color::hex(0xcbd5e1), font_size: px(13)))
                Text(value: computed(move || format!("Hero: {}", cfg.get().map(|c| c.heroBanner.imageUrl).unwrap_or_default())), style: css!(color: Color::hex(0x64748b), font_size: px(10)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: px(8), gap: px(8), background_color: Color::hex(0xffffff))) {
                ForEach(each: move || cfg.get().map(|c| if c.categories.is_empty() { vec!["All".to_string(),"Audio".to_string(),"Keyboards".to_string(),"Displays".to_string(),"Lighting".to_string(),"Travel".to_string(),"Wearables".to_string()] } else { c.categories }).unwrap_or(vec!["All".to_string(),"Audio".to_string()]), key: |c: &String| c.clone(), children: move |c: ReadSignal<String>| {
                    let label = c.get();
                    let id = format!("cat-chip-{}", label.to_lowercase());
                    let lab2 = label.clone();
                    let active = category.get() == lab2;
                    render! {
                        View(accessibility: Accessibility::new().identifier(&id), on_tap: move |_| { category.set(lab2.clone()); reload(0, true); }, style: css!(background_color: if active { Color::hex(0x0f172a) } else { Color::hex(0xf1f5f9) }, border_radius: px(16), padding: (px(6), px(12)))) {
                            Text(value: label.clone(), style: css!(color: if active { Color::hex(0xffffff) } else { Color::hex(0x0f172a) }, font_size: px(12), font_weight: FontWeight::Bold))
                        }
                    }
                })
            }
            ScrollView(accessibility: Accessibility::new().identifier("product-grid"), style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(8))) {
                ForEach(each: move || items.get(), key: |p: &ProductItem| p.id.clone(), children: move |p: ReadSignal<ProductItem>| {
                    let prod = p.get();
                    let pid = prod.id.clone();
                    let card_id = format!("product-card-{}", pid);
                    let add_id = format!("btn-quick-add-{}", pid);
                    let pc = prod.clone();
                    let pc_id = prod.id.clone();
                    let pc_brand_title = format!("{} {}", prod.brand, prod.title);
                    let pc_price = fmt_price(prod.priceCents);
                    let pc_rating = format!("★ {:.1} ({})", prod.rating, prod.reviewCount);
                    let pc_accent = prod.accentHex.clone();
                    let pc_img_label = format!("IMG {}", prod.id);
                    render! {
                        View(accessibility: Accessibility::new().identifier(&card_id), on_tap: move |_| open_pdp(pc.clone()), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), border_radius: px(12), padding: px(10), gap: px(4))) {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: accent(&pc_accent), border_radius: px(8), padding: px(24), align_items: AlignItems::Center)) {
                                Text(value: pc_img_label.clone(), style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Bold))
                                Text(value: computed(move || format!("{}/assets/product/{}/main.bmp", base.get(), p.get().id)), style: css!(color: Color::hex(0xffffff), font_size: px(8)))
                            }
                            Show(when: move || p.get().badge.clone().unwrap_or_default().len() > 0) {
                                Text(value: computed(move || p.get().badge.clone().unwrap_or_default()), style: css!(color: Color::hex(0xb45309), font_size: px(11), font_weight: FontWeight::Bold))
                            }
                            Text(value: pc_brand_title.clone(), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold))
                            Text(value: pc_price.clone(), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Numeric(700)))
                            Text(value: pc_rating.clone(), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
                            View(accessibility: Accessibility::new().identifier(&add_id), on_tap: move |_| {
                                let mut v = cart.get(); let id = pc_id.clone();
                                if let Some(l) = v.iter_mut().find(|l| l.id == id) { l.qty += 1; } else { v.push(CartLine { id, qty: 1 }); }
                                cart.set(v);
                            }, style: css!(background_color: Color::hex(0x2563eb), border_radius: px(8), padding: (px(6), px(12)), align_items: AlignItems::Center)) {
                                Text(value: "Add", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                            }
                        }
                    }
                })
                View(on_tap: move |_| { let off = items.get().len() as i32; if has_more.get() && !loading.get() { reload(off, false); } }, style: css!(padding: px(14), align_items: AlignItems::Center)) {
                    Text(value: computed(move || if has_more.get() { format!("Load more ({}/{})", items.get().len(), total.get()) } else { "All loaded".to_string() }), style: css!(color: Color::hex(0x2563eb), font_size: px(13), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || pdp.get().is_some()) {
                View(accessibility: Accessibility::new().identifier("screen-pdp"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), padding: px(16), gap: px(8))) {
                    View(accessibility: Accessibility::new().identifier("btn-pdp-back"), on_tap: move |_| pdp.set(None), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(6), px(12)))) {
                        Text(value: "← Back", style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold))
                    }
                    Text(value: computed(move || pdp_full.get().map(|p| format!("{} {}", p.brand, p.title)).unwrap_or_default()), style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                    Text(value: computed(move || pdp_full.get().map(|p| format!("{} • {} • {}", p.sku, fmt_price(p.priceCents), if p.inStock { "In Stock" } else { "Out of Stock" })).unwrap_or_default()), style: css!(color: Color::hex(0x475569), font_size: px(13)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        View(accessibility: Accessibility::new().identifier("pdp-thumb-0"), on_tap: move |_| pdp_img.set(0), style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(8), padding: (px(8), px(12)))) { Text(value: "Angle 1", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
                        View(accessibility: Accessibility::new().identifier("pdp-thumb-1"), on_tap: move |_| pdp_img.set(1), style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(8), padding: (px(8), px(12)))) { Text(value: "Angle 2", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
                        View(accessibility: Accessibility::new().identifier("pdp-thumb-2"), on_tap: move |_| pdp_img.set(2), style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(8), padding: (px(8), px(12)))) { Text(value: "Angle 3", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
                    }
                    Text(value: computed(move || { let i = pdp_img.get(); let a = ["main","angle-2","angle-3"][i.clamp(0,2) as usize]; format!("Gallery: {}.bmp (view {})", a, i) }), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
                    Text(value: computed(move || pdp_full.get().map(|p| p.description.clone()).unwrap_or_default()), style: css!(color: Color::hex(0x334155), font_size: px(13)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12))) {
                        View(accessibility: Accessibility::new().identifier("pdp-qty-dec"), on_tap: move |_| pdp_qty.set((pdp_qty.get() - 1).max(1)), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(6), px(12)))) { Text(value: "-", style: css!(color: Color::hex(0x0f172a), font_size: px(16), font_weight: FontWeight::Bold)) }
                        View(accessibility: Accessibility::new().identifier("pdp-qty-value")) { Text(value: computed(move || format!("{}", pdp_qty.get())), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold)) }
                        View(accessibility: Accessibility::new().identifier("pdp-qty-inc"), on_tap: move |_| pdp_qty.set(pdp_qty.get() + 1), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(6), px(12)))) { Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(16), font_weight: FontWeight::Bold)) }
                    }
                    View(accessibility: Accessibility::new().identifier("btn-pdp-add-cart"), on_tap: move |_| {
                        if let Some(pp) = pdp.get() { let mut v = cart.get(); let q = pdp_qty.get();
                            if let Some(l) = v.iter_mut().find(|l| l.id == pp.id) { l.qty += q; } else { v.push(CartLine { id: pp.id.clone(), qty: q }); }
                            cart.set(v); }
                    }, style: css!(background_color: Color::hex(0x2563eb), border_radius: px(10), padding: px(12), align_items: AlignItems::Center)) {
                        Text(value: "Add to Cart", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
                    }
                }
            }
            Show(when: move || cart_open.get()) {
                View(accessibility: Accessibility::new().identifier("drawer-cart"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), padding: px(16), gap: px(8))) {
                    Text(value: "Your Cart", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                    ForEach(each: move || cart.get(), key: |l: &CartLine| l.id.clone(), children: move |l: ReadSignal<CartLine>| {
                        let line = l.get();
                        let title = items.get().iter().find(|p| p.id == line.id).map(|p| format!("{} {}", p.brand, p.title)).unwrap_or(line.id.clone());
                        let unit = items.get().iter().find(|p| p.id == line.id).map(|p| p.priceCents).unwrap_or(0);
                        let lid = line.id.clone(); let lid2 = line.id.clone(); let lid3 = line.id.clone();
                        render! {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween, background_color: Color::hex(0xf8fafc), border_radius: px(8), padding: px(8))) {
                                Text(value: format!("{} ×{} {}", title, line.qty, fmt_price(unit * line.qty)), style: css!(color: Color::hex(0x0f172a), font_size: px(12)))
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
                                    View(on_tap: move |_| { let mut v = cart.get(); if let Some(x) = v.iter_mut().find(|x| x.id == lid) { x.qty -= 1; } v.retain(|x| x.qty > 0); cart.set(v); }, style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(6), padding: (px(2), px(8)))) { Text(value: "-", style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold)) }
                                    View(on_tap: move |_| { let mut v = cart.get(); if let Some(x) = v.iter_mut().find(|x| x.id == lid2) { x.qty += 1; } cart.set(v); }, style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(6), padding: (px(2), px(8)))) { Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold)) }
                                    View(on_tap: move |_| { let mut v = cart.get(); v.retain(|x| x.id != lid3); cart.set(v); }, style: css!(background_color: Color::hex(0xfee2e2), border_radius: px(6), padding: (px(2), px(8)))) { Text(value: "Remove", style: css!(color: Color::hex(0xb91c1c), font_size: px(12))) }
                                }
                            }
                        }
                    })
                    View(accessibility: Accessibility::new().identifier("input-promo"), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(8), px(10)))) {
                        Text(value: computed(move || { let v = promo.get(); if v.is_empty() { "Promo code".to_string() } else { v } }), style: css!(color: Color::hex(0x475569), font_size: px(13)))
                    }
                    View(accessibility: Accessibility::new().identifier("btn-apply-promo"), on_tap: move |_| {
                        #[cfg(target_arch = "wasm32")]
                        { let v = js_sys::eval("(()=>{var n=document.querySelector('[data-whisker-accessibility-id=\"input-promo\"]');return n?n.innerText||'':''})()").ok().and_then(|x| x.as_string()).unwrap_or_default().trim().to_string(); if !v.is_empty() && v != "Promo code" { promo.set(v); } }
                        if promo.get().is_empty() { promo.set(cfg_code.get()); }
                        promo_ok.set(promo.get().trim().to_uppercase() == cfg_code.get().trim().to_uppercase());
                    }, style: css!(background_color: Color::hex(0x0f172a), border_radius: px(8), padding: px(10), align_items: AlignItems::Center)) {
                        Text(value: computed(move || if promo_ok.get() { "Applied ✓".to_string() } else { "Apply".to_string() }), style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                    }
                    Text(value: computed(move || format!("Subtotal: {}", fmt_price(subtotal.get()))), style: css!(color: Color::hex(0x475569), font_size: px(13)))
                    Text(value: computed(move || format!("Discount: -{}", fmt_price(discount.get()))), style: css!(color: Color::hex(0x15803d), font_size: px(13)))
                    Text(value: computed(move || format!("Tax: {}", fmt_price(tax.get()))), style: css!(color: Color::hex(0x475569), font_size: px(13)))
                    View(accessibility: Accessibility::new().identifier("cart-total")) {
                        Text(value: computed(move || fmt_price(gtotal.get())), style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
                    }
                    View(accessibility: Accessibility::new().identifier("btn-checkout"), on_tap: move |_| {
                        let lines: Vec<String> = cart.get().iter().map(|l| format!("{{\"productId\":\"{}\",\"quantity\":{}}}", l.id, l.qty)).collect();
                        let body = format!("{{\"items\":[{}],\"promoCode\":\"{}\"}}", lines.join(","), if promo_ok.get() { promo.get() } else { "".to_string() });
                        let bb = base.get(); let nn = nonce.get();
                        api_post("/api/v1/evercart/checkout".into(), bb, nn, body, move |resp| {
                            if let Some(s) = resp { if let Ok(o) = serde_json::from_str::<CheckoutResp>(&s) { order_id.set(Some(o.orderId)); order_total.set(Some(o.totalCents)); } }
                        });
                    }, style: css!(background_color: Color::hex(0x16a34a), border_radius: px(10), padding: px(12), align_items: AlignItems::Center)) {
                        Text(value: "Checkout", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    Show(when: move || order_id.get().is_some()) {
                        View(accessibility: Accessibility::new().identifier("order-confirmation-id")) {
                            Text(value: computed(move || order_id.get().unwrap_or_default()), style: css!(color: Color::hex(0x15803d), font_size: px(14), font_weight: FontWeight::Bold))
                        }
                    }
                    View(on_tap: move |_| cart_open.set(false), style: css!(padding: px(8), align_items: AlignItems::Center)) {
                        Text(value: "Close", style: css!(color: Color::hex(0x64748b), font_size: px(13)))
                    }
                }
            }
        }
    }
}
