use nilk::prelude::*;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::rc::Rc;
use std::sync::{Arc, OnceLock};

// ---------- Environment & networking (resolved once) ----------

struct Env { base: String, nonce: String, nonce_enc: String }

fn env() -> &'static Env {
    static E: OnceLock<Env> = OnceLock::new();
    E.get_or_init(|| {
        let base = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
        let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
        let nonce_enc = enc(&nonce);
        Env { base, nonce, nonce_enc }
    })
}

fn asset(path: &str, size: u32) -> String {
    let e = env();
    let sep = if path.contains('?') { "&" } else { "?" };
    format!("{}{}{}size={}&nonce={}", e.base, path, sep, size, e.nonce_enc)
}

fn product_img(id: &str, view: &str, size: u32) -> String {
    asset(&format!("/assets/product/{id}/{view}.bmp"), size)
}

fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn products_path(cat: &str, q: &str, sort: &str, offset: usize) -> String {
    format!(
        "/api/v1/evercart/products?offset={offset}&limit=40&category={}&q={}&sort={}",
        enc(cat), enc(q.trim()), enc(sort)
    )
}

async fn get_json<T: DeserializeOwned>(path: String) -> Result<T, String> {
    let e = env();
    let url = format!("{}{}", e.base, path);
    let resp = nilk_http::get(&url)
        .header("X-AppBench-Run-Nonce", &e.nonce)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    resp.json::<T>().map_err(|e| e.to_string())
}

async fn post_checkout(req: CheckoutReq) -> Result<CheckoutResp, String> {
    let e = env();
    let url = format!("{}/api/v1/evercart/checkout", e.base);
    let resp = nilk_http::post(&url)
        .header("X-AppBench-Run-Nonce", &e.nonce)
        .json(&req)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    resp.json::<CheckoutResp>().map_err(|e| e.to_string())
}

// ---------- Models ----------

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct Hero { title: String, subtitle: String, image_url: String }

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct Config {
    currency: String,
    tax_rate: f64,
    featured_category: String,
    discount_code: String,
    discount_pct: f64,
    categories: Vec<String>,
    hero_banner: Hero,
}

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(default)]
struct Spec { label: String, value: String }

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct Product {
    id: String,
    sku: String,
    title: String,
    brand: String,
    category: String,
    price_cents: i64,
    rating: f64,
    review_count: i64,
    in_stock: bool,
    badge: Option<String>,
    summary: String,
    description: String,
    specs: Vec<Spec>,
    accent_hex: String,
}

type P = Arc<Product>;

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct Page { total: usize, offset: usize, limit: usize, has_more: bool, items: Vec<Product> }

#[derive(Clone, PartialEq)]
struct Feed { total: usize, has_more: bool, items: Arc<Vec<P>> }

#[derive(Clone, PartialEq, Debug)]
struct Line { product: P, qty: i64 }

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReqItem { product_id: String, quantity: i64 }

#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckoutReq {
    items: Vec<ReqItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    promo_code: Option<String>,
}

#[derive(Clone, PartialEq, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
struct CheckoutResp {
    order_id: String,
    accepted_at: String,
    promo_applied: bool,
    subtotal_cents: i64,
    discount_cents: i64,
    tax_cents: i64,
    total_cents: i64,
}

const SORTS: [(&str, &str); 4] = [
    ("featured", "Featured"),
    ("price-asc", "Price: Low→High"),
    ("price-desc", "Price: High→Low"),
    ("rating", "Rating"),
];

fn sort_label(key: &str) -> &'static str {
    SORTS.iter().find(|(k, _)| *k == key).map(|(_, l)| *l).unwrap_or("Featured")
}

fn money(cents: i64) -> String {
    let neg = cents < 0;
    let c = cents.abs();
    let digits = (c / 100).to_string();
    let mut grouped = String::new();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    format!("{}${}.{:02}", if neg { "-" } else { "" }, grouped, c % 100)
}

/// (subtotal, discount, tax, total) in cents.
fn totals(lines: &[Line], promo: bool, cfg: &Config) -> (i64, i64, i64, i64) {
    let sub: i64 = lines.iter().map(|l| l.product.price_cents * l.qty).sum();
    let disc = if promo { (sub as f64 * cfg.discount_pct / 100.0).round() as i64 } else { 0 };
    let tax = ((sub - disc) as f64 * cfg.tax_rate).round() as i64;
    (sub, disc, tax, sub - disc + tax)
}

