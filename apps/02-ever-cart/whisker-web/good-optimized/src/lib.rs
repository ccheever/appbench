//! EverCart — AppBench app #2 (Whisker 0.19.3, web-first). Tier 3 optimized.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::sync::OnceLock;

use serde::Deserialize;
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;

// ───────────── Models ─────────────

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Hero { pub title: String, pub subtitle: String, pub image_url: String, pub svg_url: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub season_id: String,
    pub tax_rate: f64,
    pub discount_code: String,
    pub discount_pct: f64,
    pub categories: Vec<String>,
    pub hero_banner: Hero,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct Spec { pub label: String, pub value: String }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Product {
    pub id: String,
    pub sku: String,
    pub title: String,
    pub brand: String,
    pub category: String,
    pub price_cents: i64,
    pub rating: f64,
    pub review_count: u32,
    pub in_stock: bool,
    pub badge: Option<String>,
    pub summary: String,
    pub description: String,
    pub specs: Vec<Spec>,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Page { pub total: u32, pub has_more: bool, pub items: Vec<Product> }

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Order { pub order_id: String, pub promo_applied: bool, pub total_cents: i64 }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Line { pub product: Product, pub qty: u32 }

const SORTS: [(&str, &str); 4] = [
    ("featured", "Featured"),
    ("price_asc", "Price: Low→High"),
    ("price_desc", "Price: High→Low"),
    ("rating", "Rating"),
];
const DEFAULT_CATS: [&str; 7] = ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];

#[derive(Clone, Copy)]
struct St {
    config: RwSignal<Option<Config>>,
    products: RwSignal<Vec<Product>>,
    total: RwSignal<u32>,
    has_more: RwSignal<bool>,
    loading: RwSignal<bool>,
    generation: RwSignal<u32>,
    error: RwSignal<String>,
    category: RwSignal<String>,
    query: RwSignal<String>,
    sort: RwSignal<usize>,
    pdp: RwSignal<Option<Product>>,
    pdp_img: RwSignal<usize>,
    qty: RwSignal<u32>,
    cart: RwSignal<Vec<Line>>,
    cart_open: RwSignal<bool>,
    promo_input: RwSignal<String>,
    promo_applied: RwSignal<bool>,
    promo_msg: RwSignal<String>,
    order: RwSignal<Option<Order>>,
    checking_out: RwSignal<bool>,
}

thread_local! {
    static STATE: Cell<Option<St>> = const { Cell::new(None) };
    static INTERN: RefCell<HashMap<String, &'static str>> = RefCell::new(HashMap::new());
    static LAST_ADD: Cell<f64> = const { Cell::new(-1.0e9) };
}

fn st() -> St { STATE.with(|s| s.get()).expect("app state") }

fn intern(s: String) -> &'static str {
    INTERN.with(|m| {
        let mut m = m.borrow_mut();
        if let Some(v) = m.get(&s) { return *v; }
        let v: &'static str = Box::leak(s.clone().into_boxed_str());
        m.insert(s, v);
        v
    })
}

// ───────────── Helpers ─────────────

static ENV: OnceLock<(String, String)> = OnceLock::new();
fn env() -> (String, String) { ENV.get_or_init(read_env).clone() }

#[cfg(target_arch = "wasm32")]
fn read_env() -> (String, String) {
    let search = web_sys::window().and_then(|w| w.location().search().ok()).unwrap_or_default();
    let (mut base, mut nonce) = (None, None);
    for kv in search.trim_start_matches('?').split('&') {
        let (k, v) = kv.split_once('=').unwrap_or((kv, ""));
        let v: String = js_sys::decode_uri_component(v).map(|s| s.into()).unwrap_or_else(|_| v.to_string());
        match k { "fixtureBaseUrl" => base = Some(v), "runNonce" => nonce = Some(v), _ => {} }
    }
    let base = base.filter(|b| !b.is_empty()).unwrap_or_else(|| "http://127.0.0.1:4747".into());
    (base.trim_end_matches('/').to_string(), nonce.filter(|n| !n.is_empty()).unwrap_or_else(|| "dev-local".into()))
}

#[cfg(not(target_arch = "wasm32"))]
fn read_env() -> (String, String) {
    let base = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
    let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
    (base.trim_end_matches('/').to_string(), nonce)
}

#[cfg(target_arch = "wasm32")]
fn now_ms() -> f64 { js_sys::Date::now() }
#[cfg(not(target_arch = "wasm32"))]
fn now_ms() -> f64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

