use serde::Deserialize;
use std::rc::Rc;
use std::sync::OnceLock;
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent, Overflow};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use whisker_image::{Image, ImageMode};

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct XRow {
    id: String,
    index: usize,
    kind: String,
    badge: String,
    author: String,
    handle: String,
    avatar: String,
    #[serde(rename = "minutesAgo")]
    minutes_ago: i64,
    title: String,
    body: String,
    sub: String,
    img1: String,
    img2: String,
    img3: String,
    img4: String,
}

#[derive(Deserialize)]
struct Feed {
    rows: Vec<XRow>,
}

fn bundle_root() -> &'static str {
    static ROOT: OnceLock<String> = OnceLock::new();
    ROOT.get_or_init(|| {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_string_lossy().into_owned()))
            .unwrap_or_default()
    })
}

fn asset_path(name: &str) -> String {
    let dir = bundle_root();
    if dir.is_empty() { name.to_owned() } else { format!("{dir}/{name}") }
}

fn load_rows() -> Vec<Rc<XRow>> {
    let raw = std::fs::read_to_string(asset_path("xheavy.json")).unwrap_or_default();
    let parsed: Feed = serde_json::from_str(&raw).unwrap_or(Feed { rows: Vec::new() });
    parsed.rows.into_iter().map(Rc::new).collect()
}

fn ago(m: i64) -> String {
    if m < 60 { format!("{m}m") } else if m < 1440 { format!("{}h", m / 60) } else { format!("{}d", m / 1440) }
}

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn photo_box(src: String) -> Element {
    let src = src.clone();
    render! {
        Image(src: src, mode: ImageMode::AspectFill, style: css!(width: percent(100), height: px(260), border_radius: px(12), overflow: Overflow::Hidden))
    }
}

#[component]
fn strip_box(a: String, b: String, c: String) -> Element {
    let a = a.clone();
    let b = b.clone();
    let c = c.clone();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
            Image(src: a, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(110), border_radius: px(8), overflow: Overflow::Hidden))
            Image(src: b, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(110), border_radius: px(8), overflow: Overflow::Hidden))
            Image(src: c, mode: ImageMode::AspectFill, style: css!(flex_grow: 1.0, height: px(110), border_radius: px(8), overflow: Overflow::Hidden))
        }
    }
}

#[component]
fn row_card(row: Rc<XRow>) -> Element {
    let av = asset_path(&row.avatar);
    let author = row.author.clone();
    let badge = row.badge.clone();
    let meta = format!("{} · {}", row.handle, ago(row.minutes_ago));
    let has_photo = matches!(row.kind.as_str(), "photo" | "shader" | "glass" | "video" | "map" | "canvas") && !row.img1.is_empty();
    let p1 = Rc::new(if has_photo { asset_path(&row.img1) } else { String::new() });
    let is_strip = matches!(row.kind.as_str(), "thumbs" | "carousel" | "filmstrip" | "motion");
    let s1 = Rc::new(if is_strip && !row.img1.is_empty() { asset_path(&row.img1) } else { String::new() });
    let s2 = Rc::new(if is_strip && !row.img2.is_empty() { asset_path(&row.img2) } else { String::new() });
    let s3 = Rc::new(if is_strip && !row.img3.is_empty() { asset_path(&row.img3) } else { String::new() });
    let body_bg = if row.kind == "code" { 0x111827u32 } else if row.kind == "live" { 0xEFF6FFu32 } else { 0xF2F2F7u32 };
    let body_fg = if row.kind == "code" { 0xE5E7EBu32 } else if row.kind == "live" { 0x1D4ED8u32 } else { 0x1C1C1Eu32 };
    let summary = if !row.title.is_empty() && !row.body.is_empty() {
        format!("{}\n{}", row.title, row.body)
    } else if !row.title.is_empty() {
        row.title.clone()
    } else {
        row.body.clone()
    };

    render! {
        View(style: css!(
            width: percent(100),
            padding_top: px(14),
            padding_bottom: px(14),
            padding_left: px(16),
            padding_right: px(16),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            gap: px(10),
            background_color: Color::hex(0xFFFFFF),
        )) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10))) {
                Image(src: av, mode: ImageMode::AspectFill, style: css!(width: px(36), height: px(36), border_radius: px(18), overflow: Overflow::Hidden))
                View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: author, max_lines: 1u32, style: css!(font_size: px(15), font_weight: FontWeight::Numeric(600), color: Color::hex(0x000000)))
                    Text(value: meta, max_lines: 1u32, style: css!(font_size: px(13), color: Color::hex(0x8E8E93)))
                }
                Text(value: badge, style: css!(font_size: px(11), font_weight: FontWeight::Numeric(600), color: Color::hex(0x8E8E93)))
            }
            Show(when: move || has_photo) {
                PhotoBox(src: p1.as_ref().clone())
            }
            Show(when: move || is_strip) {
                StripBox(a: s1.as_ref().clone(), b: s2.as_ref().clone(), c: s3.as_ref().clone())
            }
            View(style: css!(padding_top: px(10), padding_bottom: px(10), padding_left: px(12), padding_right: px(12), border_radius: px(10), background_color: Color::hex(body_bg))) {
                Text(value: summary, max_lines: 6u32, style: css!(font_size: px(13), color: Color::hex(body_fg)))
            }
        }
    }
}

#[component]
fn root() -> Element {
    let rows = signal(load_rows());

    render! {
        View(style: css!(
            width: percent(100),
            height: percent(100),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            background_color: Color::hex(0xFFFFFF),
        )) {
            View(style: css!(
                width: percent(100),
                height: px(44),
                padding_left: px(16),
                padding_right: px(16),
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                justify_content: JustifyContent::SpaceBetween,
                background_color: Color::hex(0xFFFFFF),
            )) {
                Text(value: "Extra Heavy", style: css!(font_size: px(17), font_weight: FontWeight::Numeric(600), color: Color::hex(0x000000)))
                Text(value: "Live: on", style: css!(font_size: px(13), color: Color::hex(0x8E8E93)))
            }
            List(
                each: move || rows.get(),
                key: |r: &Rc<XRow>| r.id.clone(),
                style: css!(flex_grow: 1.0, width: percent(100)),
                children: move |r: ReadSignal<Rc<XRow>>| {
                    let it = r.get();
                    render! { RowCard(row: it) }
                },
            )
        }
    }
}