// ---------- Theme ----------

#[derive(Clone, Copy, PartialEq)]
struct Pal {
    bg: &'static str, surface: &'static str, muted: &'static str, border: &'static str,
    text: &'static str, sub: &'static str, accent: &'static str, success: &'static str, danger: &'static str,
}

fn pal(dark: bool) -> Pal {
    if dark {
        Pal { bg: "#0B1120", surface: "#111827", muted: "#1F2937", border: "#334155", text: "#F8FAFC",
              sub: "#94A3B8", accent: "#6366F1", success: "#34D399", danger: "#F87171" }
    } else {
        Pal { bg: "#F1F5F9", surface: "#FFFFFF", muted: "#E2E8F0", border: "#E2E8F0", text: "#0F172A",
              sub: "#475569", accent: "#4F46E5", success: "#047857", danger: "#B91C1C" }
    }
}

fn h1(c: &str) -> TextStyle { TextStyle::new().font_size(24).font_weight(FontWeight::BOLD).color(Color::hex(c)) }
fn h2(c: &str) -> TextStyle { TextStyle::new().font_size(17).font_weight(FontWeight::BOLD).color(Color::hex(c)) }
fn body(c: &str) -> TextStyle { TextStyle::new().font_size(14).color(Color::hex(c)) }
fn small(c: &str) -> TextStyle { TextStyle::new().font_size(12).color(Color::hex(c)) }
fn bold(c: &str) -> TextStyle { TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(Color::hex(c)) }

// ---------- Shared widgets ----------

/// Test-identifier hook: centralizes every required identifier so the
/// accessibility binding can be attached in one place.
fn tid(id: impl Into<String>, child: Widget) -> Widget {
    let _id: String = id.into();
    child
}

fn pill(label: String, bg: &str, fg: &str, on_tap: impl Fn() + 'static) -> Widget {
    let (bg, fg) = (Color::hex(bg), fg.to_string());
    ui! {
        GestureDetector(on_tap: move |_| on_tap(), child: Container(
            padding: EdgeInsets::symmetric(16, 12),
            decoration: BoxDecoration::new().color(bg).border_radius(BorderRadius::circular(12)),
            child: Center(child: Text(label, style: bold(&fg)))
        ))
    }
}

fn mini(label: String, p: Pal, on_tap: impl Fn() + 'static) -> Widget {
    ui! {
        GestureDetector(on_tap: move |_| on_tap(), child: Container(
            padding: EdgeInsets::symmetric(12, 6),
            decoration: BoxDecoration::new().color(Color::hex(p.muted)).border_radius(BorderRadius::circular(8)),
            child: Center(child: Text(label, style: bold(p.text)))
        ))
    }
}

fn chip(label: String, active: bool, p: Pal, on_tap: impl Fn() + 'static) -> Widget {
    let bg = if active { p.accent } else { p.surface };
    let fg = if active { "#FFFFFF" } else { p.text };
    let bd = if active { p.accent } else { p.border };
    ui! {
        GestureDetector(on_tap: move |_| on_tap(), child: Container(
            padding: EdgeInsets::symmetric(14, 8),
            decoration: BoxDecoration::new().color(Color::hex(bg)).border_radius(BorderRadius::circular(18)).border(Border::all(Color::hex(bd), 1)),
            child: Text(label, style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(Color::hex(fg)))
        ))
    }
}

fn badge_color(b: &str) -> &'static str {
    match b { "New" => "#059669", "Best Seller" => "#C2410C", _ => "#4338CA" }
}

#[derive(Clone, Copy)]
struct Ctx {
    selected: Signal<Option<P>>,
    gallery: Signal<usize>,
    qty: Signal<i64>,
    cart: Signal<Vec<Line>>,
}

fn add_to_cart(cart: Signal<Vec<Line>>, p: &P, n: i64) {
    let p = p.clone();
    cart.update(|v| {
        if let Some(l) = v.iter_mut().find(|l| l.product.id == p.id) {
            l.qty += n;
        } else {
            v.push(Line { product: p, qty: n });
        }
    });
}

// ---------- Storefront pieces ----------

