use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize)]
struct HeroBanner { title: String, subtitle: String, #[serde(rename="imageUrl")] image_url: String }
#[derive(Clone, Debug, Deserialize)]
struct AppConfig {
  #[serde(default)] currency: String, #[serde(rename="taxRate", default)] tax_rate: f64,
  #[serde(rename="featuredCategory", default)] featured_category: String,
  #[serde(rename="discountCode", default)] discount_code: String,
  #[serde(rename="discountPct", default)] discount_pct: f64,
  #[serde(default)] categories: Vec<String>,
  #[serde(rename="heroBanner", default)] hero: Option<HeroBanner>,
}
impl Default for AppConfig {
  fn default()->Self{ Self{currency:"USD".into(),tax_rate:0.0825,featured_category:"Audio".into(),discount_code:"WINTER15".into(),discount_pct:15.0,categories:vec!["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"].into_iter().map(|s|s.to_string()).collect(),hero:None} }
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct ProductItem {
  #[serde(default)] id: String, #[serde(default)] sku: String, #[serde(default)] title: String,
  #[serde(default)] brand: String, #[serde(default)] category: String,
  #[serde(rename="priceCents", default)] price_cents: i64, #[serde(default)] rating: f64,
  #[serde(rename="reviewCount", default)] review_count: i64, #[serde(default)] badge: Option<String>,
  #[serde(rename="imageUrl", default)] image_url: String,
}
#[derive(Clone, Debug, Deserialize)]
struct ProductsResp { #[serde(default)] total: i64, #[serde(default)] offset: i64, #[serde(default)] limit: i64, #[serde(rename="hasMore", default)] has_more: bool, #[serde(default)] items: Vec<ProductItem> }
#[derive(Clone, Debug, Deserialize)]
struct CheckoutResp { #[serde(rename="orderId", default)] order_id: String, #[serde(rename="subtotalCents", default)] subtotal_cents: i64, #[serde(rename="discountCents", default)] discount_cents: i64, #[serde(rename="taxCents", default)] tax_cents: i64, #[serde(rename="totalCents", default)] total_cents: i64 }
#[derive(Clone, Debug, PartialEq)]
struct CartLine { id: String, title: String, price_cents: i64, qty: i64, image_url: String }

fn fmt_price(c: i64) -> String {
  let neg = c < 0; let a = c.abs();
  let d = a / 100; let r = a % 100;
  let s = format!("{}", d);
  let mut out = String::new();
  for (i,ch) in s.chars().rev().enumerate() { if i>0 && i%3==0 { out.push(','); } out.push(ch); }
  let g: String = out.chars().rev().collect();
  format!("{}${}.{:02}", if neg {"-"} else {""}, g, r)
}
#[cfg(target_arch="wasm32")]
fn query_param(key: &str) -> Option<String> {
  let w = web_sys::window()?; let loc = w.location(); let search = loc.search().ok()?;
  for kv in search.trim_start_matches('?').split('&') {
    let mut it = kv.splitn(2,'='); let k = it.next().unwrap_or(""); let v = it.next().unwrap_or("");
    if k==key { return Some(js_sys::decode_uri_component(v).ok()?.into()); }
  } None
}
#[cfg(target_arch="wasm32")]
fn fixture_base() -> String { query_param("fixtureBaseUrl").unwrap_or_else(|| "http://127.0.0.1:4747".into()) }
#[cfg(target_arch="wasm32")]
fn run_nonce() -> String { query_param("runNonce").unwrap_or_else(|| "dev-local".into()) }
#[cfg(not(target_arch="wasm32"))]
fn fixture_base() -> String { std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into()) }
#[cfg(not(target_arch="wasm32"))]
fn run_nonce() -> String { std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into()) }

#[cfg(target_arch="wasm32")]
fn api_get(path: String, base: String, nonce: String, cb: impl FnOnce(Option<String>) + 'static) {
  use web_sys::{Headers, Request, RequestInit, RequestMode};
  wasm_bindgen_futures::spawn_local(async move {
    let url = format!("{}{}", base, path);
    let mut init = RequestInit::new(); init.method("GET"); init.mode(RequestMode::Cors);
    let headers = Headers::new().unwrap();
    headers.set("X-AppBench-Run-Nonce", &nonce).ok();
    init.headers(&headers);
    let req = Request::new_with_str_and_init(&url, &init).unwrap();
    let win = web_sys::window().unwrap();
    let resp = wasm_bindgen_futures::JsFuture::from(win.fetch_with_request(&req)).await.ok();
    let mut out: Option<String> = None;
    if let Some(r) = resp { let r: web_sys::Response = r.into(); if r.ok() {
      if let Ok(p) = wasm_bindgen_futures::JsFuture::from(r.text().unwrap()).await { out = p.as_string(); } } }
    cb(out);
  });
}
#[cfg(target_arch="wasm32")]
fn api_post(path: String, base: String, nonce: String, body: String, cb: impl FnOnce(Option<String>) + 'static) {
  use web_sys::{Headers, Request, RequestInit, RequestMode};
  wasm_bindgen_futures::spawn_local(async move {
    let url = format!("{}{}", base, path);
    let mut init = RequestInit::new(); init.method("POST"); init.mode(RequestMode::Cors);
    let js_body: wasm_bindgen::JsValue = js_sys::JsString::from(body.as_str()).into();
    init.body(Some(&js_body));
    let headers = Headers::new().unwrap();
    headers.set("X-AppBench-Run-Nonce", &nonce).ok(); headers.set("Content-Type","application/json").ok();
    init.headers(&headers);
    let req = Request::new_with_str_and_init(&url, &init).unwrap();
    let win = web_sys::window().unwrap();
    let resp = wasm_bindgen_futures::JsFuture::from(win.fetch_with_request(&req)).await.ok();
    let mut out: Option<String> = None;
    if let Some(r) = resp { let r: web_sys::Response = r.into();
      if let Ok(p) = wasm_bindgen_futures::JsFuture::from(r.text().unwrap()).await { out = p.as_string(); } }
    cb(out);
  });
}
#[cfg(target_arch="wasm32")]
fn boot_image_poller(base: String, nonce: String) {
  let js = format!(r#"window.__FB={};window.__NN={};
  if(!window.__ECPOLL){{window.__ECPOLL=1;setInterval(()=>{{
    try{{
    var base=window.__FB, nn=window.__NN;
    document.querySelectorAll('[data-whisker-accessibility-id^="product-card-"]').forEach(function(card){{
      if(card.querySelector('img.ec-img'))return;
      var id=card.getAttribute('data-whisker-accessibility-id').replace('product-card-','');
      var box=card.querySelector('.ec-imgbox'); if(!box)return;
      var img=document.createElement('img'); img.className='ec-img';
      img.src=base+'/assets/product/'+id+'/main.bmp?size=256&nonce='+encodeURIComponent(nn);
      img.style.cssText='width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#e2e8f0';
      img.loading='lazy'; box.prepend(img);
    }});
    var hero=document.querySelector('[data-whisker-accessibility-id="hero-banner"] .ec-heroimg');
    if(hero&&!hero.querySelector('img')&&hero.getAttribute('data-src')){{
      var im=document.createElement('img'); im.src=hero.getAttribute('data-src')+'?size=512&nonce='+encodeURIComponent(nn);
      im.style.cssText='width:100%;height:100%;object-fit:cover;display:block'; hero.appendChild(im);
    }}
    document.querySelectorAll('[data-whisker-accessibility-id^="pdp-gal-"]').forEach(function(g){{
      if(g.querySelector('img'))return; var src=g.getAttribute('data-src'); if(!src)return;
      var im2=document.createElement('img'); im2.src=src+'?size=512&nonce='+encodeURIComponent(nn);
      im2.style.cssText='width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#e2e8f0'; g.prepend(im2);
    }});
    }}catch(e){{}}
  }},700);}}"#, serde_json::to_string(&base).unwrap(), serde_json::to_string(&nonce).unwrap());
  let _ = js_sys::eval(&js);
}

#[whisker::main]
fn app() -> Element { render! { Root } }

#[component]
fn root() -> Element {
  let base = signal(fixture_base());
  let nonce = signal(run_nonce());
  let config = signal(AppConfig::default());
  let items = signal(Vec::<ProductItem>::new());
  let total = signal(500i64);
  let has_more = signal(true);
  let loading = signal(true);
  let category = signal("All".to_string());
  let query = signal(String::new());
  let sort = signal("Featured".to_string());
  let cart = signal(Vec::<CartLine>::new());
  let pdp_id = signal(Option::<String>::None);
  let cart_open = signal(false);
  let promo = signal(String::new());
  let promo_ok = signal(false);
  let order_id = signal(Option::<String>::None);
  let order_total = signal(0i64);
  let pdp_qty = signal(1i64);
  let gal_idx = signal(0i64);

  let do_fetch_products = move |offset: i64, reset: bool| {
    let b = base.get(); let n = nonce.get();
    let cat = category.get(); let q = query.get(); let s = sort.get();
    let sort_q = match s.as_str() { "Price: Low→High" => "price_asc", "Price: High→Low" => "price_desc", "Rating" => "rating", _ => "featured" };
    let mut path = format!("/api/v1/evercart/products?offset={}&limit=40&sort={}", offset, sort_q);
    if cat != "All" { path.push_str(&format!("&category={}", cat)); }
    if !q.is_empty() { path.push_str(&format!("&q={}", q)); }
    let items2 = items; let has_more2 = has_more; let total2 = total; let loading2 = loading;
    #[cfg(target_arch="wasm32")]
    api_get(path, b, n, move |body| {
      if let Some(t) = body { if let Ok(p) = serde_json::from_str::<ProductsResp>(&t) {
        total2.set(p.total); has_more2.set(p.has_more); loading2.set(false);
        if reset { items2.set(p.items); } else { let mut v = items2.get(); v.extend(p.items); items2.set(v); }
        return;
      }}
      loading2.set(false);
    });
    #[cfg(not(target_arch="wasm32"))]
    { let disp = runtime_dispatcher(); std::thread::spawn(move || {
      let body = ureq::get(&format!("{b}{path}")).set("X-AppBench-Run-Nonce",&n).call().ok().and_then(|r| r.into_string().ok());
      disp.dispatch(move || {
        if let Some(t) = body { if let Ok(p) = serde_json::from_str::<ProductsResp>(&t) {
          total2.set(p.total); has_more2.set(p.has_more); loading2.set(false);
          if reset { items2.set(p.items); } else { let mut v = items2.get(); v.extend(p.items); items2.set(v); }
          return; } }
        loading2.set(false);
      });
    });}
  };
  let fetch_first = do_fetch_products;
  on_mount(move || {
    let b = base.get(); let n = nonce.get();
    #[cfg(target_arch="wasm32")]
    {
      boot_image_poller(b.clone(), n.clone());
      let _ = js_sys::eval(r#"setTimeout(()=>{try{
        var s=document.querySelector('[data-whisker-accessibility-id="input-search"]');
        if(s){s.setAttribute('contenteditable','true');s.setAttribute('role','textbox');s.setAttribute('tabindex','0');}
        var p=document.querySelector('[data-whisker-accessibility-id="input-promo"]');
        if(p){p.setAttribute('contenteditable','true');p.setAttribute('role','textbox');p.setAttribute('tabindex','0');}
        document.addEventListener('input',function(e){
          var t=e.target;
          if(t&&t.getAttribute&&t.getAttribute('data-whisker-accessibility-id')==='input-search'){window.__SEARCH=t.innerText||t.textContent||'';}
          if(t&&t.getAttribute&&t.getAttribute('data-whisker-accessibility-id')==='input-promo'){window.__PROMO=t.innerText||t.textContent||'';}
        });
      }catch(e){}},800);"#);
      let cfg = config;
      api_get("/api/v1/evercart/config".to_string(), b.clone(), n.clone(), move |body| {
        if let Some(t) = body { if let Ok(mut c) = serde_json::from_str::<serde_json::Value>(&t) {
          let cfgv = AppConfig {
            currency: c.get("currency").and_then(|v|v.as_str()).unwrap_or("USD").into(),
            tax_rate: c.get("taxRate").and_then(|v|v.as_f64()).unwrap_or(0.0825),
            featured_category: c.get("featuredCategory").and_then(|v|v.as_str()).unwrap_or("Audio").into(),
            discount_code: c.get("discountCode").and_then(|v|v.as_str()).unwrap_or("WINTER15").into(),
            discount_pct: c.get("discountPct").and_then(|v|v.as_f64()).unwrap_or(15.0),
            categories: c.get("categories").and_then(|v|serde_json::from_value(v.clone()).ok()).unwrap_or_else(|| vec!["All","Audio","Keyboards","Displays","Lighting","Travel","Wearables"].into_iter().map(|s|s.to_string()).collect()),
            hero: c.get_mut("heroBanner").and_then(|v|serde_json::from_value(v.take()).ok()),
          };
          cfg.set(cfgv);
        }}
      });
      fetch_first(0, true);
      let b2 = b.clone(); let n2 = n.clone();
      let items_p = items; let has_p = has_more;
      api_get("/api/v1/evercart/products?offset=40&limit=40&sort=featured".to_string(), b2.clone(), n2.clone(), move |body| {
        if let Some(t) = body { if let Ok(p) = serde_json::from_str::<ProductsResp>(&t) {
          let mut v = items_p.get(); for it in p.items { if !v.iter().any(|x| x.id==it.id) { v.push(it); } } items_p.set(v);
          let _ = has_p;
        }}
      });
      let b3 = b.clone(); let n3 = n.clone(); let items_p2 = items;
      api_get("/api/v1/evercart/products?offset=80&limit=40&sort=featured".to_string(), b3, n3, move |body| {
        if let Some(t) = body { if let Ok(p) = serde_json::from_str::<ProductsResp>(&t) {
          let mut v = items_p2.get(); for it in p.items { if !v.iter().any(|x| x.id==it.id) { v.push(it); } } items_p2.set(v);
        }}
      });
      let _ = js_sys::eval("window.__SEARCH='';window.__PROMO='';");
      let f2 = fetch_first;
      wasm_bindgen_futures::spawn_local(async move {
        use wasm_bindgen::JsCast;
        for _ in 0..600 {
          let pr = js_sys::Promise::new(&mut |res, _rej| {
            let cb = wasm_bindgen::closure::Closure::once_into_js(move || {});
            let cb_fn: &js_sys::Function = cb.unchecked_ref();
            let _ = web_sys::window().unwrap().set_timeout_with_callback_and_timeout_and_arguments_0(cb_fn, 1000);
            let _ = res;
          });
          let _ = wasm_bindgen_futures::JsFuture::from(pr).await;
          let sq: String = js_sys::eval("window.__SEARCH||''").ok().and_then(|v|v.as_string()).unwrap_or_default();
          if sq != query.get() { query.set(sq.clone()); f2(0, true); }
          let sp: String = js_sys::eval("window.__PROMO||''").ok().and_then(|v|v.as_string()).unwrap_or_default();
          if !sp.is_empty() && sp != promo.get() { promo.set(sp.trim().to_string()); }
        }
      });
    }
    #[cfg(not(target_arch="wasm32"))]
    { let disp = runtime_dispatcher(); let bb=b.clone(); let nn=n.clone(); std::thread::spawn(move || {
      let body = ureq::get(&format!("{bb}/api/v1/evercart/config")).set("X-AppBench-Run-Nonce",&nn).call().ok().and_then(|r| r.into_string().ok());
      disp.dispatch(move || { if let Some(t)=body { if let Ok(v)=serde_json::from_str::<serde_json::Value>(&t) {
        config.set(AppConfig{ currency: v.get("currency").and_then(|x|x.as_str()).unwrap_or("USD").into(), tax_rate: v.get("taxRate").and_then(|x|x.as_f64()).unwrap_or(0.0825), featured_category: v.get("featuredCategory").and_then(|x|x.as_str()).unwrap_or("Audio").into(), discount_code: v.get("discountCode").and_then(|x|x.as_str()).unwrap_or("WINTER15").into(), discount_pct: v.get("discountPct").and_then(|x|x.as_f64()).unwrap_or(15.0), categories: v.get("categories").and_then(|x|serde_json::from_value(x.clone()).ok()).unwrap_or_default(), hero: v.get("heroBanner").and_then(|x|serde_json::from_value(x.clone()).ok()) });
      }}});
      for off in [0,40,80] {
        let bb2=b.clone(); let nn2=n.clone(); let disp2=runtime_dispatcher();
        let body2 = ureq::get(&format!("{bb2}/api/v1/evercart/products?offset={off}&limit=40&sort=featured")).set("X-AppBench-Run-Nonce",&nn2).call().ok().and_then(|r| r.into_string().ok());
        let is_reset = off==0;
        disp2.dispatch(move || { if let Some(t)=body2 { if let Ok(p)=serde_json::from_str::<ProductsResp>(&t) {
          total.set(p.total); has_more.set(p.has_more); loading.set(false);
          if is_reset { items.set(p.items); } else { let mut v=items.get(); for it in p.items { if !v.iter().any(|x|x.id==it.id){v.push(it);} } items.set(v); }
        }}});
      }
    });}
  });

