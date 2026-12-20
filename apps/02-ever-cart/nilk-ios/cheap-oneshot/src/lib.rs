use nilk::prelude::*;
use serde::{Deserialize, Serialize};
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq, Deserialize)]
struct HeroBanner { #[serde(default)] title: String, #[serde(default)] subtitle: String, #[serde(default)] imageUrl: String }
#[derive(Clone, Debug, PartialEq, Deserialize)]
struct Config {
    #[serde(default)] seasonId: String, #[serde(default)] productCount: i64,
    #[serde(default)] currency: String, #[serde(default)] taxRate: f64,
    #[serde(default)] featuredCategory: String, #[serde(default)] discountCode: String,
    #[serde(default)] discountPct: f64, #[serde(default)] categories: Vec<String>,
    #[serde(default)] heroBanner: Option<HeroBanner>,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
struct Spec { #[serde(default)] label: String, #[serde(default)] value: String }
#[derive(Clone, Debug, PartialEq, Deserialize)]
struct Product {
    #[serde(default)] id: String, #[serde(default)] sku: String, #[serde(default)] title: String,
    #[serde(default)] brand: String, #[serde(default)] category: String,
    #[serde(default)] priceCents: i64, #[serde(default)] rating: f64, #[serde(default)] reviewCount: i64,
    #[serde(default)] inStock: bool, #[serde(default)] badge: Option<String>,
    #[serde(default)] summary: String, #[serde(default)] description: String,
    #[serde(default)] specs: Vec<Spec>, #[serde(default)] imageUrl: String,
    #[serde(default)] galleryUrls: Vec<String>, #[serde(default)] accentHex: String,
}
#[derive(Clone, Debug, Deserialize)]
struct ProductsResp { #[serde(default)] total: i64, #[serde(default)] offset: i64, #[serde(default)] limit: i64, #[serde(default)] hasMore: bool, #[serde(default)] items: Vec<Product> }
#[derive(Clone, Debug, Serialize)]
struct CheckoutItem { productId: String, quantity: i64 }
#[derive(Clone, Debug, Serialize)]
struct CheckoutBody { items: Vec<CheckoutItem>, promoCode: String }
#[derive(Clone, Debug, Deserialize)]
struct CheckoutResp { #[serde(default)] orderId: String, #[serde(default)] subtotalCents: i64, #[serde(default)] discountCents: i64, #[serde(default)] taxCents: i64, #[serde(default)] totalCents: i64, #[serde(default)] promoApplied: bool }
#[derive(Clone, Debug, PartialEq)]
struct CartLine { id: String, title: String, price: i64, qty: i64 }

fn fmt_price(cents: i64) -> String {
    let d = cents / 100; let c = (cents % 100).abs();
    let s = format!("{}", d);
    let mut o = String::new();
    for (i, ch) in s.chars().rev().enumerate() { if i > 0 && i % 3 == 0 { o.push(','); } o.push(ch); }
    let r: String = o.chars().rev().collect();
    format!("${r}.{:02}", c)
}
fn sort_label(s: &str) -> &str {
    match s { "price-asc" => "Price: Low→High", "price-desc" => "Price: High→Low", "rating" => "Rating", _ => "Featured" }
}

fn chip_widget(tid: String, label: String, selected: bool, cat_sig: Signal<String>, items_sig: Signal<Vec<Product>>) -> Widget {
    let mut cat = cat_sig; let mut it = items_sig; let v = label.clone(); let lab = label.clone();
    let tap = move |_| { cat.set(v.clone()); it.set(vec![]); };
    ui! {
        GestureDetector(test_id: tid, on_tap: tap, child: Container(padding: EdgeInsets::symmetric(12, 7), decoration: BoxDecoration::new().color(if selected { Color::hex("#0F172A") } else { Color::hex("#F1F5F9") }).border_radius(BorderRadius::circular(18)), child: Text(lab, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD).color(if selected { Colors::WHITE } else { Color::hex("#0F172A") }))))
    }
}

fn product_card_widget(pc: Product, b: String, n: String, rt: Signal<String>, sid: Signal<String>, ct: Signal<Vec<CartLine>>) -> Widget {
    let tid = format!("product-card-{}", pc.id);
    let qid = format!("btn-quick-add-{}", pc.id);
    let mut rt2 = rt; let mut sid2 = sid; let pid = pc.id.clone();
    let open = move |_| { sid2.set(pid.clone()); rt2.set("pdp".to_string()); };
    let mut ct2 = ct; let pcc = pc.clone();
    let quick = move |_| { let mut v = ct2.with(|x| x.clone()); if let Some(l) = v.iter_mut().find(|l| l.id == pcc.id) { l.qty += 1; } else { v.push(CartLine { id: pcc.id.clone(), title: pcc.title.clone(), price: pcc.priceCents, qty: 1 }); } ct2.set(v); };
    let img = format!("{b}/assets/product/{}/main.bmp?size=256&nonce={n}", pc.id);
    let badge = pc.badge.clone().unwrap_or_default();
    let has_badge = badge != "";
    let title = format!("{} {}", pc.brand, pc.title);
    let price = fmt_price(pc.priceCents);
    let rate = format!("★ {:.1} ({})", pc.rating, pc.reviewCount);
    ui! {
        Expanded(child: GestureDetector(test_id: tid, on_tap: open, child: Container(padding: EdgeInsets::all(8), decoration: BoxDecoration::new().color(Color::hex("#FFFFFF")).border_radius(BorderRadius::circular(12)).border(Border::all(Color::hex("#E2E8F0"), 1)), child: Column(spacing: 4, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            ClipRRect(border_radius: BorderRadius::circular(8), child: Image::network(img, width: 150, height: 150, fit: BoxFit::Cover, placeholder: Container(width: 150, height: 150, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("Image error")))),
            if has_badge { Text(badge, style: TextStyle::new().font_size(10).font_weight(FontWeight::BOLD).color(Colors::INDIGO)) } else { Text("") },
            Text(title, max_lines: 2, overflow: TextOverflow::Ellipsis, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD)),
            Text(price, style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(Color::hex("#0F172A"))),
            Text(rate, style: TextStyle::new().font_size(11).color(Color::hex("#64748B"))),
            Button(test_id: qid, label: "Add", on_pressed: quick),
        ]))))
    }
}

fn cart_line_widget(l: CartLine, base: String, nonce: String, cart: Signal<Vec<CartLine>>) -> Widget {
    let mut c1 = cart.clone(); let mut c2 = cart.clone(); let mut c3 = cart.clone();
    let a = l.clone(); let b2 = l.clone(); let c4 = l.clone();
    let dec = move |_| { let mut v = c1.with(|x| x.clone()); if let Some(x) = v.iter_mut().find(|x| x.id == a.id) { if x.qty > 1 { x.qty -= 1; } else { v.retain(|x| x.id != a.id); } } c1.set(v); };
    let inc = move |_| { let mut v = c2.with(|x| x.clone()); if let Some(x) = v.iter_mut().find(|x| x.id == b2.id) { x.qty += 1; } c2.set(v); };
    let rm = move |_| { let mut v = c3.with(|x| x.clone()); v.retain(|x| x.id != c4.id); c3.set(v); };
    let img = format!("{base}/assets/product/{}/main.bmp?size=256&nonce={nonce}", l.id);
    let t = l.title.clone(); let pr = fmt_price(l.price); let q = format!("{}", l.qty);
    ui! {
        Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
            Image::network(img, width: 48, height: 48, fit: BoxFit::Cover, placeholder: Container(width: 48, height: 48, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("X"))),
            Expanded(child: Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Text(t, max_lines: 1, overflow: TextOverflow::Ellipsis, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD)),
                Text(pr, style: TextStyle::new().font_size(11).color(Color::hex("#64748B"))),
            ])),
            GestureDetector(on_tap: dec, child: Container(padding: EdgeInsets::symmetric(10, 4), decoration: BoxDecoration::new().color(Color::hex("#F1F5F9")).border_radius(BorderRadius::circular(6)), child: Text("−"))),
            Text(q, style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD)),
            GestureDetector(on_tap: inc, child: Container(padding: EdgeInsets::symmetric(10, 4), decoration: BoxDecoration::new().color(Color::hex("#F1F5F9")).border_radius(BorderRadius::circular(6)), child: Text("+"))),
            GestureDetector(on_tap: rm, child: Text("✕", style: TextStyle::new().font_size(13).color(Colors::RED))),
        ])
    }
}