#[cfg(target_arch = "wasm32")]
fn http(method: &'static str, path: String, body: Option<String>, cb: impl FnOnce(Option<String>) + 'static) {
    use wasm_bindgen::{JsCast, JsValue};
    use wasm_bindgen_futures::JsFuture;
    let (base, nonce) = env();
    wasm_bindgen_futures::spawn_local(async move {
        let res: Option<String> = async {
            let opts = web_sys::RequestInit::new();
            opts.set_method(method);
            opts.set_mode(web_sys::RequestMode::Cors);
            let h = web_sys::Headers::new().ok()?;
            h.set("X-AppBench-Run-Nonce", &nonce).ok()?;
            if let Some(b) = &body {
                h.set("Content-Type", "application/json").ok()?;
                opts.set_body(&JsValue::from_str(b));
            }
            opts.set_headers(&h);
            let req = web_sys::Request::new_with_str_and_init(&format!("{base}{path}"), &opts).ok()?;
            let resp: web_sys::Response =
                JsFuture::from(web_sys::window()?.fetch_with_request(&req)).await.ok()?.dyn_into().ok()?;
            if !resp.ok() { return None; }
            JsFuture::from(resp.text().ok()?).await.ok()?.as_string()
        }
        .await;
        cb(res);
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn http(method: &'static str, path: String, body: Option<String>, cb: impl FnOnce(Option<String>) + Send + 'static) {
    let (base, nonce) = env();
    let disp = runtime_dispatcher();
    std::thread::spawn(move || {
        let req = ureq::request(method, &format!("{base}{path}")).set("X-AppBench-Run-Nonce", &nonce);
        let r = match body {
            Some(b) => req.set("Content-Type", "application/json").send_string(&b),
            None => req.call(),
        };
        let out = r.ok().and_then(|r| r.into_string().ok());
        disp.dispatch(move || cb(out));
    });
}

#[cfg(target_arch = "wasm32")]
fn js(code: &str) { let _ = js_sys::eval(code); }
#[cfg(not(target_arch = "wasm32"))]
fn js(_code: &str) {}

#[cfg(target_arch = "wasm32")]
fn dom_promo() -> Option<String> {
    js_sys::eval("(document.querySelector('input[data-testid=\"input-promo\"]')||{}).value")
        .ok()
        .and_then(|v| v.as_string())
}
#[cfg(not(target_arch = "wasm32"))]
fn dom_promo() -> Option<String> { None }

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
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

fn totals() -> (i64, i64, i64, i64) {
    let s = st();
    let sub: i64 = s.cart.get().iter().map(|l| l.product.price_cents * l.qty as i64).sum();
    let cfg = s.config.get().unwrap_or_default();
    let disc = if s.promo_applied.get() { (sub as f64 * cfg.discount_pct / 100.0).round() as i64 } else { 0 };
    let tax = ((sub - disc) as f64 * cfg.tax_rate).round() as i64;
    (sub, disc, tax, sub - disc + tax)
}

fn cart_count() -> u32 { st().cart.get().iter().map(|l| l.qty).sum() }

fn img_id(path: String) -> &'static str { intern(format!("img:{path}")) }

// ───────────── Actions ─────────────

fn load_page(reset: bool) {
    let s = st();
    if reset {
        s.generation.set(s.generation.get() + 1);
        s.products.set(vec![]);
        s.has_more.set(true);
        s.loading.set(false);
        s.error.set(String::new());
    }
    if s.loading.get() || !s.has_more.get() { return; }
    s.loading.set(true);
    let generation = s.generation.get();
    let offset = s.products.with(|p| p.len());
    let mut url = format!("/api/v1/evercart/products?offset={offset}&limit=40&sort={}", SORTS[s.sort.get()].0);
    let cat = s.category.get();
    if cat != "All" { url += &format!("&category={}", enc(&cat)); }
    let q = s.query.get();
    if !q.trim().is_empty() { url += &format!("&q={}", enc(q.trim())); }
    http("GET", url, None, move |body| {
        let s = st();
        if s.generation.get() != generation { return; }
        s.loading.set(false);
        match body.and_then(|b| serde_json::from_str::<Page>(&b).ok()) {
            Some(p) => {
                let mut cur = s.products.get();
                let got = p.items.len();
                for it in p.items {
                    if !cur.iter().any(|c| c.id == it.id) { cur.push(it); }
                }
                s.has_more.set(p.has_more && got > 0 && cur.len() < p.total as usize);
                s.total.set(p.total);
                s.products.set(cur);
            }
            None => {
                s.has_more.set(false);
                s.error.set("Couldn't load products. Check your connection.".into());
            }
        }
    });
}

fn reload() {
    load_page(true);
    js("window.__ecTop&&window.__ecTop()");
}

fn open_pdp(p: Product) {
    let s = st();
    let id = p.id.clone();
    s.pdp_img.set(0);
    s.qty.set(1);
    s.pdp.set(Some(p));
    http("GET", format!("/api/v1/evercart/products/{}", enc(&id)), None, move |b| {
        let s = st();
        if let Some(full) = b.and_then(|b| serde_json::from_str::<Product>(&b).ok()) {
            if s.pdp.with(|c| c.as_ref().map(|c| c.id == full.id).unwrap_or(false)) { s.pdp.set(Some(full)); }
        }
    });
}

fn add_to_cart(p: Product, q: u32) {
    let s = st();
    let mut c = s.cart.get();
    match c.iter_mut().find(|l| l.product.id == p.id) {
        Some(l) => l.qty = (l.qty + q).min(99),
        None => c.push(Line { product: p, qty: q }),
    }
    s.cart.set(c);
    s.order.set(None);
}

fn change_qty(id: &str, delta: i32) {
    let s = st();
    let mut c = s.cart.get();
    for l in c.iter_mut().filter(|l| l.product.id == id) {
        l.qty = (l.qty as i32 + delta).clamp(0, 99) as u32;
    }
    c.retain(|l| l.qty > 0);
    s.cart.set(c);
}

fn apply_promo() {
    let s = st();
    if let Some(v) = dom_promo() { s.promo_input.set(v); }
    let code = s.promo_input.get().trim().to_uppercase();
    let cfg = s.config.get().unwrap_or_default();
    if !code.is_empty() && code == cfg.discount_code.to_uppercase() {
        s.promo_applied.set(true);
        s.promo_msg.set(format!("✓ {} applied — {}% off", cfg.discount_code, cfg.discount_pct));
    } else {
        s.promo_applied.set(false);
        s.promo_msg.set("Invalid promo code".into());
    }
}

fn checkout() {
    let s = st();
    let cart = s.cart.get();
    if cart.is_empty() || s.checking_out.get() { return; }
    s.checking_out.set(true);
    let items: Vec<_> = cart.iter().map(|l| serde_json::json!({ "productId": l.product.id, "quantity": l.qty })).collect();
    let mut body = serde_json::json!({ "items": items });
    if s.promo_applied.get() {
        body["promoCode"] = serde_json::json!(s.config.get().unwrap_or_default().discount_code);
    }
    http("POST", "/api/v1/evercart/checkout".into(), Some(body.to_string()), move |b| {
        let s = st();
        s.checking_out.set(false);
        match b.and_then(|b| serde_json::from_str::<Order>(&b).ok()).filter(|o| !o.order_id.is_empty()) {
            Some(o) => {
                s.order.set(Some(o));
                s.cart.set(vec![]);
                s.promo_applied.set(false);
                s.promo_msg.set(String::new());
            }
            None => s.promo_msg.set("Checkout failed — please try again.".into()),
        }
    });
}

// ───────────── Web bridge: text inputs, images, infinite scroll, a11y ─────────────

#[cfg(not(target_arch = "wasm32"))]
fn install_bridge() {}

#[cfg(target_arch = "wasm32")]
fn install_bridge() {
    use wasm_bindgen::prelude::*;
    let g: JsValue = js_sys::global().into();
    let set = |name: &str, f: &JsValue| { let _ = js_sys::Reflect::set(&g, &JsValue::from_str(name), f); };
    let search = Closure::<dyn FnMut(String)>::new(move |q: String| {
        let s = st();
        if q != s.query.get() { s.query.set(q); reload(); }
    });
    set("__ecSearch", search.as_ref());
    search.forget();
    let promo = Closure::<dyn FnMut(String)>::new(move |v: String| st().promo_input.set(v));
    set("__ecPromo", promo.as_ref());
    promo.forget();
    let more = Closure::<dyn FnMut()>::new(move || {
        let s = st();
        if !s.loading.get() && s.has_more.get() && s.products.with(|p| !p.is_empty()) && s.pdp.with(|p| p.is_none()) {
            load_page(false);
        }
    });
    set("__ecLoadMore", more.as_ref());
    more.forget();
    let (base, nonce) = env();
    js(&format!(
        "window.__ecBase={};window.__ecNonce={};",
        serde_json::to_string(&base).unwrap_or_default(),
        serde_json::to_string(&nonce).unwrap_or_default()
    ));
    js(BRIDGE_JS);
}

#[cfg(target_arch = "wasm32")]
const BRIDGE_JS: &str = r##"(function(){
if(window.__ecInit)return;window.__ecInit=1;
var A='data-whisker-accessibility-id',W=window,D=document;
try{var l=D.createElement('link');l.rel='preconnect';l.href=W.__ecBase;l.crossOrigin='anonymous';D.head.appendChild(l);}catch(e){}
var CSS='html,body{margin:0;height:100%}body{font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f1f5f9;-webkit-font-smoothing:antialiased}'
+'[~="screen-storefront"]{height:100vh;overflow-y:auto;box-sizing:border-box;overscroll-behavior:contain}'
+'[~="top-bar"]{position:sticky;top:0;z-index:20;box-shadow:0 1px 0 #e2e8f0}'
+'[~="hero-banner"]{background:linear-gradient(135deg,#1e3a8a,#7c3aed)!important}'
+'[~="hero-season"],[~="card-brand"]{letter-spacing:1px}'
+'[~="screen-pdp"]{position:fixed;inset:0;z-index:40;overflow-y:auto}'
+'[~="cart-overlay"]{position:fixed;inset:0;z-index:60}'
+'[~="drawer-cart"]{overflow-y:auto;height:100vh;box-sizing:border-box;box-shadow:-16px 0 48px rgba(15,23,42,.28)}'
+'[~="product-grid"]{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}'
+'@media(min-width:900px){[~="product-grid"]{grid-template-columns:repeat(3,minmax(0,1fr))}[~="pdp-body"]{flex-direction:row!important;align-items:flex-start!important}[~="pdp-gallery"],[~="pdp-info"]{flex:1 1 0;min-width:0}}'
+'@media(min-width:1200px){[~="product-grid"]{grid-template-columns:repeat(4,minmax(0,1fr))}}'
+'[~^="img:"]{aspect-ratio:1/1;width:100%;overflow:hidden;background:linear-gradient(135deg,#e2e8f0,#f8fafc);border-radius:12px;flex-shrink:0}'
+'[~="hero-img"]{width:180px;flex-shrink:0}[~="line-thumb"]{width:64px;flex-shrink:0}[~^="pdp-thumb-"]{width:76px}'
+'.ec-img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .25s}.ec-img.ec-ok{opacity:1}'
+'[~^="product-card-"]{min-width:0;cursor:pointer;content-visibility:auto;contain-intrinsic-size:auto 380px;box-shadow:0 1px 3px rgba(15,23,42,.08);transition:transform .15s,box-shadow .15s}'
+'[~^="product-card-"]:hover{transform:translateY(-2px);box-shadow:0 10px 28px rgba(15,23,42,.14)}'
+'[~="card-title"]{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.6em}'
+'[~="card-badge"]{align-self:flex-start}[~="pdp-desc"]{line-height:1.6}[~="pdp-qty-value"]{min-width:28px;text-align:center}'
+'[~="chip-row"]{overflow-x:auto;flex-wrap:nowrap;scrollbar-width:none}[~^="cat-chip-"]{flex-shrink:0;border:1px solid #e2e8f0}'
+'[~="search-slot"],[~="promo-slot"]{flex:1 1 auto;min-width:0}[~="grid-sentinel"]{height:1px}'
+'[role=button]{cursor:pointer;user-select:none}[role=button]:focus-visible{outline:3px solid #60a5fa;outline-offset:2px}'
+'.ec-input{width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;background:#fff;color:#0f172a;outline:none}'
+'.ec-input:focus{border-color:#2563eb;box-shadow:0 0 0 3px rgba(37,99,235,.2)}'
+'@media(max-width:600px){[~="cart-backdrop"]{display:none!important}[~="drawer-cart"]{width:100%!important}[~="hero-img"]{display:none}}'
+'html.ec-dark{filter:invert(1) hue-rotate(180deg);background:#000}html.ec-dark img{filter:invert(1) hue-rotate(180deg)}';
var s=D.createElement('style');s.textContent=CSS.replace(/~/g,A);D.head.appendChild(s);
try{if(localStorage.getItem('ec-theme')==='dark')D.documentElement.classList.add('ec-dark');}catch(e){}
W.__ecTheme=function(){var d=D.documentElement.classList.toggle('ec-dark');try{localStorage.setItem('ec-theme',d?'dark':'light');}catch(e){}};
function q(id){return D.querySelector('['+A+'="'+id+'"]');}
function sc(){return q('screen-storefront');}
W.__ecTop=function(){var e=sc();if(e)e.scrollTop=0;};
function mkInput(slot,id,ph,fn,key,delay){var w=q(slot);if(!w||w.__ecIn)return;w.__ecIn=1;var i=D.createElement('input');i.type='text';i.placeholder=ph;i.className='ec-input';i.setAttribute('data-testid',id);i.setAttribute(A,id);i.setAttribute('aria-label',ph);i.value=W[key]||'';w.appendChild(i);var t;
i.addEventListener('input',function(){W[key]=i.value;clearTimeout(t);if(delay){t=setTimeout(function(){W[fn](i.value)},delay);}else W[fn](i.value);});
if(id==='input-promo')i.addEventListener('keydown',function(e){if(e.key==='Enter'){W.__ecPromo(i.value);var b=q('btn-apply-promo');if(b)b.click();}});}
var BTN=/^(btn-|cat-chip-|pdp-thumb-|pdp-qty-(inc|dec)|select-sort|line-(inc|dec|remove))/;
var io=('IntersectionObserver' in W)?new IntersectionObserver(function(es){for(var k=0;k<es.length;k++)if(es[k].isIntersecting&&W.__ecLoadMore)W.__ecLoadMore();},{rootMargin:'0px 0px 1600px 0px'}):null;
var lastN=-1,sent=null;
function tick(){
mkInput('search-slot','input-search','Search products, brands…','__ecSearch','__ecQ',300);
mkInput('promo-slot','input-promo','Promo code','__ecPromo','__ecP',0);
var news=[],vh=W.innerHeight||800;
D.querySelectorAll('['+A+'^="img:"]').forEach(function(e){var p=e.getAttribute(A).slice(4);if(e.__ecSrc!==p)news.push([e,p]);});
var tops=news.map(function(x){return x[0].getBoundingClientRect().top;});
news.forEach(function(x,k){var e=x[0],p=x[1];e.__ecSrc=p;while(e.firstChild)e.removeChild(e.firstChild);var im=new Image();var near=tops[k]<vh*1.25;im.loading=near?'eager':'lazy';if(near)try{im.fetchPriority='high';}catch(_){}im.decoding='async';im.alt='';im.className='ec-img';im.onload=function(){im.classList.add('ec-ok')};im.src=W.__ecBase+p+(p.indexOf('?')<0?'?':'&')+'nonce='+encodeURIComponent(W.__ecNonce);e.appendChild(im);});
D.querySelectorAll('['+A+']:not([data-testid])').forEach(function(e){var id=e.getAttribute(A);e.setAttribute('data-testid',id);if(BTN.test(id)){e.setAttribute('role','button');e.tabIndex=0;}
if(id==='drawer-cart'){e.setAttribute('role','dialog');e.setAttribute('aria-modal','true');e.setAttribute('aria-label','Shopping cart');}
if(id==='product-grid')e.setAttribute('role','list');if(id.indexOf('product-card-')===0){e.setAttribute('role','listitem');e.tabIndex=0;}if(id==='cart-badge')e.setAttribute('aria-live','polite');});
var g=q('product-grid'),n=g?g.childElementCount:0,se=q('grid-sentinel');
if(io&&se&&(n!==lastN||se!==sent)){if(sent)io.unobserve(sent);io.observe(se);sent=se;}lastN=n;}
function check(){var e=sc();if(!e)return;if(e.scrollHeight-e.scrollTop-e.clientHeight<1600&&W.__ecLoadMore)W.__ecLoadMore();}
var pend=0;new MutationObserver(function(){if(!pend){pend=1;requestAnimationFrame(function(){pend=0;tick();});}}).observe(D.body,{childList:true,subtree:true});
var sp=0;D.addEventListener('scroll',function(){if(!sp){sp=1;requestAnimationFrame(function(){sp=0;check();});}},{capture:true,passive:true});
D.addEventListener('keydown',function(e){var t=e.target;if((e.key==='Enter'||e.key===' ')&&t&&t.getAttribute&&(t.getAttribute('role')==='button'||t.getAttribute('role')==='listitem')){e.preventDefault();t.click();}});
tick();})();"##;

// ───────────── UI ─────────────

const INK: u32 = 0x0f172a;
const MUTED: u32 = 0x64748b;
const BRAND: u32 = 0x2563eb;

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let s = St {
        config: signal(None),
        products: signal(Vec::new()),
        total: signal(0u32),
        has_more: signal(true),
        loading: signal(false),
        generation: signal(0u32),
        error: signal(String::new()),
        category: signal("All".to_string()),
        query: signal(String::new()),
        sort: signal(0usize),
        pdp: signal(None),
        pdp_img: signal(0usize),
        qty: signal(1u32),
        cart: signal(Vec::new()),
        cart_open: signal(false),
        promo_input: signal(String::new()),
        promo_applied: signal(false),
        promo_msg: signal(String::new()),
        order: signal(None),
        checking_out: signal(false),
    };
    STATE.with(|c| c.set(Some(s)));
    on_mount(move || {
        http("GET", "/api/v1/evercart/config".into(), None, move |b| {
            if let Some(c) = b.and_then(|b| serde_json::from_str::<Config>(&b).ok()) {
                st().config.set(Some(c));
            }
        });
        load_page(true);
        install_bridge();
    });
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf1f5f9)),
             accessibility: Accessibility::new().identifier("app-root")) {
            Storefront
            Show(when: move || s.pdp.with(|p| p.is_some())) { ScreenPdp }
            Show(when: move || s.cart_open.get()) { CartDrawer }
        }
    }
}