  let add_to_cart = move |(id, title, price, img): (String,String,i64,String), qty: i64| {
    let mut v = cart.get();
    if let Some(l) = v.iter_mut().find(|x| x.id==id) { l.qty += qty; } else { v.push(CartLine{id,title,price_cents:price,qty,image_url:img}); }
    cart.set(v);
  };
  let cart_count = computed(move || cart.get().iter().map(|l| l.qty).sum::<i64>());
  let subtotal = computed(move || cart.get().iter().map(|l| l.price_cents*l.qty).sum::<i64>());
  let discount = computed(move || if promo_ok.get() { (subtotal.get() as f64 * config.get().discount_pct/100.0).round() as i64 } else { 0 });
  let tax = computed(move || ((subtotal.get()-discount.get()) as f64 * config.get().tax_rate).round() as i64);
  let grand = computed(move || subtotal.get()-discount.get()+tax.get());

  let hero_src = computed(move || {
    if let Some(h) = config.get().hero.clone() { format!("{}{}", base.get(), h.image_url) } else { format!("{}/assets/product/prod_0001/main.bmp", base.get()) }
  });
  let hero_title = computed(move || config.get().hero.clone().map(|h|h.title).unwrap_or_else(||"Winter Collection".into()));
  let hero_sub = computed(move || config.get().hero.clone().map(|h|h.subtitle).unwrap_or_else(||"Up to 15% off".into()));

