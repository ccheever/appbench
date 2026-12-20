use std::rc::Rc;
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent, Overflow};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use whisker_image::{Image, ImageMode};

const BASE: &str = "http://[fd3a:ba20:c591::2]:8891";
const BRANDS: [&str; 12] = ["Aether","Nordic","Kanso","Veloce","Solis","Marrow","Tactile","Lumen","Strata","Cinder","Atelier","Kestrel"];
const ADJS: [&str; 12] = ["Merino","Anodized","Selvedge","Waxed","Brushed","Recycled","Quilted","Featherweight","Thermal","Modular","Waterproof","Hand-Stitched"];
const NOUNS: [&str; 14] = ["Weekender Pack","Running Jacket","Desk Lamp","Espresso Kettle","Trail Boot","Cashmere Crew","Carbon Tripod","Ceramic Mug Set","Field Watch","Travel Duffel","Noise-Cancelling Headphones","Titanium Bottle","Linen Overshirt","Chef Knife"];
const CATS: [&str; 6] = ["Apparel","Gear","Home","Audio","Footwear","Accessories"];

#[derive(Clone, PartialEq)]
struct ShopProduct {
    id: String,
    brand: String,
    title: String,
    price_text: String,
    rating_text: String,
    hero: String,
    t1: String,
    t2: String,
    t3: String,
}

fn gen_catalog() -> Vec<Rc<ShopProduct>> {
    let base = std::env::var("SHOP_BASE_URL").unwrap_or_else(|_| BASE.to_string());
    let mut s: u32 = 49975;
    let mut next = || {
        s = s.wrapping_mul(1664525).wrapping_add(1013904223);
        (s as f64) / 4294967296.0
    };
    let mut out = Vec::with_capacity(500);
    for i in 0..500usize {
        let brand = BRANDS[(next() * 12.0) as usize];
        let adj = ADJS[(next() * 12.0) as usize];
        let noun = NOUNS[(next() * 14.0) as usize];
        let cat = CATS[(next() * 6.0) as usize];
        let price = 24 + (next() * 340.0) as i32;
        let disc = if next() < 0.45 { 15 + (next() * 90.0) as i32 } else { 0 };
        let rating = format!("{:.1}", 4.1 + next() * 0.9);
        let reviews = 18 + (next() * 1400.0) as i32;
        let _badge = next();
        out.push(Rc::new(ShopProduct {
            id: format!("p{i}"),
            brand: format!("{} · {}", brand.to_uppercase(), cat),
            title: format!("{adj} {noun}"),
            price_text: if disc > 0 { format!("${price} (was ${})", price + disc) } else { format!("${price}") },
            rating_text: format!("★ {rating} ({reviews})"),
            hero: format!("{base}/shop-media/photo-{:02}.jpg?p=p{i}", i % 40),
            t1: format!("{base}/shop-media/small-{:02}.jpg?p=p{i}-0", (i * 3) % 48),
            t2: format!("{base}/shop-media/small-{:02}.jpg?p=p{i}-1", (i * 3 + 1) % 48),
            t3: format!("{base}/shop-media/small-{:02}.jpg?p=p{i}-2", (i * 3 + 2) % 48),
        }));
    }
    out
}

#[whisker::main]
fn app() -> Element { render! { Root } }

#[component]
fn product_row(p: Rc<ShopProduct>) -> Element {
    let hero = p.hero.clone();
    let t1 = p.t1.clone();
    let t2 = p.t2.clone();
    let t3 = p.t3.clone();
    let brand = p.brand.clone();
    let title = p.title.clone();
    let price = p.price_text.clone();
    let rating = p.rating_text.clone();
    render! {
        View(style: css!(
            width: percent(100), padding_top: px(14), padding_bottom: px(14), padding_left: px(16), padding_right: px(16),
            display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), background_color: Color::hex(0xFFFFFF),
        )) {
            Image(src: hero, mode: ImageMode::AspectFill, style: css!(width: percent(100), height: px(240), border_radius: px(12), overflow: Overflow::Hidden, background_color: Color::hex(0xF0F0F4)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
                Image(src: t1, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(64), border_radius: px(8), overflow: Overflow::Hidden, background_color: Color::hex(0xF0F0F4)))
                Image(src: t2, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(64), border_radius: px(8), overflow: Overflow::Hidden, background_color: Color::hex(0xF0F0F4)))
                Image(src: t3, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(64), border_radius: px(8), overflow: Overflow::Hidden, background_color: Color::hex(0xF0F0F4)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10))) {
                View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: brand, max_lines: 1u32, style: css!(font_size: px(12), font_weight: FontWeight::Numeric(600), color: Color::hex(0x73737A)))
                    Text(value: title, max_lines: 1u32, style: css!(font_size: px(16), font_weight: FontWeight::Numeric(600), color: Color::hex(0x000000)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(10))) {
                        Text(value: price, style: css!(font_size: px(15), font_weight: FontWeight::Bold, color: Color::hex(0x000000)))
                        Text(value: rating, style: css!(font_size: px(13), color: Color::hex(0x66666D)))
                    }
                }
                View(style: css!(width: px(102), height: px(36), border_radius: px(8), background_color: Color::hex(0x111827), display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center)) {
                    Text(value: "Add to Bag", style: css!(font_size: px(13), font_weight: FontWeight::Numeric(600), color: Color::hex(0xFFFFFF)))
                }
            }
        }
    }
}

#[component]
fn root() -> Element {
    let rows = signal(gen_catalog());
    render! {
        View(style: css!(width: percent(100), height: percent(100), display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(0xFFFFFF))) {
            View(style: css!(width: percent(100), height: px(44), padding_left: px(16), padding_right: px(16), display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween, background_color: Color::hex(0xFFFFFF))) {
                Text(value: "Shop Choppy-LTE (Whisker)", style: css!(font_size: px(17), font_weight: FontWeight::Numeric(600), color: Color::hex(0x000000)))
                Text(value: "Bag: 0", style: css!(font_size: px(13), color: Color::hex(0x8E8E93)))
            }
            List(
                each: move || rows.get(),
                key: |p: &Rc<ShopProduct>| p.id.clone(),
                style: css!(flex_grow: 1.0, width: percent(100)),
                children: move |r: ReadSignal<Rc<ShopProduct>>| {
                    let it = r.get();
                    render! { ProductRow(p: it) }
                },
            )
        }
    }
}