fn cart_sheet_widget(base: String, nonce: String, cart: Signal<Vec<CartLine>>, cart_open: Signal<bool>, promo: Signal<String>, promo_ok: Signal<bool>, order_id: Signal<String>, checkout_err: Signal<String>, busy: Signal<bool>, cfg: Config, subtotal: i64, disc: i64, tax: i64, grand: i64) -> Widget {
    let mut cc = cart_open.clone();
    let close = move |_| cc.set(false);
    let mut ok = promo_ok.clone(); let code = promo(); let exp = cfg.discountCode.clone();
    let apply = move |_| ok.set(code.trim().to_uppercase() == exp.to_uppercase());
    let mut q1 = promo.clone();
    let promo_changed = move |s: String| q1.set(s);
    let promo_val = promo();
    let lines: Vec<CartLine> = cart.with(|v| v.clone());
    let is_empty = lines.is_empty();
    let promo_msg = format!("Promo applied: {}", cfg.discountCode);
    let promo_show = promo_ok();
    let sub_s = format!("Subtotal: {}", fmt_price(subtotal));
    let disc_s = format!("Discount: -{}", fmt_price(disc));
    let tax_s = format!("Tax: {}", fmt_price(tax));
    let grand_s = fmt_price(grand);
    let oid = order_id(); let has_oid = oid != "";
    let cerr = checkout_err(); let has_err = cerr != "";
    let busy_v = busy();
    let checkout_label = if busy_v { "Checking out..." } else { "Checkout" };
    let bb = base.clone(); let nn = nonce.clone(); let cc2 = cart.clone();
    let mut oo = order_id.clone(); let mut ee = checkout_err.clone(); let mut bz = busy.clone();
    let promo_c = if promo_ok() { cfg.discountCode.clone() } else { "".to_string() };
    let checkout = move |_| {
        let ls = cc2.with(|v| v.clone());
        if ls.is_empty() || bz() { return; }
        bz.set(true);
        let (b3, n3, pc3) = (bb.clone(), nn.clone(), promo_c.clone());
        spawn(async move {
            let body = CheckoutBody { items: ls.iter().map(|l| CheckoutItem { productId: l.id.clone(), quantity: l.qty }).collect(), promoCode: pc3.clone() };
            match nilk_http::post(&format!("{b3}/api/v1/evercart/checkout")).header("X-AppBench-Run-Nonce", &n3).json(&body).send().await {
                Ok(r) => match r.error_for_status() {
                    Ok(ok2) => match ok2.json::<CheckoutResp>() {
                        Ok(c) => { oo.set(c.orderId.clone()); ee.set("".to_string()); }
                        Err(e) => ee.set(e.to_string()),
                    },
                    Err(e) => ee.set(e.to_string()),
                },
                Err(e) => ee.set(e.to_string()),
            }
            bz.set(false);
        });
    };
    ui! {
        Container(test_id: "drawer-cart", padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(Color::hex("#FFFFFF")).border_radius(BorderRadius::circular(16)).border(Border::all(Color::hex("#0F172A"), 2)), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Text("Your Cart", style: TextStyle::new().font_size(18).font_weight(FontWeight::BOLD)),
                GestureDetector(on_tap: close, child: Text("Close", style: TextStyle::new().font_size(13).color(Colors::BLUE))),
            ]),
            for line in lines { { cart_line_widget(line.clone(), base.clone(), nonce.clone(), cart.clone()) } },
            if is_empty { Text("Cart is empty") } else { Text("") },
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Expanded(child: TextField(test_id: "input-promo", value: promo_val, on_changed: promo_changed, decoration: InputDecoration::new().hint_text("Promo code"))),
                Button(test_id: "btn-apply-promo", label: "Apply", on_pressed: apply),
            ]),
            if promo_show { Text(promo_msg, style: TextStyle::new().font_size(12).color(Colors::GREEN)) } else { Text("") },
            Text(sub_s, style: TextStyle::new().font_size(13)),
            Text(disc_s, style: TextStyle::new().font_size(13)),
            Text(tax_s, style: TextStyle::new().font_size(13)),
            Text(grand_s, test_id: "cart-total", style: TextStyle::new().font_size(18).font_weight(FontWeight::BOLD)),
            Button(test_id: "btn-checkout", label: checkout_label, on_pressed: checkout),
            if has_oid { Text(oid, test_id: "order-confirmation-id", style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(Colors::GREEN)) } else { Text("") },
            if has_err { Text(cerr, style: TextStyle::new().font_size(12).color(Colors::RED)) } else { Text("") },
        ]))
    }
}