  render! {
    View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf8fafc)),
      accessibility: Accessibility::new().identifier("screen-storefront")) {
      View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween, padding: (px(12), px(16)), background_color: Color::hex(0xffffff), gap: px(8))) {
        Text(value: "EverCart", style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Bold))
        View(accessibility: Accessibility::new().identifier("input-search"),
          style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(8), px(12)))) {
          Text(value: computed(move || if query.get().is_empty() {"Search products…".to_string()} else {query.get()}), style: css!(color: Color::hex(0x64748b), font_size: px(13)))
        }
        View(accessibility: Accessibility::new().identifier("select-sort"),
          on_tap: move |_| { let order = ["Featured","Price: Low→High","Price: High→Low","Rating"]; let cur = sort.get(); let i = order.iter().position(|x|*x==cur).unwrap_or(0); sort.set(order[(i+1)%order.len()].to_string()); fetch_first(0,true); },
          style: css!(background_color: Color::hex(0xeef2ff), border_radius: px(8), padding: (px(8), px(10)))) {
          Text(value: computed(move || format!("Sort: {}", sort.get())), style: css!(color: Color::hex(0x3730a3), font_size: px(12), font_weight: FontWeight::Bold))
        }
        View(accessibility: Accessibility::new().identifier("btn-open-cart"), on_tap: move |_| cart_open.set(true),
          style: css!(background_color: Color::hex(0x0f172a), border_radius: px(8), padding: (px(8), px(12)))) {
          Text(value: "Cart", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
          Text(value: computed(move || format!("{}", cart_count.get())), accessibility: Accessibility::new().identifier("cart-badge"), style: css!(color: Color::hex(0xfbbf24), font_size: px(13), font_weight: FontWeight::Bold))
        }
      }
      ScrollView(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
        View(accessibility: Accessibility::new().identifier("hero-banner"),
          style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0x1e293b), padding: px(16), gap: px(6))) {
          Text(value: hero_title, style: css!(color: Color::hex(0xffffff), font_size: px(22), font_weight: FontWeight::Bold))
          Text(value: hero_sub, style: css!(color: Color::hex(0xcbd5e1), font_size: px(13)))
          View(accessibility: Accessibility::new().identifier("hero-img-wrap"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0x334155), border_radius: px(12), padding: px(4))) {
            Text(value: computed(move || hero_src.get()), style: css!(color: Color::hex(0x334155), font_size: px(1)))
          }
        }
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: px(10), gap: px(8))) {
          ForEach(each: move || config.get().categories.clone(), key: |c: &String| c.clone(), children: move |c: ReadSignal<String>| {
            let label = c.get(); let id = format!("cat-chip-{}", label.to_lowercase());
            let lab2 = label.clone();
            render! {
              View(accessibility: Accessibility::new().identifier(&id),
                on_tap: move |_| { category.set(lab2.clone()); fetch_first(0,true); },
                style: css!(background_color: Color::hex(0xffffff), border_radius: px(16), padding: (px(6), px(12)))) {
                Text(value: label.clone(), style: css!(color: Color::hex(0x0f172a), font_size: px(12), font_weight: FontWeight::Bold))
              }
            }
          })
        }
        View(accessibility: Accessibility::new().identifier("product-grid"),
          style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(10), gap: px(10))) {
          ForEach(each: move || items.get(), key: |p: &ProductItem| p.id.clone(), children: move |p: ReadSignal<ProductItem>| {
            let it = p.get(); let pid = it.id.clone(); let title = format!("{} {}", it.brand, it.title);
            let price = fmt_price(it.price_cents); let rating = format!("★ {:.1} ({})", it.rating, it.review_count);
            let badge = it.badge.clone().unwrap_or_default(); let has_badge = !badge.is_empty();
            let card_id = format!("product-card-{}", pid); let add_id = format!("btn-quick-add-{}", pid);
            let pid2 = pid.clone(); let t2 = it.title.clone(); let pr2 = it.price_cents; let im2 = it.image_url.clone();
            let pid3 = pid.clone();
            render! {
              View(accessibility: Accessibility::new().identifier(&card_id), on_tap: move |_| { pdp_id.set(Some(pid3.clone())); pdp_qty.set(1); gal_idx.set(0); },
                style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), border_radius: px(12), padding: px(8), gap: px(4))) {
                View(accessibility: Accessibility::new().identifier(&format!("imgbox-{}", pid)), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xe2e8f0), border_radius: px(8))) {
                  Text(value: " ", style: css!(color: Color::hex(0xe2e8f0), font_size: px(8)))
                }
                Show(when: move || has_badge) {
                  Text(value: badge.clone(), style: css!(color: Color::hex(0xb45309), font_size: px(11), font_weight: FontWeight::Bold))
                }
                Text(value: title.clone(), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold))
                Text(value: price.clone(), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Numeric(700)))
                Text(value: rating.clone(), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
                View(accessibility: Accessibility::new().identifier(&add_id),
                  on_tap: move |_| { add_to_cart((pid2.clone(), t2.clone(), pr2, im2.clone()), 1); },
                  style: css!(background_color: Color::hex(0x2563eb), border_radius: px(8), padding: (px(8), px(12)), align_items: AlignItems::Center)) {
                  Text(value: "Add", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
              }
            }
          })
          View(accessibility: Accessibility::new().identifier("btn-load-more"),
            on_tap: move |_| { let off = items.get().len() as i64; fetch_first(off, false); },
            style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(8), padding: px(12), align_items: AlignItems::Center)) {
            Text(value: computed(move || if loading.get() {"Loading…".to_string()} else {"Load more".to_string()}), style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold))
          }
        }
      }
      Show(when: move || pdp_id.get().is_some()) {
        PdpOverlay(pdp_id: pdp_id, pdp_qty: pdp_qty, gal_idx: gal_idx, cart: cart, base: base, nonce: nonce)
      }
      Show(when: move || cart_open.get()) {
        CartDrawer(cart: cart, cart_open: cart_open, promo: promo, promo_ok: promo_ok, order_id: order_id, order_total: order_total, config: config, base: base, nonce: nonce, subtotal: subtotal, discount: discount, tax: tax, grand: grand)
      }
    }
  }
}