#[component]
fn storefront() -> Element {
    let s = st();
    let hero = move || s.config.with(|c| c.as_ref().map(|c| c.hero_banner.clone()).unwrap_or_default());
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xf1f5f9)),
             accessibility: Accessibility::new().identifier("screen-storefront")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12), padding: (px(12), px(20)), background_color: Color::hex(0xffffff)),
                 accessibility: Accessibility::new().identifier("top-bar")) {
                Text(value: "EverCart", style: css!(color: Color::hex(BRAND), font_size: px(22), font_weight: FontWeight::Numeric(800)))
                View(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("search-slot")) {}
                View(style: css!(padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(0xeef2ff)),
                     accessibility: Accessibility::new().identifier("select-sort"),
                     on_tap: move |_| { s.sort.set((s.sort.get() + 1) % SORTS.len()); reload(); }) {
                    Text(value: computed(move || format!("⇅ {}", SORTS[s.sort.get()].1)), style: css!(color: Color::hex(0x3730a3), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                }
                View(style: css!(padding: (px(10), px(12)), border_radius: px(10), background_color: Color::hex(0xf1f5f9)),
                     accessibility: Accessibility::new().identifier("btn-theme"),
                     on_tap: move |_| js("window.__ecTheme&&window.__ecTheme()")) {
                    Text(value: "◐", style: css!(color: Color::hex(INK), font_size: px(16)))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(8), padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(INK)),
                     accessibility: Accessibility::new().identifier("btn-open-cart"),
                     on_tap: move |_| s.cart_open.set(true)) {
                    Text(value: "🛒 Cart", style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                    View(style: css!(background_color: Color::hex(0xfbbf24), border_radius: px(999), padding: (px(2), px(8)))) {
                        Text(value: computed(move || cart_count().to_string()),
                             accessibility: Accessibility::new().identifier("cart-badge"),
                             style: css!(color: Color::hex(INK), font_size: px(12), font_weight: FontWeight::Bold))
                    }
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16), padding: px(20))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween, gap: px(20), padding: px(24), border_radius: px(20), background_color: Color::hex(0x1e3a8a)),
                     accessibility: Accessibility::new().identifier("hero-banner")) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), flex_grow: 1.0)) {
                        Text(value: computed(move || s.config.with(|c| c.as_ref().map(|c| format!("SEASON {}", c.season_id)).unwrap_or_default())),
                             accessibility: Accessibility::new().identifier("hero-season"),
                             style: css!(color: Color::rgba(255, 255, 255, 0.7), font_size: px(12), font_weight: FontWeight::Bold))
                        Text(value: computed(move || hero().title), style: css!(color: Color::hex(0xffffff), font_size: px(28), font_weight: FontWeight::Numeric(800)))
                        Text(value: computed(move || hero().subtitle), style: css!(color: Color::rgba(255, 255, 255, 0.88), font_size: px(15)))
                        Text(value: computed(move || s.config.with(|c| c.as_ref().map(|c| format!("Use code {} for {}% off", c.discount_code, c.discount_pct)).unwrap_or_default())), style: css!(color: Color::hex(0xfde68a), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    }
                    Show(when: move || s.config.with(|c| c.is_some())) { HeroImg }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8)), accessibility: Accessibility::new().identifier("chip-row")) {
                    ForEach(
                        each: move || {
                            let mut v: Vec<String> = s.config.with(|c| c.as_ref().map(|c| c.categories.clone()).unwrap_or_default());
                            if v.is_empty() { v = DEFAULT_CATS.iter().map(|c| c.to_string()).collect(); }
                            let mut out: Vec<String> = Vec::new();
                            for c in v { if !out.iter().any(|o| o.eq_ignore_ascii_case(&c)) { out.push(c); } }
                            out
                        },
                        key: |c: &String| c.to_lowercase(),
                        children: move |c: ReadSignal<String>| render! { Chip(name: intern(c.get())) }
                    )
                }
                Text(value: computed(move || {
                    let n = s.products.with(|p| p.len());
                    let err = s.error.get();
                    if !err.is_empty() { err } else if n == 0 && s.loading.get() { "Loading products…".to_string() } else { format!("Showing {n} of {} products", s.total.get()) }
                }), style: css!(color: Color::hex(MUTED), font_size: px(13)))
                View(accessibility: Accessibility::new().identifier("product-grid")) {
                    ForEach(
                        each: move || s.products.get(),
                        key: |p: &Product| p.id.clone(),
                        children: move |p: ReadSignal<Product>| render! { Card(p: p) }
                    )
                }
                View(accessibility: Accessibility::new().identifier("grid-sentinel")) {}
                Show(when: move || s.loading.get() && s.products.with(|p| !p.is_empty())) {
                    Text(value: "Loading more…", style: css!(color: Color::hex(MUTED), font_size: px(14)))
                }
                Show(when: move || !s.has_more.get() && s.products.with(|p| !p.is_empty())) {
                    Text(value: "You've reached the end of the catalog.", style: css!(color: Color::hex(MUTED), font_size: px(13)))
                }
            }
        }
    }
}