fn pdp_detail_widget(p: Product, base: String, nonce: String, gal: Signal<i64>, qty: Signal<i64>, cart: Signal<Vec<CartLine>>) -> Widget {
    let mut g0 = gal.clone(); let t0 = move |_| g0.set(0);
    let mut g1 = gal.clone(); let t1 = move |_| g1.set(1);
    let mut g2 = gal.clone(); let t2 = move |_| g2.set(2);
    let g = gal();
    let main_img = if g == 1 { format!("{base}/assets/product/{}/angle-2.bmp?size=512&nonce={nonce}", p.id) } else if g == 2 { format!("{base}/assets/product/{}/angle-3.bmp?size=512&nonce={nonce}", p.id) } else { format!("{base}/assets/product/{}/main.bmp?size=512&nonce={nonce}", p.id) };
    let th0 = format!("{base}/assets/product/{}/main.bmp?size=256&nonce={nonce}", p.id);
    let th1 = format!("{base}/assets/product/{}/angle-2.bmp?size=512&nonce={nonce}", p.id);
    let th2 = format!("{base}/assets/product/{}/angle-3.bmp?size=512&nonce={nonce}", p.id);
    let title = format!("{} {}", p.brand, p.title);
    let sku = p.sku.clone();
    let price = fmt_price(p.priceCents);
    let stock = if p.inStock { "In Stock" } else { "Out of Stock" };
    let stock_green = p.inStock;
    let desc = if p.description != "" { p.description.clone() } else { p.summary.clone() };
    let specs = p.specs.clone();
    let mut qd = qty.clone(); let dec = move |_| if qd() > 1 { qd.set(qd() - 1); };
    let mut qi = qty.clone(); let inc = move |_| qi.set(qi() + 1);
    let qv = format!("{}", qty());
    let btn_label = format!("Add to Cart × {}", qty());
    let mut ct = cart.clone(); let pc = p.clone(); let qq = qty();
    let add = move |_| { let mut v = ct.with(|x| x.clone()); if let Some(l) = v.iter_mut().find(|l| l.id == pc.id) { l.qty += qq; } else { v.push(CartLine { id: pc.id.clone(), title: pc.title.clone(), price: pc.priceCents, qty: qq }); } ct.set(v); };
    ui! {
        Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            ClipRRect(border_radius: BorderRadius::circular(12), child: Image::network(main_img, width: 320, height: 320, fit: BoxFit::Cover, placeholder: Container(width: 320, height: 320, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("Image error")))),
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                GestureDetector(test_id: "pdp-thumb-0", on_tap: t0, child: Container(padding: EdgeInsets::all(2), decoration: BoxDecoration::new().border(Border::all(if g==0 { Color::hex("#0F172A") } else { Color::hex("#E2E8F0") }, 2)).border_radius(BorderRadius::circular(8)), child: Image::network(th0, width: 64, height: 64, fit: BoxFit::Cover, placeholder: Container(width: 64, height: 64, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("X"))))),
                GestureDetector(test_id: "pdp-thumb-1", on_tap: t1, child: Container(padding: EdgeInsets::all(2), decoration: BoxDecoration::new().border(Border::all(if g==1 { Color::hex("#0F172A") } else { Color::hex("#E2E8F0") }, 2)).border_radius(BorderRadius::circular(8)), child: Image::network(th1, width: 64, height: 64, fit: BoxFit::Cover, placeholder: Container(width: 64, height: 64, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("X"))))),
                GestureDetector(test_id: "pdp-thumb-2", on_tap: t2, child: Container(padding: EdgeInsets::all(2), decoration: BoxDecoration::new().border(Border::all(if g==2 { Color::hex("#0F172A") } else { Color::hex("#E2E8F0") }, 2)).border_radius(BorderRadius::circular(8)), child: Image::network(th2, width: 64, height: 64, fit: BoxFit::Cover, placeholder: Container(width: 64, height: 64, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("X"))))),
            ]),
            Text(title, style: TextStyle::new().font_size(19).font_weight(FontWeight::BOLD)),
            Text(sku, style: TextStyle::new().font_size(11).color(Color::hex("#64748B"))),
            Text(price, style: TextStyle::new().font_size(20).font_weight(FontWeight::BOLD)),
            Text(stock, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD).color(if stock_green { Colors::GREEN } else { Colors::RED })),
            Text(desc, style: TextStyle::new().font_size(13)),
            for s in specs { Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [ Text(s.label.clone(), style: TextStyle::new().font_size(12).color(Color::hex("#64748B"))), Text(s.value.clone(), style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD)) ]) },
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                GestureDetector(test_id: "pdp-qty-dec", on_tap: dec, child: Container(padding: EdgeInsets::symmetric(14, 8), decoration: BoxDecoration::new().color(Color::hex("#F1F5F9")).border_radius(BorderRadius::circular(8)), child: Text("−", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD)))),
                Text(qv, test_id: "pdp-qty-value", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD)),
                GestureDetector(test_id: "pdp-qty-inc", on_tap: inc, child: Container(padding: EdgeInsets::symmetric(14, 8), decoration: BoxDecoration::new().color(Color::hex("#F1F5F9")).border_radius(BorderRadius::circular(8)), child: Text("+", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD)))),
            ]),
            Button(test_id: "btn-pdp-add-cart", label: btn_label, on_pressed: add),
        ])
    }
}