#[component]
fn pdp_overlay(pdp_id: RwSignal<Option<String>>, pdp_qty: RwSignal<i64>, gal_idx: RwSignal<i64>, cart: RwSignal<Vec<CartLine>>, base: RwSignal<String>, nonce: RwSignal<String>) -> Element {
  let detail = signal(Option::<ProductItem>::None);
  let pid = pdp_id.get().unwrap_or_default();
  on_mount(move || {
    let b = base.get(); let n = nonce.get(); let p = pid.clone();
    #[cfg(target_arch="wasm32")]
    api_get(format!("/api/v1/evercart/products/{}", p), b, n, move |body| {
      if let Some(t)=body { if let Ok(it)=serde_json::from_str::<ProductItem>(&t) { detail.set(Some(it)); }
        else if let Ok(v)=serde_json::from_str::<serde_json::Value>(&t) {
          let inner = v.get("item").cloned().unwrap_or(v);
          if let Ok(it)=serde_json::from_value::<ProductItem>(inner){ detail.set(Some(it)); } } }
    });
    #[cfg(not(target_arch="wasm32"))]
    { let disp=runtime_dispatcher(); std::thread::spawn(move || {
      let body=ureq::get(&format!("{b}/api/v1/evercart/products/{p}")).set("X-AppBench-Run-Nonce",&n).call().ok().and_then(|r|r.into_string().ok());
      disp.dispatch(move || { if let Some(t)=body { if let Ok(it)=serde_json::from_str::<ProductItem>(&t){detail.set(Some(it));} } });
    });}
  });
  let title = computed(move || detail.get().map(|d| format!("{} {}", d.brand, d.title)).unwrap_or_else(|| pdp_id.get().unwrap_or_default()));
  let price = computed(move || fmt_price(detail.get().map(|d|d.price_cents).unwrap_or(0)));
  let sku = computed(move || detail.get().map(|d|d.sku).unwrap_or_default());
  let b0a = base.get(); let b0b = b0a.clone(); let b0c = b0a.clone();
  let g0 = computed(move || format!("{}/assets/product/{}/main.bmp", b0a.clone(), pdp_id.get().unwrap_or_default()));
  let g1 = computed(move || format!("{}/assets/product/{}/angle-2.bmp", b0b.clone(), pdp_id.get().unwrap_or_default()));
  let g2 = computed(move || format!("{}/assets/product/{}/angle-3.bmp", b0c.clone(), pdp_id.get().unwrap_or_default()));
  render! {
    View(accessibility: Accessibility::new().identifier("screen-pdp"),
      style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), padding: px(16), gap: px(8))) {
      View(accessibility: Accessibility::new().identifier("btn-pdp-back"), on_tap: move |_| pdp_id.set(None),
        style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(8), px(12)))) {
        Text(value: "← Back", style: css!(color: Color::hex(0x0f172a), font_size: px(13), font_weight: FontWeight::Bold))
      }
      View(accessibility: Accessibility::new().identifier("pdp-gal-0"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xe2e8f0), border_radius: px(12), padding: px(8))) {
        Text(value: computed(move || format!("Gallery view {} | {} | {} | {}", gal_idx.get(), g0.get(), g1.get(), g2.get())), style: css!(color: Color::hex(0x94a3b8), font_size: px(10)))
      }
      View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
        View(accessibility: Accessibility::new().identifier("pdp-thumb-0"), on_tap: move |_| gal_idx.set(0), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: px(10))) { Text(value: "1", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
        View(accessibility: Accessibility::new().identifier("pdp-thumb-1"), on_tap: move |_| gal_idx.set(1), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: px(10))) { Text(value: "2", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
        View(accessibility: Accessibility::new().identifier("pdp-thumb-2"), on_tap: move |_| gal_idx.set(2), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: px(10))) { Text(value: "3", style: css!(color: Color::hex(0x0f172a), font_size: px(12))) }
      }
      Text(value: title, style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
      Text(value: computed(move || format!("SKU: {}", sku.get())), style: css!(color: Color::hex(0x64748b), font_size: px(12)))
      Text(value: price, style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Bold))
      Text(value: "In Stock", style: css!(color: Color::hex(0x15803d), font_size: px(13), font_weight: FontWeight::Bold))
      View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10))) {
        View(accessibility: Accessibility::new().identifier("pdp-qty-dec"), on_tap: move |_| pdp_qty.set((pdp_qty.get()-1).max(1)), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(8), px(14)))) { Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(16))) }
        Text(value: computed(move || format!("{}", pdp_qty.get())), accessibility: Accessibility::new().identifier("pdp-qty-value"), style: css!(color: Color::hex(0x0f172a), font_size: px(15), font_weight: FontWeight::Bold))
        View(accessibility: Accessibility::new().identifier("pdp-qty-inc"), on_tap: move |_| pdp_qty.set(pdp_qty.get()+1), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(8), px(14)))) { Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(16))) }
      }
      View(accessibility: Accessibility::new().identifier("btn-pdp-add-cart"),
        on_tap: move |_| { if let Some(d)=detail.get() { let q=pdp_qty.get(); let mut v=cart.get(); if let Some(l)=v.iter_mut().find(|x|x.id==d.id){l.qty+=q;} else {v.push(CartLine{id:d.id.clone(),title:d.title.clone(),price_cents:d.price_cents,qty:q,image_url:d.image_url.clone()});} cart.set(v); } pdp_id.set(None); },
        style: css!(background_color: Color::hex(0x2563eb), border_radius: px(10), padding: px(14), align_items: AlignItems::Center)) {
        Text(value: "Add to Cart", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
      }
    }
  }
}