#[component]
fn hero_img() -> Element {
    let url = st().config.with(|c| c.as_ref().map(|c| c.hero_banner.image_url.clone()).unwrap_or_default());
    let url = if url.is_empty() { "/assets/product/prod_0001/main.bmp".to_string() } else { url };
    let sep = if url.contains('?') { "&" } else { "?" };
    let img = img_id(format!("{url}{sep}size=512"));
    render! {
        View(accessibility: Accessibility::new().identifier("hero-img")) {
            View(accessibility: Accessibility::new().identifier(img)) {}
        }
    }
}

#[component]
fn chip(name: &'static str) -> Element {
    let s = st();
    let id = intern(format!("cat-chip-{}", name.to_lowercase()));
    render! {
        View(style: css!(padding: (px(8), px(16)), border_radius: px(999), background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier(id),
             on_tap: move |_| { if s.category.get() != name { s.category.set(name.to_string()); reload(); } }) {
            Show(when: move || s.category.with(|c| c == name)) {
                Text(value: name, style: css!(color: Color::hex(BRAND), font_size: px(14), font_weight: FontWeight::Bold))
            }
            Show(when: move || s.category.with(|c| c != name)) {
                Text(value: name, style: css!(color: Color::hex(0x334155), font_size: px(14), font_weight: FontWeight::Numeric(500)))
            }
        }
    }
}

#[component]
fn card(p: ReadSignal<Product>) -> Element {
    let x = p.get();
    let id = x.id.clone();
    let card_id = intern(format!("product-card-{id}"));
    let open_id = intern(format!("card-open-{id}"));
    let add_id = intern(format!("btn-quick-add-{id}"));
    let img = img_id(format!("/assets/product/{id}/main.bmp?size=256"));
    let has_badge = x.badge.as_ref().map(|b| !b.is_empty()).unwrap_or(false);
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), padding: px(12), border_radius: px(16), background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier(card_id),
             on_tap: move |_| { if now_ms() - LAST_ADD.with(|c| c.get()) > 400.0 { open_pdp(p.get()); } }) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6)),
                 accessibility: Accessibility::new().identifier(open_id)) {
                View(accessibility: Accessibility::new().identifier(img)) {}
                Show(when: move || has_badge) {
                    View(style: css!(display: Display::Flex, background_color: Color::hex(0xfef3c7), border_radius: px(6), padding: (px(2), px(8))),
                         accessibility: Accessibility::new().identifier("card-badge")) {
                        Text(value: computed(move || p.with(|x| x.badge.clone().unwrap_or_default().to_uppercase())),
                             style: css!(color: Color::hex(0x92400e), font_size: px(11), font_weight: FontWeight::Bold))
                    }
                }
                Text(value: computed(move || p.with(|x| x.brand.to_uppercase())), accessibility: Accessibility::new().identifier("card-brand"),
                     style: css!(color: Color::hex(MUTED), font_size: px(11), font_weight: FontWeight::Bold))
                Text(value: computed(move || p.with(|x| x.title.clone())), accessibility: Accessibility::new().identifier("card-title"),
                     style: css!(color: Color::hex(INK), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                Text(value: computed(move || p.with(|x| format!("★ {:.1}  ({})", x.rating, x.review_count))), style: css!(color: Color::hex(0xb45309), font_size: px(13)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween)) {
                Text(value: computed(move || p.with(|x| money(x.price_cents))), style: css!(color: Color::hex(INK), font_size: px(18), font_weight: FontWeight::Numeric(800)))
                View(style: css!(padding: (px(7), px(14)), border_radius: px(8), background_color: Color::hex(BRAND)),
                     accessibility: Accessibility::new().identifier(add_id),
                     on_tap: move |_| { LAST_ADD.with(|c| c.set(now_ms())); add_to_cart(p.get(), 1); }) {
                    Text(value: "Add", style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
                }
            }
        }
    }
}

#[component]
fn screen_pdp() -> Element {
    let s = st();
    let id = s.pdp.with(|p| p.as_ref().map(|p| p.id.clone()).unwrap_or_default());
    let u0 = format!("/assets/product/{id}/main.bmp?size=512");
    let u1 = format!("/assets/product/{id}/angle-2.bmp?size=512");
    let u2 = format!("/assets/product/{id}/angle-3.bmp?size=512");
    let (m0, m1, m2) = (img_id(u0.clone()), img_id(u1.clone()), img_id(u2.clone()));
    let (t0, t1, t2) = (intern(u0), intern(u1), intern(u2));
    let pd = move || s.pdp.get().unwrap_or_default();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16), padding: px(20), background_color: Color::hex(0xffffff)),
             accessibility: Accessibility::new().identifier("screen-pdp")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween)) {
                View(style: css!(padding: (px(10), px(16)), border_radius: px(10), background_color: Color::hex(0xf1f5f9)),
                     accessibility: Accessibility::new().identifier("btn-pdp-back"), on_tap: move |_| s.pdp.set(None)) {
                    Text(value: "← Back", style: css!(color: Color::hex(INK), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                }
                View(style: css!(padding: (px(10), px(16)), border_radius: px(10), background_color: Color::hex(INK)),
                     accessibility: Accessibility::new().identifier("btn-pdp-open-cart"), on_tap: move |_| s.cart_open.set(true)) {
                    Text(value: computed(move || format!("🛒 {}", cart_count())), style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Bold))
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(24)), accessibility: Accessibility::new().identifier("pdp-body")) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12)), accessibility: Accessibility::new().identifier("pdp-gallery")) {
                    Show(when: move || s.pdp_img.get() == 0) { View(accessibility: Accessibility::new().identifier(m0)) {} }
                    Show(when: move || s.pdp_img.get() == 1) { View(accessibility: Accessibility::new().identifier(m1)) {} }
                    Show(when: move || s.pdp_img.get() == 2) { View(accessibility: Accessibility::new().identifier(m2)) {} }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(10))) {
                        Thumb(idx: 0usize, url: t0)
                        Thumb(idx: 1usize, url: t1)
                        Thumb(idx: 2usize, url: t2)
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10)), accessibility: Accessibility::new().identifier("pdp-info")) {
                    Text(value: computed(move || { let p = pd(); format!("{} · {}", p.brand, p.category) }), style: css!(color: Color::hex(MUTED), font_size: px(13), font_weight: FontWeight::Bold))
                    Text(value: computed(move || pd().title), style: css!(color: Color::hex(INK), font_size: px(28), font_weight: FontWeight::Numeric(800)))
                    Text(value: computed(move || { let p = pd(); format!("SKU {}  ·  ★ {:.1} ({} reviews)", p.sku, p.rating, p.review_count) }), style: css!(color: Color::hex(MUTED), font_size: px(13)))
                    Text(value: computed(move || money(pd().price_cents)), style: css!(color: Color::hex(INK), font_size: px(26), font_weight: FontWeight::Numeric(800)))
                    Show(when: move || s.pdp.with(|p| p.as_ref().map(|p| p.in_stock).unwrap_or(false))) {
                        Text(value: "● In stock — ships today", style: css!(color: Color::hex(0x15803d), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                    }
                    Show(when: move || !s.pdp.with(|p| p.as_ref().map(|p| p.in_stock).unwrap_or(false))) {
                        Text(value: "● Out of stock", style: css!(color: Color::hex(0xb91c1c), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                    }
                    Text(value: computed(move || { let p = pd(); if p.description.is_empty() { p.summary } else { p.description } }),
                         accessibility: Accessibility::new().identifier("pdp-desc"),
                         style: css!(color: Color::hex(0x334155), font_size: px(15)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, border_radius: px(12), background_color: Color::hex(0xf8fafc), padding: px(12), gap: px(6))) {
                        ForEach(
                            each: move || pd().specs.into_iter().enumerate().collect::<Vec<(usize, Spec)>>(),
                            key: |x: &(usize, Spec)| x.0,
                            children: move |x: ReadSignal<(usize, Spec)>| render! {
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, gap: px(12))) {
                                    Text(value: computed(move || x.with(|x| x.1.label.clone())), style: css!(color: Color::hex(MUTED), font_size: px(13)))
                                    Text(value: computed(move || x.with(|x| x.1.value.clone())), style: css!(color: Color::hex(INK), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                                }
                            }
                        )
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12), margin_top: px(8))) {
                        View(style: css!(padding: (px(8), px(14)), border_radius: px(10), background_color: Color::hex(0xe2e8f0)),
                             accessibility: Accessibility::new().identifier("pdp-qty-dec"),
                             on_tap: move |_| s.qty.set(s.qty.get().saturating_sub(1).max(1))) {
                            Text(value: "−", style: css!(color: Color::hex(INK), font_size: px(16), font_weight: FontWeight::Bold))
                        }
                        Text(value: computed(move || s.qty.get().to_string()), accessibility: Accessibility::new().identifier("pdp-qty-value"),
                             style: css!(color: Color::hex(INK), font_size: px(18), font_weight: FontWeight::Bold))
                        View(style: css!(padding: (px(8), px(14)), border_radius: px(10), background_color: Color::hex(0xe2e8f0)),
                             accessibility: Accessibility::new().identifier("pdp-qty-inc"),
                             on_tap: move |_| s.qty.set((s.qty.get() + 1).min(99))) {
                            Text(value: "+", style: css!(color: Color::hex(INK), font_size: px(16), font_weight: FontWeight::Bold))
                        }
                        View(style: css!(flex_grow: 1.0, display: Display::Flex, justify_content: JustifyContent::Center, padding: (px(14), px(20)), border_radius: px(12), background_color: Color::hex(BRAND)),
                             accessibility: Accessibility::new().identifier("btn-pdp-add-cart"),
                             on_tap: move |_| { if let Some(p) = s.pdp.get() { add_to_cart(p, s.qty.get()); } }) {
                            Text(value: "Add to Cart", style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
                        }
                    }
                }
            }
        }
    }
}

