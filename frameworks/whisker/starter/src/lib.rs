//! Whisker Hello — a Whisker app.

use whisker::css::{
    AlignItems, Color, ColorStop, Display, FlexDirection, FontWeight, Gradient,
    JustifyContent, LinearDirection,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;

// `#[whisker::main]` is the app entry point. Keep it thin — it just
// mounts the root component. Whisker provides the root `page` element
// for you, so `app()` (and your components) just return an `Element`.
#[whisker::main]
fn app() -> Element {
    render! {
        Root
    }
}

/// The full-screen background. Whisker wraps whatever `Root` returns in
/// the root `page`, so this `View` just needs `flex_grow: 1.0` to fill it.
#[component]
fn root() -> Element {
    render! {
        // Styles use the typed `css!` macro: field names map to CSS
        // properties and values are checked at compile time.
        View(style: css!(
            flex_grow: 1.0,
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            justify_content: JustifyContent::Center,
            align_items: AlignItems::Center,
            padding: px(24),
            background_color: Color::hex(0x0b0b0f),
        )) {
            Counter
        }
    }
}

/// Owns the count. `whisker run` hot-reloads only the components you edit
/// and rebuilds them from scratch, so state lives above the components you
/// iterate on: edit `Card` and the count survives.
#[component]
fn counter() -> Element {
    // `signal` returns a reactive handle holding state. Anything that
    // reads it (like the `computed` in `Card`) re-runs and repaints when
    // it changes.
    let count = signal(0);

    render! {
        Card(count: count)
    }
}

/// The card you see on screen — edit it and save.
#[component]
fn card(count: RwSignal<i32>) -> Element {
    render! {
        // A card: column layout, padding, rounded corners, plus a gap and
        // a typed linear-gradient background.
        View(style: css!(
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            padding: px(32),
            border_radius: px(20),
            gap: px(6),
            background_image: Gradient::Linear {
                direction: LinearDirection::Angle(135.deg().into()),
                stops: vec![
                    ColorStop::at(Color::hex(0x7c5cff), percent(0)),
                    ColorStop::at(Color::hex(0x4e9bff), percent(100)),
                ],
            },
        )) {
            Text(
                value: "Whisker Hello",
                style: css!(
                    color: Color::hex(0xffffff),
                    font_size: px(22),
                    font_weight: FontWeight::Bold,
                    letter_spacing: px(0.5),
                ),
            )
            Text(
                value: "Tap +1, then edit `Card` and save. The count survives hot reload.",
                style: css!(color: Color::rgba(255, 255, 255, 0.85), font_size: px(13)),
            )
            Text(
                value: computed(move || format!("{}", count.get())),
                style: css!(
                    color: Color::hex(0xffffff),
                    font_size: px(56),
                    font_weight: FontWeight::Numeric(800),
                    margin_top: px(12),
                ),
            )
            // A horizontal row; `gap` separates the two buttons.
            View(style: css!(
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                margin_top: px(16),
                gap: px(12),
            )) {
                Button(label: "-1", delta: -1, count: count)
                Button(label: "+1", delta: 1, count: count)
            }
        }
    }
}

/// A small reusable button. Passing the `count` signal in as a prop lets
/// it update state owned by `Counter`.
#[component]
fn button(label: &'static str, delta: i32, count: RwSignal<i32>) -> Element {
    render! {
        View(
            style: css!(
                border_radius: px(12),
                background_color: Color::rgba(255, 255, 255, 0.18),
                padding: (px(12), px(22)),
            ),
            on_tap: move |_| count.set(count.get() + delta),
        ) {
            Text(
                value: label,
                style: css!(
                    color: Color::hex(0xffffff),
                    font_size: px(18),
                    font_weight: FontWeight::Numeric(600),
                ),
            )
        }
    }
}