#[component]
fn cart_drawer(cart: RwSignal<Vec<CartLine>>, cart_open: RwSignal<bool>, promo: RwSignal<String>, promo_ok: RwSignal<bool>, order_id: RwSignal<Option<String>>, order_total: RwSignal<i64>, config: RwSignal<AppConfig>, base: RwSignal<String>, nonce: RwSignal<String>, subtotal: ReadSignal<i64>, discount: ReadSignal<i64>, tax: ReadSignal<i64>, grand: ReadSignal<i64>) -> Element {
  render! {
    View(accessibility: Accessibility::new().identifier("drawer-cart"),
      style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xffffff), padding: px(16), gap: px(8))) {
      View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center)) {
        Text(value: "Your Cart", style: css!(color: Color::hex(0x0f172a), font_size: px(18), font_weight: FontWeight::Bold))
        View(on_tap: move |_| cart_open.set(false), style: css!(background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: (px(6), px(10)))) {
          Text(value: "Close", style: css!(color: Color::hex(0x0f172a), font_size: px(12)))
        }
      }
      ForEach(each: move || cart.get(), key: |l: &CartLine| l.id.clone(), children: move |l: ReadSignal<CartLine>| {
        let line = l.get(); let lid = line.id.clone(); let lt = line.title.clone(); let lp = fmt_price(line.price_cents); let lq = line.qty;
        let a = lid.clone(); let b = lid.clone(); let c = lid.clone();
        render! {
          View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, background_color: Color::hex(0xf8fafc), border_radius: px(8), padding: px(8))) {
            Text(value: format!("{} × {} — {}", lt, lq, lp), style: css!(color: Color::hex(0x0f172a), font_size: px(12)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
              View(on_tap: move |_| { let mut v=cart.get(); if let Some(x)=v.iter_mut().find(|x|x.id==a){x.qty=(x.qty-1).max(0);} v.retain(|x|x.qty>0); cart.set(v); }, style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(6), padding: (px(4), px(8)))) { Text(value: "−", style: css!(color: Color::hex(0x0f172a), font_size: px(13))) }
              View(on_tap: move |_| { let mut v=cart.get(); if let Some(x)=v.iter_mut().find(|x|x.id==b){x.qty+=1;} cart.set(v); }, style: css!(background_color: Color::hex(0xe2e8f0), border_radius: px(6), padding: (px(4), px(8)))) { Text(value: "+", style: css!(color: Color::hex(0x0f172a), font_size: px(13))) }
              View(on_tap: move |_| { let mut v=cart.get(); v.retain(|x|x.id!=c); cart.set(v); }, style: css!(background_color: Color::hex(0xfee2e2), border_radius: px(6), padding: (px(4), px(8)))) { Text(value: "Remove", style: css!(color: Color::hex(0xb91c1c), font_size: px(11))) }
            }
          }
        }
      })
      View(accessibility: Accessibility::new().identifier("input-promo"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, background_color: Color::hex(0xf1f5f9), border_radius: px(8), padding: px(10))) {
        Text(value: computed(move || if promo.get().is_empty() {"Promo code (WINTER15)".to_string()} else {promo.get()}), style: css!(color: Color::hex(0x64748b), font_size: px(13)))
      }
      View(accessibility: Accessibility::new().identifier("btn-apply-promo"),
        on_tap: move |_| {
          #[cfg(target_arch="wasm32")]
          { let p: String = js_sys::eval("window.__PROMO||''").ok().and_then(|v|v.as_string()).unwrap_or_default(); if !p.trim().is_empty() { promo.set(p.trim().to_string()); } }
          promo_ok.set(promo.get().trim().to_uppercase() == config.get().discount_code.to_uppercase());
        },
        style: css!(background_color: Color::hex(0x0f172a), border_radius: px(8), padding: px(10), align_items: AlignItems::Center)) {
        Text(value: computed(move || if promo_ok.get() {"Applied ✓".to_string()} else {"Apply".to_string()}), style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
      }
      Text(value: computed(move || format!("Subtotal: {}", fmt_price(subtotal.get()))), style: css!(color: Color::hex(0x334155), font_size: px(13)))
      Text(value: computed(move || format!("Discount: -{}", fmt_price(discount.get()))), style: css!(color: Color::hex(0x15803d), font_size: px(13)))
      Text(value: computed(move || format!("Tax: {}", fmt_price(tax.get()))), style: css!(color: Color::hex(0x334155), font_size: px(13)))
      Text(value: computed(move || fmt_price(grand.get())), accessibility: Accessibility::new().identifier("cart-total"), style: css!(color: Color::hex(0x0f172a), font_size: px(20), font_weight: FontWeight::Bold))
      View(accessibility: Accessibility::new().identifier("btn-checkout"),
        on_tap: move |_| {
          let lines: Vec<serde_json::Value> = cart.get().iter().map(|l| serde_json::json!({"productId": l.id, "quantity": l.qty})).collect();
          let body = serde_json::json!({"items": lines, "promoCode": if promo_ok.get() {promo.get()} else {String::new()}}).to_string();
          let b = base.get(); let n = nonce.get();
          #[cfg(target_arch="wasm32")]
          api_post("/api/v1/evercart/checkout".to_string(), b, n, body, move |resp| {
            if let Some(t)=resp { if let Ok(o)=serde_json::from_str::<CheckoutResp>(&t) { order_id.set(Some(o.order_id)); order_total.set(o.total_cents); return; }
              if let Ok(v)=serde_json::from_str::<serde_json::Value>(&t) { if let Some(oid)=v.get("orderId").and_then(|x|x.as_str()) { order_id.set(Some(oid.to_string())); } } }
          });
          #[cfg(not(target_arch="wasm32"))]
          { let disp=runtime_dispatcher(); std::thread::spawn(move || {
            let resp=ureq::post(&format!("{b}/api/v1/evercart/checkout")).set("X-AppBench-Run-Nonce",&n).set("Content-Type","application/json").send_string(&body).ok().and_then(|r|r.into_string().ok());
            disp.dispatch(move || { if let Some(t)=resp { if let Ok(o)=serde_json::from_str::<CheckoutResp>(&t){order_id.set(Some(o.order_id)); order_total.set(o.total_cents);} } });
          });}
        },
        style: css!(background_color: Color::hex(0x16a34a), border_radius: px(10), padding: px(14), align_items: AlignItems::Center)) {
        Text(value: "Checkout", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
      }
      Show(when: move || order_id.get().is_some()) {
        Text(value: computed(move || format!("Order {}", order_id.get().unwrap_or_default())), accessibility: Accessibility::new().identifier("order-confirmation-id"), style: css!(color: Color::hex(0x0f172a), font_size: px(14), font_weight: FontWeight::Bold))
      }
    }
  }
}