#[component]
pub fn App() -> Widget {
    let base = use_signal(|| std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into()));
    let nonce = use_signal(|| std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into()));
    let category = use_signal(|| "All".to_string());
    let query = use_signal(|| "".to_string());
    let sort = use_signal(|| "featured".to_string());
    let route = use_signal(|| "store".to_string());
    let sel_id = use_signal(|| "".to_string());
    let cart_open = use_signal(|| false);
    let cart = use_signal(|| Vec::<CartLine>::new());
    let promo = use_signal(|| "".to_string());
    let promo_ok = use_signal(|| false);
    let order_id = use_signal(|| "".to_string());
    let checkout_err = use_signal(|| "".to_string());
    let items = use_signal(|| Vec::<Product>::new());
    let total = use_signal(|| 500i64);
    let has_more = use_signal(|| true);
    let loading_more = use_signal(|| false);
    let list_ver = use_signal(|| 0i64);
    let qty = use_signal(|| 1i64);
    let gal = use_signal(|| 0i64);
    let busy = use_signal(|| false);

    let cfg_res = use_resource((base(), nonce()), |(b, n)| async move {
        let resp = nilk_http::get(&format!("{b}/api/v1/evercart/config")).header("X-AppBench-Run-Nonce", &n).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
        let c: Config = resp.json().map_err(|e| e.to_string())?;
        Ok::<Config, String>(c)
    });
    let filter_key = format!("{}|{}|{}|{}|{}", base(), nonce(), category(), query(), sort());
    let page0 = use_resource(filter_key.clone(), |key| async move {
        let parts: Vec<&str> = key.split('|').collect();
        let (b, n, cat, q, s) = (parts[0], parts[1], parts[2], parts[3], parts[4]);
        let catq = if cat == "All" { "".to_string() } else { format!("&category={cat}") };
        let sv = match s { "price-asc" => "price_asc", "price-desc" => "price_desc", "rating" => "rating", _ => "" };
        let url = format!("{b}/api/v1/evercart/products?offset=0&limit=40{catq}&q={q}&sort={sv}");
        let resp = nilk_http::get(&url).header("X-AppBench-Run-Nonce", n).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
        let p: ProductsResp = resp.json().map_err(|e| e.to_string())?;
        Ok::<ProductsResp, String>(p)
    });
    let detail = use_resource(sel_id(), |id| async move {
        if id == "" { return Err("empty".to_string()); }
        let b2 = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
        let n2 = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
        let resp = nilk_http::get(&format!("{b2}/api/v1/evercart/products/{id}")).header("X-AppBench-Run-Nonce", &n2).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
        let p: Product = resp.json().map_err(|e| e.to_string())?;
        Ok::<Product, String>(p)
    });

    {
        let b = base(); let n = nonce(); let cat = category(); let q = query(); let s = sort();
        let mut items2 = items.clone(); let mut total2 = total.clone(); let mut has2 = has_more.clone(); let mut load2 = loading_more.clone(); let mut ver = list_ver.clone();
        if let ResourceState::Ready(p) = page0.state() {
            let p = p.clone();
            if items.with(|v| v.is_empty()) {
                items2.set(p.items.clone());
                total2.set(p.total);
                has2.set(p.hasMore);
                ver.set(ver.with(|v| *v) + 1);
                if p.hasMore {
                    load2.set(true);
                    spawn(async move {
                        let catq = if cat == "All" { "".to_string() } else { format!("&category={cat}") };
                        let sv = match s.as_str() { "price-asc" => "price_asc", "price-desc" => "price_desc", "rating" => "rating", _ => "" };
                        for off in [40i64, 80] {
                            let url = format!("{b}/api/v1/evercart/products?offset={off}&limit=40{catq}&q={q}&sort={sv}");
                            if let Ok(resp) = nilk_http::get(&url).header("X-AppBench-Run-Nonce", &n).send().await {
                                if let Ok(pr) = resp.error_for_status() {
                                    if let Ok(pp) = pr.json::<ProductsResp>() {
                                        items2.update(|v| { for it in pp.items { if !v.iter().any(|x| x.id == it.id) { v.push(it); } } });
                                        has2.set(pp.hasMore);
                                    }
                                }
                            }
                        }
                        load2.set(false);
                    });
                }
            }
        }
    }

    let cfg: Config = if let ResourceState::Ready(c) = cfg_res.state() { c.clone() } else { Config { seasonId: "".into(), productCount: 500, currency: "USD".into(), taxRate: 0.0825, featuredCategory: "Audio".into(), discountCode: "WINTER15".into(), discountPct: 15.0, categories: vec!["All".into(),"Audio".into(),"Keyboards".into(),"Displays".into(),"Lighting".into(),"Travel".into(),"Wearables".into()], heroBanner: None } };
    let cats = if cfg.categories.is_empty() { vec!["All".to_string(),"Audio".to_string(),"Keyboards".to_string(),"Displays".to_string(),"Lighting".to_string(),"Travel".to_string(),"Wearables".to_string()] } else { cfg.categories.clone() };
    let cart_count: i64 = cart.with(|v| v.iter().map(|l| l.qty).sum());
    let subtotal: i64 = cart.with(|v| v.iter().map(|l| l.price * l.qty).sum());
    let disc: i64 = if promo_ok() { ((subtotal as f64) * cfg.discountPct / 100.0).round() as i64 } else { 0 };
    let tax: i64 = (((subtotal - disc) as f64) * cfg.taxRate).round() as i64;
    let grand = subtotal - disc + tax;

    // hoisted handlers for storefront chrome
    let mut co = cart_open.clone();
    let open_cart = move |_| co.set(true);
    let badge_text = format!("Cart ({cart_count})");
    let mut qq1 = query.clone(); let mut ii1 = items.clone();
    let search_changed = move |s: String| { qq1.set(s); ii1.set(vec![]); };
    let search_val = query();
    let mut ss = sort.clone(); let mut ii2 = items.clone();
    let sort_tap = move |_| { let nx = match ss().as_str() { "featured" => "price-asc", "price-asc" => "price-desc", "price-desc" => "rating", _ => "featured" }; ss.set(nx.to_string()); ii2.set(vec![]); };
    let sort_text = sort_label(&sort()).to_string();

    let hero_widget: Widget = if let Some(h) = cfg.heroBanner.clone() {
        let img = format!("{}{}?nonce={}", base(), h.imageUrl, nonce());
        let t = h.title.clone(); let st = h.subtitle.clone();
        ui! { Container(test_id: "hero-banner", padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(Color::hex("#EFF6FF")).border_radius(BorderRadius::circular(12)), child: Row(spacing: 10, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
            Expanded(child: Column(spacing: 4, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [ Text(t, style: TextStyle::new().font_size(17).font_weight(FontWeight::BOLD)), Text(st, max_lines: 2, overflow: TextOverflow::Ellipsis, style: TextStyle::new().font_size(12).color(Color::hex("#475569"))) ])),
            ClipRRect(border_radius: BorderRadius::circular(8), child: Image::network(img, width: 110, height: 110, fit: BoxFit::Cover, placeholder: Container(width: 110, height: 110, color: Color::hex("#E2E8F0")), error_builder: |_| Center(child: Text("Image error")))),
        ])) }
    } else {
        ui! { Container(test_id: "hero-banner", padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(Color::hex("#EFF6FF")).border_radius(BorderRadius::circular(12)), child: Text("EverCart Seasonal Sale", style: TextStyle::new().font_size(17).font_weight(FontWeight::BOLD))) }
    };

    let cart_overlay: Widget = if cart_open() {
        cart_sheet_widget(base(), nonce(), cart.clone(), cart_open.clone(), promo.clone(), promo_ok.clone(), order_id.clone(), checkout_err.clone(), busy.clone(), cfg.clone(), subtotal, disc, tax, grand)
    } else { ui! { Text("") } };

    let status_widget: Widget = match page0.state() {
        ResourceState::Loading => if items.with(|v| v.is_empty()) { ui! { Center(child: Text("Loading products...")) } } else { ui! { Text("") } },
        ResourceState::Failed(e) => { let m = format!("Error: {e}"); ui! { Text(m) } }
        _ => ui! { Text("") },
    };

    // PDP branch
    if route() == "pdp" {
        let mut rb = route.clone();
        let back = move |_| rb.set("store".to_string());
        let mut co2 = cart_open.clone();
        let open2 = move |_| co2.set(true);
        let badge2 = format!("Cart ({cart_count})");
        let pdp_body: Widget = match detail.state() {
            ResourceState::Ready(p) => pdp_detail_widget(p.clone(), base(), nonce(), gal.clone(), qty.clone(), cart.clone()),
            ResourceState::Failed(e) => { let m = format!("Failed: {e}"); ui! { Text(m) } }
            _ => ui! { Center(child: Text("Loading product...")) },
        };
        let overlay2 = cart_overlay.clone();
        return ui! {
            SafeArea(child: Container(test_id: "screen-pdp", padding: EdgeInsets::all(12), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                    GestureDetector(test_id: "btn-pdp-back", on_tap: back, child: Container(padding: EdgeInsets::symmetric(12, 6), decoration: BoxDecoration::new().color(Color::hex("#F1F5F9")).border_radius(BorderRadius::circular(8)), child: Text("← Back", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD)))),
                    GestureDetector(test_id: "btn-open-cart", on_tap: open2, child: Container(padding: EdgeInsets::symmetric(10, 6), decoration: BoxDecoration::new().color(Color::hex("#0F172A")).border_radius(BorderRadius::circular(20)), child: Text(badge2, test_id: "cart-badge", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(Colors::WHITE)))),
                ]),
                Expanded(child: SingleChildScrollView(child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [ {pdp_body} ]))),
                {overlay2},
            ])))
        };
    }

    // storefront grid rows
    let mut sv2 = items.with(|v| v.clone());
    match sort().as_str() { "price-asc" => sv2.sort_by_key(|p| p.priceCents), "price-desc" => sv2.sort_by_key(|p| -p.priceCents), "rating" => sv2.sort_by(|a,b| b.rating.partial_cmp(&a.rating).unwrap_or(std::cmp::Ordering::Equal)), _ => {} }
    let mut rows: Vec<Vec<Product>> = vec![];
    let mut cur: Vec<Product> = vec![];
    for p in sv2 { cur.push(p); if cur.len() == 2 { rows.push(cur); cur = vec![]; } }
    if !cur.is_empty() { rows.push(cur); }
    let rows_rc = Rc::new(rows);
    let nrows = rows_rc.len();
    let b0 = base(); let n0 = nonce();
    let rt0 = route.clone(); let sid0 = sel_id.clone(); let cart0 = cart.clone();
    let it0 = items.clone(); let hm0 = has_more.clone(); let lm0 = loading_more.clone();
    let cat0 = category(); let q0 = query(); let s0 = sort();
    let more_label = if loading_more() { "Loading..." } else { "Load More" };
    let mut itm = items.clone(); let mut hmm = has_more.clone(); let mut lmm = loading_more.clone();
    let load_tap = move |_| {
        if !hmm() || lmm() { return; }
        lmm.set(true);
        let off = itm.with(|v| v.len() as i64);
        let (bc, nc, cc, qc, sc) = (b0.clone(), n0.clone(), cat0.clone(), q0.clone(), s0.clone());
        spawn(async move {
            let catq = if cc == "All" { "".to_string() } else { format!("&category={cc}") };
            let svv = match sc.as_str() { "price-asc" => "price_asc", "price-desc" => "price_desc", "rating" => "rating", _ => "" };
            let url = format!("{bc}/api/v1/evercart/products?offset={off}&limit=40{catq}&q={qc}&sort={svv}");
            if let Ok(resp) = nilk_http::get(&url).header("X-AppBench-Run-Nonce", &nc).send().await {
                if let Ok(ok) = resp.error_for_status() {
                    if let Ok(pp) = ok.json::<ProductsResp>() {
                        itm.update(|v| { for x in pp.items { if !v.iter().any(|y| y.id == x.id) { v.push(x); } } });
                        hmm.set(pp.hasMore);
                    }
                }
            }
            lmm.set(false);
        });
    };
    // autoload trigger near bottom
    {
        let off = it0.with(|v| v.len() as i64);
        if has_more() && !loading_more() && off > 0 && (off as usize) < 500 {
            let (bc, nc) = (base(), nonce());
            let (cc, qc, sc) = (category(), query(), sort());
            let mut ia = it0.clone(); let mut ha = hm0.clone(); let mut la = lm0.clone();
            if nrows >= 15 {
                la.set(true);
                spawn(async move {
                    let catq = if cc == "All" { "".to_string() } else { format!("&category={cc}") };
                    let svv = match sc.as_str() { "price-asc" => "price_asc", "price-desc" => "price_desc", "rating" => "rating", _ => "" };
                    let url = format!("{bc}/api/v1/evercart/products?offset={off}&limit=40{catq}&q={qc}&sort={svv}");
                    if let Ok(resp) = nilk_http::get(&url).header("X-AppBench-Run-Nonce", &nc).send().await {
                        if let Ok(ok) = resp.error_for_status() {
                            if let Ok(pp) = ok.json::<ProductsResp>() {
                                ia.update(|v| { for x in pp.items { if !v.iter().any(|y| y.id == x.id) { v.push(x); } } });
                                ha.set(pp.hasMore);
                            }
                        }
                    }
                    la.set(false);
                });
            }
        }
    }
    let _ = (rt0, sid0, cart0);

    ui! {
        SafeArea(child: Container(test_id: "screen-storefront", padding: EdgeInsets::all(0), child: Column(spacing: 0, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            Padding(padding: EdgeInsets::symmetric(12, 8), child: Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Text("EverCart", style: TextStyle::new().font_size(22).font_weight(FontWeight::BOLD).color(Color::hex("#0F172A"))),
                GestureDetector(test_id: "btn-open-cart", on_tap: open_cart, child: Container(padding: EdgeInsets::symmetric(10, 6), decoration: BoxDecoration::new().color(Color::hex("#0F172A")).border_radius(BorderRadius::circular(20)), child: Text(badge_text, test_id: "cart-badge", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(Colors::WHITE)))),
            ])),
            Padding(padding: EdgeInsets::symmetric(12, 4), child: Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Expanded(child: TextField(test_id: "input-search", value: search_val, on_changed: search_changed, decoration: InputDecoration::new().hint_text("Search products..."))),
                GestureDetector(test_id: "select-sort", on_tap: sort_tap, child: Container(padding: EdgeInsets::symmetric(10, 8), decoration: BoxDecoration::new().color(Color::hex("#EEF2FF")).border_radius(BorderRadius::circular(8)), child: Text(sort_text, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD)))),
            ])),
            {hero_widget},
            SingleChildScrollView(child: Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                for c in cats { { chip_widget(format!("cat-chip-{}", c.to_lowercase()), c.clone(), category() == c, category.clone(), items.clone()) } }
            ])),
            {status_widget},
            Expanded(child: Container(test_id: "product-grid", padding: EdgeInsets::all(8), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Expanded(child: ListView::separated(item_count: nrows + 1, item_builder: {
                    let rows2 = rows_rc.clone(); let bb = base(); let nn = nonce(); let rr = route.clone(); let ss2 = sel_id.clone(); let cc3 = cart.clone();
                    move |i| -> Widget {
                        if i >= rows2.len() { return ui! { Button(label: more_label, on_pressed: load_tap.clone()) }; }
                        let row = rows2[i].clone();
                        ui! { Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [ for p in row { { product_card_widget(p.clone(), bb.clone(), nn.clone(), rr.clone(), ss2.clone(), cc3.clone()) } } ]) }
                    }
                }, separator_builder: |_| SizedBox(height: 8)))
            ]))),
            {cart_overlay},
        ])))
    }
}

#[cfg(target_os = "android")]
nilk_android::export_app!(App);
#[cfg(target_os = "ios")]
nilk_ios::export_app!(App);