#[component]
fn thumb(idx: usize, url: &'static str) -> Element {
    let s = st();
    let id = intern(format!("pdp-thumb-{idx}"));
    let img = img_id(url.to_string());
    render! {
        View(style: css!(padding: px(3), border_radius: px(14), background_color: Color::hex(0xe2e8f0)),
             accessibility: Accessibility::new().identifier(id),
             on_tap: move |_| s.pdp_img.set(idx)) {
            View(accessibility: Accessibility::new().identifier(img)) {}
            Show(when: move || s.pdp_img.get() == idx) {
                View(style: css!(height: px(3), margin_top: px(3), border_radius: px(3), background_color: Color::hex(BRAND))) {}
            }
        }
    }
}

#[component]
fn cart_drawer() -> Element {
    let s = st();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row), accessibility: Accessibility::new().identifier("cart-overlay")) {
            View(style: css!(flex_grow: 1.0, background_color: Color::rgba(15, 23, 42, 0.45)),
                 accessibility: Accessibility::new().identifier("cart-backdrop"), on_tap: move |_| s.cart_open.set(false)) {}
            View(style: css!(width: px(420), display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(14), padding: px(20), background_color: Color::hex(0xffffff)),
                 accessibility: Accessibility::new().identifier("drawer-cart")) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween)) {
                    Text(value: computed(move || format!("Your Cart ({})", cart_count())), style: css!(color: Color::hex(INK), font_size: px(20), font_weight: FontWeight::Numeric(800)))
                    View(style: css!(padding: (px(6), px(12)), border_radius: px(8), background_color: Color::hex(0xf1f5f9)),
                         accessibility: Accessibility::new().identifier("btn-close-cart"), on_tap: move |_| s.cart_open.set(false)) {
                        Text(value: "✕", style: css!(color: Color::hex(INK), font_size: px(16)))
                    }
                }
                Show(when: move || s.order.with(|o| o.is_some())) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4), padding: px(14), border_radius: px(12), background_color: Color::hex(0xdcfce7))) {
                        Text(value: "✓ Order confirmed", style: css!(color: Color::hex(0x166534), font_size: px(15), font_weight: FontWeight::Bold))
                        Text(value: computed(move || s.order.with(|o| o.as_ref().map(|o| o.order_id.clone()).unwrap_or_default())),
                             accessibility: Accessibility::new().identifier("order-confirmation-id"),
                             style: css!(color: Color::hex(0x14532d), font_size: px(18), font_weight: FontWeight::Numeric(800)))
                        Text(value: computed(move || s.order.with(|o| o.as_ref().map(|o| format!("Charged {}{}", money(o.total_cents), if o.promo_applied { " · promo applied" } else { "" })).unwrap_or_default())),
                             style: css!(color: Color::hex(0x166534), font_size: px(13)))
                    }
                }
                Show(when: move || s.cart.with(|c| c.is_empty()) && s.order.with(|o| o.is_none())) {
                    Text(value: "Your cart is empty. Add something you love!", style: css!(color: Color::hex(MUTED), font_size: px(14)))
                }
                ForEach(
                    each: move || s.cart.get(),
                    key: |l: &Line| l.product.id.clone(),
                    children: move |l: ReadSignal<Line>| render! { CartLine(l: l) }
                )
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8), align_items: AlignItems::Center)) {
                    View(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("promo-slot")) {}
                    View(style: css!(padding: (px(10), px(16)), border_radius: px(10), background_color: Color::hex(INK)),
                         accessibility: Accessibility::new().identifier("btn-apply-promo"), on_tap: move |_| apply_promo()) {
                        Text(value: "Apply", style: css!(color: Color::hex(0xffffff), font_size: px(14), font_weight: FontWeight::Bold))
                    }
                }
                Show(when: move || s.promo_msg.with(|m| !m.is_empty())) {
                    Text(value: computed(move || s.promo_msg.get()), style: css!(color: Color::hex(0x15803d), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6), padding: px(14), border_radius: px(12), background_color: Color::hex(0xf8fafc))) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                        Text(value: "Subtotal", style: css!(color: Color::hex(MUTED), font_size: px(14)))
                        Text(value: computed(move || money(totals().0)), style: css!(color: Color::hex(INK), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                    }
                    Show(when: move || s.promo_applied.get()) {
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                            Text(value: "Discount", style: css!(color: Color::hex(0x15803d), font_size: px(14)))
                            Text(value: computed(move || money(-totals().1)), style: css!(color: Color::hex(0x15803d), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween)) {
                        Text(value: "Tax", style: css!(color: Color::hex(MUTED), font_size: px(14)))
                        Text(value: computed(move || money(totals().2)), style: css!(color: Color::hex(INK), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, margin_top: px(6))) {
                        Text(value: "Total", style: css!(color: Color::hex(INK), font_size: px(17), font_weight: FontWeight::Bold))
                        Text(value: computed(move || money(totals().3)), accessibility: Accessibility::new().identifier("cart-total"),
                             style: css!(color: Color::hex(INK), font_size: px(20), font_weight: FontWeight::Numeric(800)))
                    }
                }
                View(style: css!(display: Display::Flex, justify_content: JustifyContent::Center, padding: (px(14), px(20)), border_radius: px(12), background_color: Color::hex(BRAND)),
                     accessibility: Accessibility::new().identifier("btn-checkout"), on_tap: move |_| checkout()) {
                    Text(value: computed(move || if s.checking_out.get() { "Placing order…".to_string() } else { "Checkout".to_string() }),
                         style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Bold))
                }
            }
        }
    }
}