fn product_card(prod: &P, p: Pal, ctx: Ctx) -> Widget {
    let open = prod.clone();
    let add = prod.clone();
    let url = product_img(&prod.id, "main", 256);
    let badge = prod.badge.clone().unwrap_or_default();
    let has_badge = !badge.is_empty();
    let bcol = Color::hex(badge_color(&badge));
    let brand = prod.brand.to_uppercase();
    let title = prod.title.clone();
    let price = money(prod.price_cents);
    let rating = format!("★ {:.1} ({})", prod.rating, prod.review_count);
    let add_btn = tid(format!("btn-quick-add-{}", prod.id),
        pill("Add".into(), p.accent, "#FFFFFF", move || add_to_cart(ctx.cart, &add, 1)));
    let card = ui! {
        GestureDetector(on_tap: move |_| { ctx.gallery.set(0); ctx.qty.set(1); ctx.selected.set(Some(open.clone())); }, child: Container(
            padding: EdgeInsets::all(8),
            decoration: BoxDecoration::new().color(Color::hex(p.surface)).border_radius(BorderRadius::circular(14)).border(Border::all(Color::hex(p.border), 1)),
            child: Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Center(child: ClipRRect(border_radius: BorderRadius::circular(10), child: Image::network(url, width: 156, height: 156, fit: BoxFit::Cover,
                    placeholder: Container(width: 156, height: 156, color: Color::hex(p.muted)),
                    error_builder: |_| Center(child: Text("Image unavailable"))))),
                if has_badge {
                    Row(children: [Container(padding: EdgeInsets::symmetric(8, 3),
                        decoration: BoxDecoration::new().color(bcol).border_radius(BorderRadius::circular(6)),
                        child: Text(badge, style: TextStyle::new().font_size(11).font_weight(FontWeight::BOLD).color(Colors::WHITE)))])
                } else {
                    SizedBox(height: 20)
                },
                Text(brand, style: small(p.sub), max_lines: 1, overflow: TextOverflow::Ellipsis),
                SizedBox(height: 38, child: Text(title, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(Color::hex(p.text)), max_lines: 2, overflow: TextOverflow::Ellipsis)),
                Text(price, style: TextStyle::new().font_size(17).font_weight(FontWeight::BOLD).color(Color::hex(p.text))),
                Text(rating, style: small(p.sub)),
                {add_btn}
            ])
        ))
    };
    tid(format!("product-card-{}", prod.id), card)
}

fn hero_widget(hero: &Option<Hero>, p: Pal) -> Widget {
    let w = match hero {
        Some(h) => {
            let (title, subtitle, url) = (h.title.clone(), h.subtitle.clone(), asset(&h.image_url, 512));
            ui! {
                Container(padding: EdgeInsets::all(16),
                    decoration: BoxDecoration::new().color(Color::hex(p.accent)).border_radius(BorderRadius::circular(18)),
                    child: Row(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        Expanded(child: Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                            Text("FEATURED COLLECTION", style: TextStyle::new().font_size(11).font_weight(FontWeight::BOLD).color(Color::hex("#C7D2FE"))),
                            Text(title, style: TextStyle::new().font_size(20).font_weight(FontWeight::BOLD).color(Colors::WHITE), max_lines: 2, overflow: TextOverflow::Ellipsis),
                            Text(subtitle, style: TextStyle::new().font_size(13).color(Color::hex("#E0E7FF")), max_lines: 3, overflow: TextOverflow::Ellipsis)
                        ])),
                        ClipRRect(border_radius: BorderRadius::circular(12), child: Image::network(url, width: 112, height: 112, fit: BoxFit::Cover,
                            placeholder: Container(width: 112, height: 112, color: Color::hex("#818CF8")),
                            error_builder: |_| Center(child: Text("—"))))
                    ]))
            }
        }
        None => ui! {
            Container(height: 144, decoration: BoxDecoration::new().color(Color::hex(p.muted)).border_radius(BorderRadius::circular(18)),
                child: Center(child: Text("Loading featured collection…", style: body(p.sub))))
        },
    };
    tid("hero-banner", w)
}

