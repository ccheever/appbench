use std::time::{Duration, Instant};
use whisker::css::{
    AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent, Overflow, PositionKind,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;

const PALETTE: [(f32, f32, f32); 8] = [
    (239.0, 71.0, 111.0), (247.0, 140.0, 107.0), (255.0, 209.0, 102.0), (6.0, 214.0, 160.0),
    (17.0, 138.0, 178.0), (131.0, 56.0, 236.0), (255.0, 92.0, 168.0), (58.0, 134.0, 255.0),
];

#[derive(Clone, PartialEq)]
struct ProjCube {
    id: usize,
    x: f32,
    y: f32,
    s: f32,
    color: u32,
}

fn project_cubes(n: usize, t: f32, w: f32, h: f32) -> Vec<ProjCube> {
    let side = (n as f64).cbrt().ceil().max(1.0) as usize;
    let half = (side as f32 - 1.0) * 0.5;
    let cam_dist = side as f32 * 2.4 * 1.45 + 6.0;
    let focal = h / (2.0 * (25.0_f32.to_radians()).tan());
    let c_cam = (t * 0.25).cos();
    let s_cam = (t * 0.25).sin();
    let mut items: Vec<(f32, ProjCube)> = Vec::with_capacity(n);
    for i in 0..n {
        let gx = (i % side) as f32;
        let gy = ((i / side) % side) as f32;
        let gz = (i / (side * side)) as f32;
        let ox = (gx - half) * 2.4;
        let oy = (gy - half) * 2.4;
        let oz = (gz - half) * 2.4;
        let rx = ox * c_cam + oz * s_cam;
        let rz = -ox * s_cam + oz * c_cam + cam_dist;
        let inv = focal / rz.max(0.5);
        let size = (inv * 1.0).clamp(4.0, 64.0);
        let sx = w * 0.5 + rx * inv - size * 0.5;
        let sy = h * 0.5 - oy * inv - size * 0.5;
        let wx = 0.6 + (i % 7) as f32 * 0.17;
        let wy = 0.8 + (i % 5) as f32 * 0.21;
        let shade = 0.35 + 0.65 * ((t * wx).sin() * 0.5 + 0.5) * ((t * wy).cos().abs() * 0.6 + 0.4);
        let (r, g, b) = PALETTE[i & 7];
        let hex = (((r * shade) as u32) << 16) | (((g * shade) as u32) << 8) | ((b * shade) as u32);
        items.push((rz, ProjCube { id: i, x: sx, y: sy, s: size, color: hex }));
    }
    items.sort_by(|a, b| b.0.total_cmp(&a.0));
    items.into_iter().map(|(_, c)| c).collect()
}

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let env_n = std::env::var("BENCH_CUBES")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(250);
    let count = signal(env_n);
    let cubes = signal(project_cubes(env_n, 0.0, 390.0, 740.0));

    spawn_local(async move {
        let start = Instant::now();
        loop {
            run_blocking(|| std::thread::sleep(Duration::from_millis(8))).await;
            let t = start.elapsed().as_secs_f32();
            let n = count.get();
            cubes.set(project_cubes(n, t, 390.0, 740.0));
        }
    });

    let presets: Vec<usize> = vec![250, 1000, 2500, 5000];
    render! {
        View(style: css!(
            width: percent(100),
            height: percent(100),
            display: Display::Flex,
            flex_direction: FlexDirection::Column,
            background_color: Color::hex(0x0D121C),
        )) {
            View(style: css!(
                width: percent(100),
                height: px(48),
                padding_left: px(12),
                padding_right: px(12),
                background_color: Color::hex(0x141418),
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                align_items: AlignItems::Center,
                gap: px(6),
            )) {
                Text(
                    value: computed(move || format!("Whisker · {}", count.get())),
                    style: css!(
                        font_size: px(13),
                        font_weight: FontWeight::Bold,
                        color: Color::hex(0xFFFFFF),
                        width: px(135),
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
                                    background_color: Color::hex(0x383842),
                                    border_radius: px(6),
                                    display: Display::Flex,
                                    align_items: AlignItems::Center,
                                    justify_content: JustifyContent::Center,
                                ),
                                on_tap: move |_| { count.set(n); },
                            ) {
                                Text(
                                    value: format!("{n}"),
                                    style: css!(
                                        font_size: px(12),
                                        font_weight: FontWeight::Numeric(600),
                                        color: Color::hex(0xFFFFFF),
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
                background_color: Color::hex(0x0D121C),
            )) {
                ForEach(
                    each: move || cubes.get(),
                    key: |c: &ProjCube| c.id,
                    children: move |c_sig: ReadSignal<ProjCube>| {
                        render! {
                            View(style: computed(move || {
                                let c = c_sig.get();
                                css!(
                                    position: PositionKind::Absolute,
                                    left: px(c.x),
                                    top: px(c.y),
                                    width: px(c.s),
                                    height: px(c.s),
                                    border_radius: px(2.0),
                                    background_color: Color::hex(c.color),
                                )
                            })) {}
                        }
                    },
                )
            }
        }
    }
}