#[component]
fn cart_line(l: ReadSignal<Line>) -> Element {
    let id = intern(l.with(|l| l.product.id.clone()));
    let img = img_id(format!("/assets/product/{id}/main.bmp?size=256"));
    let (dec_id, inc_id, rm_id) = (intern(format!("line-dec-{id}")), intern(format!("line-inc-{id}")), intern(format!("line-remove-{id}")));
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(12), align_items: AlignItems::Center, padding: (px(8), px(0)))) {
            View(accessibility: Accessibility::new().identifier("line-thumb")) {
                View(accessibility: Accessibility::new().identifier(img)) {}
            }
            View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4))) {
                Text(value: computed(move || l.with(|l| l.product.title.clone())), style: css!(color: Color::hex(INK), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                Text(value: computed(move || l.with(|l| format!("{} each", money(l.product.price_cents)))), style: css!(color: Color::hex(MUTED), font_size: px(12)))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(8))) {
                    View(style: css!(padding: (px(4), px(10)), border_radius: px(8), background_color: Color::hex(0xe2e8f0)),
                         accessibility: Accessibility::new().identifier(dec_id), on_tap: move |_| change_qty(id, -1)) {
                        Text(value: "−", style: css!(color: Color::hex(INK), font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    Text(value: computed(move || l.with(|l| l.qty.to_string())), style: css!(color: Color::hex(INK), font_size: px(15), font_weight: FontWeight::Bold))
                    View(style: css!(padding: (px(4), px(10)), border_radius: px(8), background_color: Color::hex(0xe2e8f0)),
                         accessibility: Accessibility::new().identifier(inc_id), on_tap: move |_| change_qty(id, 1)) {
                        Text(value: "+", style: css!(color: Color::hex(INK), font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(padding: (px(4), px(10))), accessibility: Accessibility::new().identifier(rm_id),
                         on_tap: move |_| change_qty(id, -999)) {
                        Text(value: "Remove", style: css!(color: Color::hex(0xdc2626), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                    }
                }
            }
            Text(value: computed(move || l.with(|x| money(x.product.price_cents * x.qty as i64))), style: css!(color: Color::hex(INK), font_size: px(15), font_weight: FontWeight::Bold))
        }
    }
}