#[allow(clippy::too_many_arguments)]
fn grid_item(i: usize, rows: usize, items: &[P], hero: &Option<Hero>, p: Pal, ctx: Ctx,
             has_more: bool, loading: Signal<bool>, load_more: impl Fn() + Copy + 'static) -> Widget {
    if i == 0 {
        return hero_widget(hero, p);
    }
    if i == rows + 1 {
        let n = items.len();
        return if has_more {
            let busy = loading();
            if !busy { load_more(); }
            let label = if busy { "Loading more…".to_string() } else { "Load more".to_string() };
            ui! { Padding(padding: EdgeInsets::all(12), child: {mini(label, p, move || load_more())}) }
        } else {
            ui! { Padding(padding: EdgeInsets::all(16), child: Center(child: Text("You've reached the end · {n} products", style: small(p.sub)))) }
        };
    }
    let r = i - 1;
    if has_more && r + 4 >= rows && !loading() {
        load_more();
    }
    let a = product_card(&items[2 * r], p, ctx);
    let b = items.get(2 * r + 1).map(|x| product_card(x, p, ctx));
    let has_b = b.is_some();
    let b = b.unwrap_or_else(|| ui! { SizedBox(height: 1) });
    ui! {
        Row(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Start, children: [
            Expanded(child: {a}),
            if has_b { Expanded(child: {b}) } else { Expanded(child: SizedBox(height: 1)) }
        ])
    }
}

// ---------- App ----------

