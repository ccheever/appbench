use std::time::{Duration, Instant};
use whisker::css::{
    AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent, Overflow, PositionKind,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;

const PALETTE: [u32; 8] = [
    0xEF476F, 0xF78C6B, 0xFFD166, 0x06D6A0,
    0x118AB2, 0x8338EC, 0xFF5CA8, 0x3A86FF,
];

#[derive(Clone, PartialEq)]
struct Ball {
    id: usize,
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
    d: f32,
    color: u32,
}

struct Lcg(u32);
impl Lcg {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.0 as f32) / 4294967296.0
    }
}

fn init_balls(n: usize, w: f32, h: f32) -> Vec<Ball> {
    let mut rng = Lcg(49975);
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let d = 28.0 + (rng.next() * 24.0).floor();
        let x = rng.next() * (w - d).max(1.0);
        let y = rng.next() * (h - d).max(1.0);
        let spd = 90.0 + rng.next() * 170.0;
        let ang = rng.next() * std::f32::consts::TAU;
        out.push(Ball {
            id: i,
            x,
            y,
            vx: ang.cos() * spd,
            vy: ang.sin() * spd,
            d,
            color: PALETTE[i & 7],
        });
    }
    out
}

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let env_n = std::env::var("BENCH_BALLS")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(250);

    let arena_w: f32 = 390.0;
    let arena_h: f32 = 740.0;
    let count = signal(env_n);
    let balls = signal(init_balls(env_n, arena_w, arena_h));

    spawn_local(async move {
        let mut last = Instant::now();
        loop {
            run_blocking(|| std::thread::sleep(Duration::from_millis(8))).await;
            let now = Instant::now();
            let dt = now.duration_since(last).as_secs_f32().min(0.033);
            last = now;
            balls.update(|list| {
                for b in list.iter_mut() {
                    b.x += b.vx * dt;
                    b.y += b.vy * dt;
                    let max_x = (arena_w - b.d).max(1.0);
                    let max_y = (arena_h - b.d).max(1.0);
                    if b.x < 0.0 {
                        b.x = 0.0;
                        b.vx = b.vx.abs();
                    } else if b.x > max_x {
                        b.x = max_x;
                        b.vx = -b.vx.abs();
                    }
                    if b.y < 0.0 {
                        b.y = 0.0;
                        b.vy = b.vy.abs();
                    } else if b.y > max_y {
                        b.y = max_y;
                        b.vy = -b.vy.abs();
                    }
                }
            });
        }
    });

    let presets: Vec<usize> = vec![100, 250, 500, 1000, 2000];

    render! {
        View(style: css!(
            width: percent(100),
            height: percent(100),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            background_color: Color::hex(0xF7F7FA),
        )) {
            View(style: css!(
                width: percent(100),
                height: px(48),
                padding_left: px(12),
                padding_right: px(12),
                background_color: Color::hex(0xFFFFFF),
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                gap: px(6),
            )) {
                Text(
                    value: computed(move || format!("Whisker · {}", count.get())),
                    style: css!(
                        font_size: px(14),
                        font_weight: FontWeight::Bold,
                        color: Color::hex(0x111827),
                        width: px(120),
                    ),
                )
                ForEach(
                    each: move || presets.clone(),
                    key: |n: &usize| *n,
                    children: move |n_sig: ReadSignal<usize>| {
                        let n = n_sig.get();
                        render! {
                            View(
                                style: css!(
                                    flex_grow: 1.0,
                                    height: px(32),
                                    background_color: Color::hex(0xECEEF2),
                                    border_radius: px(6),
                                    display: Display::Flex,
                                    align_items: AlignItems::Center,
                                    justify_content: JustifyContent::Center,
                                ),
                                on_tap: move |_| {
                                    count.set(n);
                                    balls.set(init_balls(n, arena_w, arena_h));
                                },
                            ) {
                                Text(
                                    value: format!("{n}"),
                                    style: css!(
                                        font_size: px(12),
                                        font_weight: FontWeight::Numeric(600),
                                        color: Color::hex(0x111827),
                                    ),
                                )
                            }
                        }
                    },
                )
            }
            View(style: css!(
                flex_grow: 1.0,
                width: percent(100),
                position: PositionKind::Relative,
                overflow: Overflow::Hidden,
                background_color: Color::hex(0xF7F7FA),
            )) {
                ForEach(
                    each: move || balls.get(),
                    key: |b: &Ball| b.id,
                    children: move |b_sig: ReadSignal<Ball>| {
                        let init = b_sig.get();
                        let d = init.d;
                        let col = init.color;
                        render! {
                            View(style: computed(move || {
                                let b = b_sig.get();
                                css!(
                                    position: PositionKind::Absolute,
                                    left: px(b.x),
                                    top: px(b.y),
                                    width: px(d),
                                    height: px(d),
                                    border_radius: px(d * 0.5),
                                    background_color: Color::hex(col),
                                )
                            })) {}
                        }
                    },
                )
            }
        }
    }
}
