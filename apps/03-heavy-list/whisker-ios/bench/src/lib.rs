//! Heavy List Benchmark (`03-heavy-list`) — Whisker 0.19.3 port.
//!
//! Renders all 10,000 deterministic rich messages from the bundled `messages.json`
//! using Whisker's built-in virtualized `List` primitive and `whisker_image::Image`
//! backed by bundled local JPEGs.

use serde::Deserialize;
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::OnceLock;
use whisker::css::{
    AlignItems, Color, Css, Display, FlexDirection, FlexWrap, FontWeight, Overflow,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use whisker_image::{Image, ImageMode};

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct Quote {
    author: String,
    excerpt: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct Photos {
    n: usize,
    ratio: f64,
    a: String,
    b: String,
    c: String,
    d: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct LinkCard {
    site: String,
    title: String,
    description: String,
    thumb: String,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct Reaction {
    emoji: String,
    count: i64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
struct Message {
    id: String,
    author: String,
    avatar: String,
    #[serde(rename = "minutesAgo")]
    minutes_ago: i64,
    body: String,
    quote: Option<Quote>,
    photos: Option<Photos>,
    link: Option<LinkCard>,
    reactions: Vec<Reaction>,
}

#[derive(Deserialize)]
struct Feed {
    rows: Vec<Message>,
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
    if dir.is_empty() {
        name.to_owned()
    } else {
        format!("{dir}/{name}")
    }
}

fn load_rows() -> Vec<Rc<Message>> {
    let path = asset_path("messages.json");
    let raw = std::fs::read_to_string(&path).unwrap_or_default();
    let parsed: Feed = serde_json::from_str(&raw).unwrap_or(Feed { rows: Vec::new() });
    parsed.rows.into_iter().map(Rc::new).collect()
}

fn ago(minutes: i64) -> String {
    if minutes < 60 {
        format!("{minutes}m ago")
    } else if minutes < 1440 {
        format!("{}h ago", minutes / 60)
    } else {
        format!("{}d ago", minutes / 1440)
    }
}

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let rows = signal(load_rows());
    let bumps: RwSignal<HashMap<String, i64>> = signal(HashMap::new());
    let count_label = format!("{} messages", rows.with(|r| r.len()));

    render! {
        View(style: css!(
            flex_grow: 1.0,
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            background_color: Color::hex(0xffffff),
        )) {
            View(style: css!(
                height: px(48),
                padding_left: px(16),
                padding_right: px(16),
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                border_bottom_width: px(0.5),
                border_bottom_color: Color::hex(0xE5E5EA),
                background_color: Color::hex(0xffffff),
            )) {
                Text(
                    value: "Heavy list (Whisker)",
                    style: css!(
                        flex_grow: 1.0,
                        font_size: px(17),
                        font_weight: FontWeight::Numeric(600),
                        color: Color::hex(0x000000),
                    ),
                )
                Text(
                    value: count_label,
                    style: css!(
                        font_size: px(13),
                        color: Color::hex(0x8E8E93),
                    ),
                )
            }
            List(
                style: css!(
                    flex_grow: 1.0,
                    min_height: px(0),
                    width: percent(100),
                    background_color: Color::hex(0xffffff),
                ),
                each: move || rows.get(),
                key: |m: &Rc<Message>| m.id.clone(),
                children: move |item: ReadSignal<Rc<Message>>| {
                    render! { MessageRow(item: item, bumps: bumps) }
                },
            )
        }
    }
}

#[component]
fn message_row(item: ReadSignal<Rc<Message>>, bumps: RwSignal<HashMap<String, i64>>) -> Element {
    let m = item.get();
    let avatar_src = asset_path(&m.avatar);
    let author = m.author.clone();
    let time_str = ago(m.minutes_ago);
    let body = m.body.clone();
    let has_quote = m.quote.is_some();
    let quote_opt = Rc::new(m.quote.clone());
    let has_photos = m.photos.is_some();
    let photos_opt = Rc::new(m.photos.clone());
    let has_link = m.link.is_some();
    let link_opt = Rc::new(m.link.clone());
    let has_rx = !m.reactions.is_empty();
    let rx_rc = Rc::new(m.reactions.clone());
    let msg_id = Rc::new(m.id.clone());

    let q_for_child = quote_opt.clone();
    let p_for_child = photos_opt.clone();
    let l_for_child = link_opt.clone();
    let rx_for_child = rx_rc.clone();
    let id_for_child = msg_id.clone();

    render! {
        View(style: css!(
            width: percent(100),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            background_color: Color::hex(0xffffff),
        )) {
            View(style: css!(
                width: percent(100),
                padding_top: px(12),
                padding_bottom: px(12),
                padding_left: px(16),
                padding_right: px(16),
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                gap: px(12),
                align_items: AlignItems::FlexStart,
            )) {
                Image(
                    src: avatar_src,
                    mode: ImageMode::AspectFill,
                    style: css!(
                        width: px(40),
                        height: px(40),
                        flex_shrink: 0.0,
                        border_radius: px(20),
                        background_color: Color::hex(0xE5E5EA),
                        overflow: Overflow::Hidden,
                    ),
                )
                View(style: css!(
                    flex_grow: 1.0,
                    min_width: px(0),
                    display: Display::Flex,
                    flex_direction: FlexDirection::Column,
                )) {
                    View(style: css!(
                        width: percent(100),
                        display: Display::Flex,
                        flex_direction: FlexDirection::Row,
                        align_items: AlignItems::Baseline,
                        gap: px(6),
                    )) {
                        Text(
                            value: author,
                            max_lines: 1u32,
                            style: css!(
                                flex_shrink: 1.0,
                                min_width: px(0),
                                font_size: px(15),
                                font_weight: FontWeight::Numeric(600),
                                color: Color::hex(0x000000),
                            ),
                        )
                        Text(
                            value: time_str,
                            max_lines: 1u32,
                            style: css!(
                                flex_shrink: 0.0,
                                font_size: px(13),
                                color: Color::hex(0x8E8E93),
                            ),
                        )
                    }

                    Show(when: move || has_quote) {
                        QuoteBox(quote: q_for_child.as_ref().clone().unwrap())
                    }

                    Text(
                        value: body,
                        style: css!(
                            margin_top: px(6),
                            font_size: px(16),
                            color: Color::hex(0x000000),
                        ),
                    )

                    Show(when: move || has_photos) {
                        PhotoBox(photos: p_for_child.as_ref().clone().unwrap())
                    }

                    Show(when: move || has_link) {
                        LinkBox(link: l_for_child.as_ref().clone().unwrap())
                    }

                    Show(when: move || has_rx) {
                        ReactionsRow(
                            msg_id: id_for_child.as_ref().clone(),
                            reactions: rx_for_child.as_ref().clone(),
                            bumps: bumps,
                        )
                    }
                }
            }
            View(style: css!(
                height: px(0.5),
                margin_left: px(68),
                background_color: Color::hex(0xE5E5EA),
            ))
        }
    }
}

#[component]
fn quote_box(quote: Quote) -> Element {
    let author = quote.author.clone();
    let excerpt = quote.excerpt.clone();
    render! {
        View(style: css!(
            margin_top: px(6),
            width: percent(100),
            padding: px(8),
            border_left_width: px(3),
            border_left_color: Color::hex(0xC7C7CC),
            border_radius: px(8),
            background_color: Color::hex(0xF2F2F7),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
        )) {
            Text(
                value: author,
                style: css!(
                    font_size: px(13),
                    font_weight: FontWeight::Numeric(600),
                    color: Color::hex(0x3C3C43),
                ),
            )
            Text(
                value: excerpt,
                max_lines: 2u32,
                style: css!(
                    font_size: px(13),
                    color: Color::hex(0x3C3C43),
                ),
            )
        }
    }
}

#[component]
fn photo_box(photos: Photos) -> Element {
    let single = photos.n == 1;
    let src_a1 = asset_path(&photos.a);
    let src_a2 = src_a1.clone();
    let src_b = asset_path(&photos.b);
    render! {
        View(style: css!(
            margin_top: px(8),
            width: percent(100),
            border_radius: px(12),
            overflow: Overflow::Hidden,
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
        )) {
            Show(when: move || single) {
                SinglePhoto(src: src_a1.clone())
            }
            Show(when: move || !single) {
                DoublePhoto(src_a: src_a2.clone(), src_b: src_b.clone())
            }
        }
    }
}

#[component]
fn single_photo(src: String) -> Element {
    let src = src.clone();
    render! {
        Image(
            src: src,
            mode: ImageMode::AspectFill,
            style: css!(
                width: percent(100),
                height: px(200),
                background_color: Color::hex(0xE5E5EA),
            ),
        )
    }
}

#[component]
fn double_photo(src_a: String, src_b: String) -> Element {
    let src_a = src_a.clone();
    let src_b = src_b.clone();
    render! {
        View(style: css!(
            width: percent(100),
            display: Display::Flex,
            flex_direction: FlexDirection::Row,
            gap: px(4),
        )) {
            Image(
                src: src_a,
                mode: ImageMode::AspectFill,
                style: css!(
                    flex_grow: 1.0,
                    min_width: px(0),
                    height: px(160),
                    background_color: Color::hex(0xE5E5EA),
                ),
            )
            Image(
                src: src_b,
                mode: ImageMode::AspectFill,
                style: css!(
                    flex_grow: 1.0,
                    min_width: px(0),
                    height: px(160),
                    background_color: Color::hex(0xE5E5EA),
                ),
            )
        }
    }
}

#[component]
fn link_box(link: LinkCard) -> Element {
    let thumb = asset_path(&link.thumb);
    let site = link.site.clone();
    let title = link.title.clone();
    let desc = link.description.clone();
    render! {
        View(style: Css::new()
            .margin_top(px(8))
            .width(percent(100))
            .border_top_width(px(0.5))
            .border_bottom_width(px(0.5))
            .border_left_width(px(0.5))
            .border_right_width(px(0.5))
            .border_top_color(Color::hex(0xD1D1D6))
            .border_bottom_color(Color::hex(0xD1D1D6))
            .border_left_color(Color::hex(0xD1D1D6))
            .border_right_color(Color::hex(0xD1D1D6))
            .border_radius(px(12))
            .overflow(Overflow::Hidden)
            .display(Display::Flex)
            .flex_direction(FlexDirection::Column)
        ) {
            Image(
                src: thumb,
                mode: ImageMode::AspectFill,
                style: css!(
                    width: percent(100),
                    height: px(140),
                    background_color: Color::hex(0xE5E5EA),
                ),
            )
            View(style: css!(
                padding: px(10),
                display: Display::Flex,
                flex_direction: FlexDirection::Column,
            )) {
                Text(
                    value: site,
                    style: css!(font_size: px(12), color: Color::hex(0x8E8E93)),
                )
                Text(
                    value: title,
                    max_lines: 2u32,
                    style: css!(
                        font_size: px(15),
                        font_weight: FontWeight::Numeric(600),
                        color: Color::hex(0x000000),
                    ),
                )
                Text(
                    value: desc,
                    max_lines: 2u32,
                    style: css!(font_size: px(13), color: Color::hex(0x3C3C43)),
                )
            }
        }
    }
}

#[component]
fn reactions_row(
    msg_id: String,
    reactions: Vec<Reaction>,
    bumps: RwSignal<HashMap<String, i64>>,
) -> Element {
    let rx_rc = Rc::new(reactions.clone());
    let id_rc = Rc::new(msg_id.clone());
    render! {
        View(style: css!(
            margin_top: px(8),
            display: Display::Flex,
            flex_direction: FlexDirection::Row,
            flex_wrap: FlexWrap::Wrap,
            gap: px(6),
        )) {
            ForEach(
                each: move || rx_rc.as_ref().clone(),
                key: |r: &Reaction| r.emoji.clone(),
                children: move |r: ReadSignal<Reaction>| {
                    let rx = r.get();
                    let k = format!("{}:{}", id_rc, rx.emoji);
                    let k_tap = k.clone();
                    let base = rx.count;
                    render! {
                        View(
                            style: css!(
                                display: Display::Flex,
                                flex_direction: FlexDirection::Row,
                                align_items: AlignItems::Center,
                                gap: px(4),
                                height: px(28),
                                padding_left: px(10),
                                padding_right: px(10),
                                border_radius: px(14),
                                background_color: Color::hex(0xF2F2F7),
                            ),
                            on_tap: move |_| {
                                bumps.update(|map| {
                                    *map.entry(k_tap.clone()).or_insert(0) += 1;
                                });
                            },
                        ) {
                            Text(value: rx.emoji.clone(), style: css!(font_size: px(14)))
                            Text(
                                value: computed(move || {
                                    let extra = bumps.with(|m| *m.get(&k).unwrap_or(&0));
                                    format!("{}", base + extra)
                                }),
                                style: css!(
                                    font_size: px(13),
                                    font_weight: FontWeight::Numeric(600),
                                    color: Color::hex(0x3C3C43),
                                ),
                            )
                        }
                    }
                },
            )
        }
    }
}