#[component]
pub fn App() -> Widget {
    let dark_override = use_signal(|| None::<bool>);
    let category = use_signal(|| "All".to_string());
    let query = use_signal(String::new);
    let sort = use_signal(|| "featured".to_string());
    let sort_open = use_signal(|| false);
    let retry = use_signal(|| 0u32);
    let extra = use_signal(|| Arc::new(Vec::<P>::new()));
    let next_offset = use_signal(|| 40usize);
    let more_flag = use_signal(|| None::<bool>);
    let loading_more = use_signal(|| false);
    let generation = use_signal(|| 0u64);
    let selected = use_signal(|| None::<P>);
    let gallery = use_signal(|| 0usize);
    let qty = use_signal(|| 1i64);
    let cart = use_signal(Vec::<Line>::new);
    let cart_open = use_signal(|| false);
    let promo_input = use_signal(String::new);
    let promo_applied = use_signal(|| None::<String>);
    let promo_msg = use_signal(|| None::<(bool, String)>);
    let busy = use_signal(|| false);
    let checkout_err = use_signal(|| None::<String>);
    let order = use_signal(|| None::<CheckoutResp>);

    let stored_theme = use_resource((), |_| async move {
        Ok::<bool, String>(matches!(nilk_storage::get::<String>("theme").await, Ok(Some(t)) if t == "dark"))
    });
    let config = use_resource(retry(), |_| async move { get_json::<Config>("/api/v1/evercart/config".into()).await });
    let first = use_resource((category(), query(), sort(), retry()), |(c, q, s, _)| async move {
        get_json::<Page>(products_path(&c, &q, &s, 0)).await.map(|pg| Feed {
            total: pg.total,
            has_more: pg.has_more,
            items: Arc::new(pg.items.into_iter().map(Arc::new).collect()),
        })
    });
    let sel_id = selected.with(|s| s.as_ref().map(|p| p.id.clone()).unwrap_or_default());
    let detail = use_resource(sel_id, |id| async move {
        if id.is_empty() { Err("none".to_string()) } else { get_json::<Product>(format!("/api/v1/evercart/products/{id}")).await.map(Arc::new) }
    });

    let stored_dark = match stored_theme.state() { ResourceState::Ready(v) => v.clone(), _ => false };
    let is_dark = dark_override().unwrap_or(stored_dark);
    let p = pal(is_dark);
    let ctx = Ctx { selected, gallery, qty, cart };
    let cfg: Option<Config> = match config.state() { ResourceState::Ready(c) => Some(c.clone()), _ => None };
    let cfg_d = cfg.clone().unwrap_or_default();
    let cart_count: i64 = cart.with(|v| v.iter().map(|l| l.qty).sum());

    let reset = move || {
        extra.set(Arc::new(Vec::new()));
        next_offset.set(40);
        more_flag.set(None);
        loading_more.set(false);
        generation.update(|g| *g += 1);
    };
    let load_more = move || {
        if loading_more() || more_flag() == Some(false) { return; }
        loading_more.set(true);
        let (g, off, c, q, s) = (generation(), next_offset(), category(), query(), sort());
        spawn_then(async move { get_json::<Page>(products_path(&c, &q, &s, off)).await }, move |res| {
            if generation() != g { return; }
            loading_more.set(false);
            if let Ok(pg) = res {
                let step = if pg.limit == 0 { 40 } else { pg.limit };
                extra.update(|rc| {
                    let v = Arc::make_mut(rc);
                    let mut seen: HashSet<String> = v.iter().map(|x| x.id.clone()).collect();
                    for it in pg.items {
                        if seen.insert(it.id.clone()) { v.push(Arc::new(it)); }
                    }
                });
                next_offset.set(off + step);
                more_flag.set(Some(pg.has_more));
            }
        });
    };
    let toggle_theme = move || {
        let next = !is_dark;
        dark_override.set(Some(next));
        let v = if next { "dark".to_string() } else { "light".to_string() };
        spawn(async move { let _ = nilk_storage::set("theme", &v).await; });
    };

    // ----- Product detail screen -----
    if let Some(summary) = selected() {
        let full = match detail.state() { ResourceState::Ready(d) if d.id == summary.id => Some(d.clone()), _ => None };
        let hydrating = full.is_none();
        let prod: P = full.unwrap_or(summary);
        let views = ["main", "angle-2", "angle-3"];
        let gi = gallery().min(2);
        let main_url = product_img(&prod.id, views[gi], 512);
        let mut thumbs: Vec<Widget> = Vec::with_capacity(3);
        for (i, v) in views.iter().enumerate() {
            let u = product_img(&prod.id, v, 256);
            let bd = if i == gi { p.accent } else { p.border };
            thumbs.push(tid(format!("pdp-thumb-{i}"), ui! {
                GestureDetector(on_tap: move |_| gallery.set(i), child: Container(padding: EdgeInsets::all(3),
                    decoration: BoxDecoration::new().color(Color::hex(p.surface)).border_radius(BorderRadius::circular(10)).border(Border::all(Color::hex(bd), 2)),
                    child: ClipRRect(border_radius: BorderRadius::circular(8), child: Image::network(u, width: 72, height: 72, fit: BoxFit::Cover,
                        placeholder: Container(width: 72, height: 72, color: Color::hex(p.muted)),
                        error_builder: |_| Center(child: Text("—"))))))
            }));
        }
        let (title, brand, sku) = (prod.title.clone(), prod.brand.clone(), format!("SKU {}", prod.sku));
        let price = money(prod.price_cents);
        let rating = format!("★ {:.1} · {} reviews", prod.rating, prod.review_count);
        let (stock, stock_col) = if prod.in_stock { ("● In stock", p.success) } else { ("● Out of stock", p.danger) };
        let desc = if prod.description.is_empty() { prod.summary.clone() } else { prod.description.clone() };
        let specs = prod.specs.clone();
        let q = qty().max(1);
        let qs = q.to_string();
        let add_label = format!("Add to Cart · {}", money(prod.price_cents * q));
        let add_p = prod;
        let screen = ui! {
            Container(color: Color::hex(p.bg), child: SafeArea(child: Column(cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Container(padding: EdgeInsets::symmetric(12, 10), color: Color::hex(p.surface), child: Row(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                    {tid("btn-pdp-back", mini("‹ Back".into(), p, move || selected.set(None)))},
                    Expanded(child: Text(brand, style: h2(p.text), max_lines: 1, overflow: TextOverflow::Ellipsis)),
                    {tid("btn-open-cart", mini(format!("Cart {cart_count}"), p, move || cart_open.set(true)))}
                ])),
                Expanded(child: SingleChildScrollView(child: Padding(padding: EdgeInsets::all(16), child: Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Center(child: ClipRRect(border_radius: BorderRadius::circular(16), child: Image::network(main_url, width: 340, height: 340, fit: BoxFit::Cover,
                        placeholder: Container(width: 340, height: 340, color: Color::hex(p.muted)),
                        error_builder: |_| Center(child: Text("Image unavailable"))))),
                    Row(spacing: 10, main_axis_alignment: MainAxisAlignment::Center, children: [ for t in thumbs { {t} } ]),
                    Text(title, style: h1(p.text)),
                    Text(sku, style: small(p.sub)),
                    Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        Text(price, style: TextStyle::new().font_size(26).font_weight(FontWeight::BOLD).color(Color::hex(p.accent))),
                        Text(stock, style: bold(stock_col))
                    ]),
                    Text(rating, style: body(p.sub)),
                    Text(desc, style: body(p.text)),
                    if hydrating { Text("Loading full specifications…", style: small(p.sub)) } else { SizedBox(height: 0) },
                    Container(padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(Color::hex(p.surface)).border_radius(BorderRadius::circular(12)).border(Border::all(Color::hex(p.border), 1)),
                        child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                            Text("Specifications", style: h2(p.text)),
                            for s in specs {
                                Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, children: [
                                    Text(s.label.clone(), style: small(p.sub)),
                                    Expanded(child: Text(s.value.clone(), style: body(p.text), max_lines: 2, overflow: TextOverflow::Ellipsis))
                                ])
                            }
                        ])),
                    Row(spacing: 14, main_axis_alignment: MainAxisAlignment::Center, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        {tid("pdp-qty-dec", mini("−".into(), p, move || qty.update(|v| *v = (*v - 1).max(1))))},
                        {tid("pdp-qty-value", ui! { Text(qs, style: h2(p.text)) })},
                        {tid("pdp-qty-inc", mini("+".into(), p, move || qty.update(|v| *v = (*v + 1).min(99))))}
                    ]),
                    {tid("btn-pdp-add-cart", pill(add_label, p.accent, "#FFFFFF", move || { add_to_cart(cart, &add_p, qty().max(1)); qty.set(1); }))}
                ]))))
            ])))
        };
        return tid("screen-pdp", screen);
    }

    // ----- Cart drawer -----
    if cart_open() {
        let applied = promo_applied().is_some();
        let (sub, disc, tax, total, empty) = cart.with(|l| {
            let (a, b, c, d) = totals(l, applied, &cfg_d);
            (a, b, c, d, l.is_empty())
        });
        let ord = order();
        let has_order = ord.is_some();
        let o = ord.unwrap_or_default();
        let (oid, ototal) = (o.order_id.clone(), format!("Charged {} · {}", money(o.total_cents), o.accepted_at));
        let msg = promo_msg();
        let has_msg = msg.is_some();
        let (msg_ok, msg_text) = msg.unwrap_or((true, String::new()));
        let msg_col = if msg_ok { p.success } else { p.danger };
        let err = checkout_err().unwrap_or_default();
        let has_err = !err.is_empty();
        let tax_label = format!("Tax ({:.2}%)", cfg_d.tax_rate * 100.0);
        let disc_label = format!("Discount ({:.0}%)", cfg_d.discount_pct);
        let (sub_s, disc_s, tax_s, total_s) = (money(sub), money(-disc), money(tax), money(total));
        let (code, pct) = (cfg_d.discount_code.clone(), cfg_d.discount_pct);
        let apply = move || {
            let entered = promo_input().trim().to_uppercase();
            if !code.is_empty() && entered == code.to_uppercase() {
                promo_applied.set(Some(code.clone()));
                promo_msg.set(Some((true, format!("{} applied — {:.0}% off", code, pct))));
            } else {
                promo_applied.set(None);
                promo_msg.set(Some((false, "That promo code isn't valid.".into())));
            }
        };
        let checkout = move || {
            if busy() || cart.with(|v| v.is_empty()) { return; }
            busy.set(true);
            checkout_err.set(None);
            let req = CheckoutReq {
                items: cart.with(|v| v.iter().map(|l| ReqItem { product_id: l.product.id.clone(), quantity: l.qty }).collect()),
                promo_code: promo_applied(),
            };
            spawn_then(post_checkout(req), move |res| {
                busy.set(false);
                match res {
                    Ok(r) => { order.set(Some(r)); cart.set(Vec::new()); promo_applied.set(None); promo_input.set(String::new()); promo_msg.set(None); }
                    Err(e) => checkout_err.set(Some(format!("Checkout failed: {e}"))),
                }
            });
        };
        let rows: Vec<Widget> = cart.with(|lines| lines.iter().map(|l| {
            let (id1, id2, id3) = (l.product.id.clone(), l.product.id.clone(), l.product.id.clone());
            let u = product_img(&l.product.id, "main", 256);
            let (t, unit, lt, qn) = (l.product.title.clone(), format!("{} each", money(l.product.price_cents)), money(l.product.price_cents * l.qty), l.qty.to_string());
            ui! {
                Container(padding: EdgeInsets::all(10), decoration: BoxDecoration::new().color(Color::hex(p.bg)).border_radius(BorderRadius::circular(12)),
                    child: Row(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        ClipRRect(border_radius: BorderRadius::circular(8), child: Image::network(u, width: 56, height: 56, fit: BoxFit::Cover,
                            placeholder: Container(width: 56, height: 56, color: Color::hex(p.muted)), error_builder: |_| Center(child: Text("—")))),
                        Expanded(child: Column(spacing: 4, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                            Text(t, style: bold(p.text), max_lines: 2, overflow: TextOverflow::Ellipsis),
                            Text(unit, style: small(p.sub)),
                            Row(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                                {mini("−".into(), p, move || cart.update(|v| { if let Some(x) = v.iter_mut().find(|x| x.product.id == id1) { x.qty -= 1; } v.retain(|x| x.qty > 0); }))},
                                Text(qn, style: bold(p.text)),
                                {mini("+".into(), p, move || cart.update(|v| if let Some(x) = v.iter_mut().find(|x| x.product.id == id2) { x.qty += 1; }))}
                            ])
                        ])),
                        Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::End, children: [
                            Text(lt, style: bold(p.text)),
                            {mini("Remove".into(), p, move || cart.update(|v| v.retain(|x| x.product.id != id3)))}
                        ])
                    ]))
            }
        }).collect());
        let is_busy = busy();
        let checkout_label = if is_busy { "Placing order…".to_string() } else { format!("Checkout · {total_s}") };
        let checkout_bg = if empty || is_busy { p.border } else { p.accent };
        let sheet = ui! {
            Container(color: Color::hex(if is_dark { "#000000" } else { "#334155" }), child: SafeArea(child: Column(cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                GestureDetector(on_tap: move |_| { cart_open.set(false); order.set(None); }, child: SizedBox(height: 48)),
                Expanded(child: Container(padding: EdgeInsets::all(16),
                    decoration: BoxDecoration::new().color(Color::hex(p.surface)).border_radius(BorderRadius::circular(22)),
                    child: Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Text("Your Cart", style: h1(p.text)),
                            {tid("btn-close-cart", mini("Close".into(), p, move || { cart_open.set(false); order.set(None); }))}
                        ]),
                        if has_order {
                            Container(padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(Color::hex(p.success)).border_radius(BorderRadius::circular(12)),
                                child: Column(spacing: 4, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                                    Text("Order confirmed 🎉", style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(Colors::WHITE)),
                                    {tid("order-confirmation-id", ui! { Text(oid, style: TextStyle::new().font_size(18).font_weight(FontWeight::BOLD).color(Colors::WHITE)) })},
                                    Text(ototal, style: TextStyle::new().font_size(12).color(Colors::WHITE))
                                ]))
                        } else { SizedBox(height: 0) },
                        Expanded(child: SingleChildScrollView(child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                            if empty { Padding(padding: EdgeInsets::all(24), child: Center(child: Text("Your cart is empty.", style: body(p.sub)))) } else { SizedBox(height: 0) },
                            for r in rows { {r} }
                        ]))),
                        Row(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Expanded(child: {tid("input-promo", ui! { TextField(value: promo_input(), on_changed: move |s| promo_input.set(s), decoration: InputDecoration::new().hint_text("Promo code")) })}),
                            {tid("btn-apply-promo", pill("Apply".into(), p.text, p.surface, apply))}
                        ]),
                        if has_msg { Text(msg_text, style: small(msg_col)) } else { SizedBox(height: 0) },
                        Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, children: [Text("Subtotal", style: body(p.sub)), Text(sub_s, style: body(p.text))]),
                        if applied { Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, children: [Text(disc_label, style: body(p.success)), Text(disc_s, style: body(p.success))]) } else { SizedBox(height: 0) },
                        Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, children: [Text(tax_label, style: body(p.sub)), Text(tax_s, style: body(p.text))]),
                        Row(main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Text("Total", style: h2(p.text)),
                            {tid("cart-total", ui! { Text(total_s, style: TextStyle::new().font_size(20).font_weight(FontWeight::BOLD).color(Color::hex(p.text))) })}
                        ]),
                        if has_err { Text(err, style: small(p.danger)) } else { SizedBox(height: 0) },
                        {tid("btn-checkout", pill(checkout_label, checkout_bg, "#FFFFFF", checkout))}
                    ])))
            ])))
        };
        return tid("drawer-cart", sheet);
    }

    // ----- Storefront -----
    let cats: Vec<String> = cfg.as_ref().map(|c| c.categories.clone()).filter(|c| !c.is_empty()).unwrap_or_else(|| {
        ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"].iter().map(|s| s.to_string()).collect()
    });
    let cur_cat = category();
    let chips: Vec<Widget> = cats.into_iter().map(|c| {
        let active = cur_cat == c;
        let id = format!("cat-chip-{}", c.to_lowercase().replace(' ', "-"));
        let cc = c.clone();
        tid(id, chip(c, active, p, move || { if category() != cc { category.set(cc.clone()); reset(); } }))
    }).collect();
    let cur_sort = sort();
    let sort_opts: Vec<Widget> = SORTS.iter().map(|(k, l)| {
        let key = k.to_string();
        tid(format!("sort-opt-{k}"), chip(l.to_string(), cur_sort == *k, p, move || {
            sort_open.set(false);
            if sort() != key { sort.set(key.clone()); reset(); }
        }))
    }).collect();
    let hero = cfg.as_ref().map(|c| c.hero_banner.clone());
    let grid: Widget = match first.state() {
        ResourceState::Ready(feed) => {
            let feed = feed.clone();
            let mut items: Vec<P> = feed.items.as_ref().clone();
            let fresh: Vec<P> = extra.with(|ex| {
                let ids: HashSet<&str> = items.iter().map(|x| x.id.as_str()).collect();
                ex.iter().filter(|x| !ids.contains(x.id.as_str())).cloned().collect()
            });
            items.extend(fresh);
            let has_more = more_flag().unwrap_or(feed.has_more) && items.len() < feed.total.max(items.len() + 1);
            if items.is_empty() {
                ui! { Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    {hero_widget(&hero, p)},
                    Padding(padding: EdgeInsets::all(32), child: Center(child: Text("No products match your filters.", style: body(p.sub))))
                ]) }
            } else {
                let rows = items.len().div_ceil(2);
                let items = Rc::new(items);
                let hero2 = hero.clone();
                tid("product-grid", ui! {
                    ListView::separated(item_count: rows + 2, item_builder: move |i| -> Widget {
                        grid_item(i, rows, &items, &hero2, p, ctx, has_more, loading_more, load_more)
                    }, separator_builder: |_| SizedBox(height: 10))
                })
            }
        }
        ResourceState::Failed(e) => {
            let e = format!("Couldn't load products: {e}");
            ui! { Center(child: Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Text(e, style: body(p.danger)),
                {mini("Retry".into(), p, move || { reset(); retry.update(|r| *r += 1); })}
            ])) }
        }
        _ => ui! { Center(child: Text("Loading products…", style: body(p.sub))) },
    };
    let cart_n = cart_count.to_string();
    let sort_text = format!("{} ▾", sort_label(&cur_sort));
    let theme_icon = if is_dark { "☀".to_string() } else { "☾".to_string() };
    let screen = ui! {
        Container(color: Color::hex(p.bg), child: SafeArea(child: Column(cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            Container(padding: EdgeInsets::symmetric(16, 10), color: Color::hex(p.surface), child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Row(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                    Text("EverCart", style: TextStyle::new().font_size(26).font_weight(FontWeight::BOLD).color(Color::hex(p.accent))),
                    Spacer(),
                    {tid("btn-theme", mini(theme_icon, p, toggle_theme))},
                    {tid("btn-open-cart", ui! {
                        GestureDetector(on_tap: move |_| cart_open.set(true), child: Container(padding: EdgeInsets::symmetric(12, 8),
                            decoration: BoxDecoration::new().color(Color::hex(p.text)).border_radius(BorderRadius::circular(20)),
                            child: Row(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                                Text("🛒 Cart", style: bold(p.surface)),
                                Container(padding: EdgeInsets::symmetric(7, 2), decoration: BoxDecoration::new().color(Color::hex("#EF4444")).border_radius(BorderRadius::circular(10)),
                                    child: {tid("cart-badge", ui! { Text(cart_n, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD).color(Colors::WHITE)) })})
                            ])))
                    })}
                ]),
                Row(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                    Expanded(child: {tid("input-search", ui! { TextField(value: query(), on_changed: move |s| { if query() != s { query.set(s); reset(); } }, decoration: InputDecoration::new().hint_text("Search products...")) })}),
                    {tid("select-sort", mini(sort_text, p, move || sort_open.update(|v| *v = !*v)))}
                ]),
                if sort_open() { Wrap(spacing: 8, run_spacing: 8, children: [ for o in sort_opts { {o} } ]) } else { SizedBox(height: 0) },
                Wrap(spacing: 8, run_spacing: 8, children: [ for c in chips { {c} } ])
            ])),
            Expanded(child: Padding(padding: EdgeInsets::symmetric(12, 10), child: {grid}))
        ])))
    };
    tid("screen-storefront", screen)
}

#[cfg(target_os = "android")]
nilk_android::export_app!(App);

#[cfg(target_os = "ios")]
nilk_ios::export_app!(App);
