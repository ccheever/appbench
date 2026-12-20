//! PocketLaunch — AppBench app #01 built with Whisker.

use serde::{Deserialize, Serialize};
use whisker::css::{AlignItems, Color, Display, FlexDirection, FlexWrap, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::JsCast;

const REGIONS: [&str; 5] = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

// ---------- Data model ----------

#[derive(Clone, Debug, PartialEq, Default, Deserialize)]
#[serde(default)]
pub struct Summary {
    pub operational: u32,
    pub degraded: u32,
    pub maintenance: u32,
}

#[derive(Clone, Debug, PartialEq, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ServiceItem {
    pub id: String,
    pub service: String,
    pub region: String,
    pub state: String,
    pub latency_ms: u32,
    pub uptime_pct: f64,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Status {
    pub generated_at: String,
    pub season_id: String,
    pub summary: Summary,
    pub items: Vec<ServiceItem>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LogEntry {
    pub seq: usize,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    theme: String,
    density: String,
    default_region: String,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { theme: "light".into(), density: "comfortable".into(), default_region: "all".into() }
    }
}

#[derive(Clone, Copy)]
pub struct St {
    tab: RwSignal<&'static str>,
    filter: RwSignal<String>,
    default_region: RwSignal<String>,
    dark: RwSignal<bool>,
    compact: RwSignal<bool>,
    status: RwSignal<Option<Status>>,
    loading: RwSignal<bool>,
    error: RwSignal<String>,
    log: RwSignal<Vec<LogEntry>>,
    pings: RwSignal<u32>,
    base: RwSignal<String>,
    nonce: RwSignal<String>,
}

#[derive(Clone, Copy, PartialEq)]
pub struct Th {
    dark: bool,
    compact: bool,
    bg: u32,
    surface: u32,
    raised: u32,
    text: u32,
    muted: u32,
    accent: u32,
    on_accent: u32,
}

impl Th {
    fn new(dark: bool, compact: bool) -> Self {
        if dark {
            Th { dark, compact, bg: 0x0b1120, surface: 0x172033, raised: 0x273449, text: 0xf1f5f9, muted: 0xaab6c8, accent: 0x818cf8, on_accent: 0x0b1120 }
        } else {
            Th { dark, compact, bg: 0xf1f5f9, surface: 0xffffff, raised: 0xe2e8f0, text: 0x0f172a, muted: 0x475569, accent: 0x4338ca, on_accent: 0xffffff }
        }
    }
    fn pad(&self) -> i32 {
        if self.compact { 8 } else { 18 }
    }
    fn gap(&self) -> i32 {
        if self.compact { 6 } else { 12 }
    }
}

fn pill_colors(state: &str, dark: bool) -> (u32, u32) {
    match (state, dark) {
        ("operational", false) => (0xdcfce7, 0x166534),
        ("operational", true) => (0x14532d, 0xbbf7d0),
        ("degraded", false) => (0xfef3c7, 0x92400e),
        ("degraded", true) => (0x78350f, 0xfde68a),
        ("maintenance", false) => (0xdbeafe, 0x1e40af),
        ("maintenance", true) => (0x1e3a8a, 0xbfdbfe),
        (_, false) => (0xe2e8f0, 0x334155),
        (_, true) => (0x334155, 0xe2e8f0),
    }
}

fn region_label(r: &str) -> &str {
    if r == "all" { "All" } else { r }
}

// ---------- Side effects ----------

fn log(st: St, text: String) {
    let mut v = st.log.get();
    let seq = v.len() + 1;
    v.insert(0, LogEntry { seq, text });
    st.log.set(v);
}

fn save_settings(st: St) {
    let s = Settings {
        theme: if st.dark.get() { "dark".into() } else { "light".into() },
        density: if st.compact.get() { "compact".into() } else { "comfortable".into() },
        default_region: st.default_region.get(),
    };
    let json = serde_json::to_string(&s).unwrap_or_default();
    #[cfg(target_arch = "wasm32")]
    if let Some(ls) = web_sys::window().and_then(|w| w.local_storage().ok().flatten()) {
        let _ = ls.set_item("pocketlaunch.settings", &json);
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = std::fs::write(settings_path(), json);
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn settings_path() -> std::path::PathBuf {
    let dir = std::env::var("HOME").map(std::path::PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    dir.join(".pocketlaunch-settings.json")
}

fn load_settings() -> Settings {
    #[cfg(target_arch = "wasm32")]
    let raw = web_sys::window()
        .and_then(|w| w.local_storage().ok().flatten())
        .and_then(|ls| ls.get_item("pocketlaunch.settings").ok().flatten());
    #[cfg(not(target_arch = "wasm32"))]
    let raw = std::fs::read_to_string(settings_path()).ok();
    let mut s: Settings = raw.and_then(|r| serde_json::from_str(&r).ok()).unwrap_or_default();
    if !REGIONS.contains(&s.default_region.as_str()) {
        s.default_region = "all".into();
    }
    s
}

#[cfg(target_arch = "wasm32")]
fn env_config() -> (String, String) {
    let search = web_sys::window().and_then(|w| w.location().search().ok()).unwrap_or_default();
    let mut base = "http://127.0.0.1:4747".to_string();
    let mut nonce = "dev-local".to_string();
    for pair in search.trim_start_matches('?').split('&') {
        let mut kv = pair.splitn(2, '=');
        let (k, v) = (kv.next().unwrap_or(""), kv.next().unwrap_or(""));
        let v: String = js_sys::decode_uri_component(v).map(|s| s.into()).unwrap_or_else(|_| v.to_string());
        if v.is_empty() {
            continue;
        }
        match k {
            "fixtureBaseUrl" | "APPBENCH_FIXTURE_BASE_URL" => base = v,
            "runNonce" | "APPBENCH_RUN_NONCE" => nonce = v,
            _ => {}
        }
    }
    (base.trim_end_matches('/').to_string(), nonce)
}

#[cfg(not(target_arch = "wasm32"))]
fn env_config() -> (String, String) {
    let base = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
    let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
    (base.trim_end_matches('/').to_string(), nonce)
}

fn apply_body(st: St, body: Option<String>) {
    st.loading.set(false);
    match body.and_then(|b| serde_json::from_str::<Status>(&b).ok()) {
        Some(s) => {
            st.status.set(Some(s));
            st.error.set(String::new());
        }
        None => st.error.set("Unable to load status from the fixture server.".into()),
    }
}

#[cfg(target_arch = "wasm32")]
fn fetch_status(st: St) {
    st.loading.set(true);
    let url = format!("{}/api/v1/pocket/status", st.base.get());
    let nonce = st.nonce.get();
    wasm_bindgen_futures::spawn_local(async move {
        let body = async {
            let opts = web_sys::RequestInit::new();
            opts.set_method("GET");
            opts.set_mode(web_sys::RequestMode::Cors);
            let req = web_sys::Request::new_with_str_and_init(&url, &opts).ok()?;
            req.headers().set("X-AppBench-Run-Nonce", &nonce).ok()?;
            let win = web_sys::window()?;
            let resp = wasm_bindgen_futures::JsFuture::from(win.fetch_with_request(&req)).await.ok()?;
            let resp: web_sys::Response = resp.dyn_into().ok()?;
            if !resp.ok() {
                return None;
            }
            let text = wasm_bindgen_futures::JsFuture::from(resp.text().ok()?).await.ok()?;
            text.as_string()
        }
        .await;
        apply_body(st, body);
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn fetch_status(st: St) {
    st.loading.set(true);
    let url = format!("{}/api/v1/pocket/status", st.base.get());
    let nonce = st.nonce.get();
    let disp = runtime_dispatcher();
    std::thread::spawn(move || {
        let body = ureq::get(&url)
            .set("X-AppBench-Run-Nonce", &nonce)
            .call()
            .ok()
            .and_then(|r| r.into_string().ok());
        disp.dispatch(move || apply_body(st, body));
    });
}

// ---------- UI ----------

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let saved = load_settings();
    let (base, nonce) = env_config();
    let st = St {
        tab: signal("overview"),
        filter: signal(saved.default_region.clone()),
        default_region: signal(saved.default_region.clone()),
        dark: signal(saved.theme == "dark"),
        compact: signal(saved.density == "compact"),
        status: signal(None),
        loading: signal(true),
        error: signal(String::new()),
        log: signal(Vec::new()),
        pings: signal(0u32),
        base: signal(base),
        nonce: signal(nonce),
    };
    on_mount(move || fetch_status(st));
    // Single keyed item: theme/density change swaps exactly one shell (no duplicate ids in DOM).
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
            ForEach(
                each: move || vec![(st.dark.get(), st.compact.get())],
                key: |k: &(bool, bool)| *k,
                children: move |k: ReadSignal<(bool, bool)>| {
                    let (d, c) = k.get();
                    let t = Th::new(d, c);
                    render! { Shell(st: st, t: t) }
                },
            )
        }
    }
}

#[component]
fn shell(st: St, t: Th) -> Element {
    render! {
        View(
            style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(t.bg), padding: px(20), gap: px(16)),
            accessibility: Accessibility::new().identifier("app-root"),
        ) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: "PocketLaunch", style: css!(color: Color::hex(t.text), font_size: px(26), font_weight: FontWeight::Bold))
                    Text(
                        value: computed(move || match st.status.get() {
                            Some(s) => format!("Season {} · generated {}", s.season_id, s.generated_at),
                            None => "Connecting to status service…".to_string(),
                        }),
                        style: css!(color: Color::hex(t.muted), font_size: px(13)),
                    )
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(4), padding: px(4), border_radius: px(14), background_color: Color::hex(t.raised))) {
                    Tab(st: st, t: t, key: "overview", label: "Overview", id: "tab-overview")
                    Tab(st: st, t: t, key: "activity", label: "Activity", id: "tab-activity")
                    Tab(st: st, t: t, key: "settings", label: "Settings", id: "tab-settings")
                }
            }
            ForEach(
                each: move || vec![st.tab.get()],
                key: |k: &&'static str| *k,
                children: move |k: ReadSignal<&'static str>| match k.get() {
                    "activity" => render! { Activity(st: st, t: t) },
                    "settings" => render! { SettingsTab(st: st, t: t) },
                    _ => render! { Overview(st: st, t: t) },
                },
            )
        }
    }
}

#[component]
fn tab(st: St, t: Th, key: &'static str, label: &'static str, id: &'static str) -> Element {
    render! {
        View(
            style: css!(display: Display::Flex, flex_direction: FlexDirection::Row),
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                if st.tab.get() != key {
                    st.tab.set(key);
                    log(st, format!("Switched to {label} tab"));
                }
            },
        ) {
            ForEach(
                each: move || vec![st.tab.get() == key],
                key: |a: &bool| *a,
                children: move |a: ReadSignal<bool>| {
                    let on = a.get();
                    let (bg, fg) = if on { (t.accent, t.on_accent) } else { (t.raised, t.text) };
                    render! {
                        View(style: css!(padding: (px(12), px(18)), border_radius: px(10), background_color: Color::hex(bg))) {
                            Text(value: label, style: css!(color: Color::hex(fg), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                },
            )
        }
    }
}

#[component]
fn overview(st: St, t: Th) -> Element {
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, gap: px(12))) {
                Kpi(st: st, t: t, kind: "operational", label: "Operational", id: "kpi-operational")
                Kpi(st: st, t: t, kind: "degraded", label: "Degraded", id: "kpi-degraded")
                Kpi(st: st, t: t, kind: "maintenance", label: "Maintenance", id: "kpi-maintenance")
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, gap: px(8))) {
                Chip(st: st, t: t, region: "all", settings: false)
                Chip(st: st, t: t, region: "us-west-2", settings: false)
                Chip(st: st, t: t, region: "us-east-1", settings: false)
                Chip(st: st, t: t, region: "eu-central-1", settings: false)
                Chip(st: st, t: t, region: "ap-northeast-1", settings: false)
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12))) {
                Text(
                    value: computed(move || {
                        let f = st.filter.get();
                        let n = st.status.with(|s| s.as_ref().map(|s| s.items.iter().filter(|i| f == "all" || i.region == f).count()).unwrap_or(0));
                        format!("Services · {} shown", n)
                    }),
                    style: css!(color: Color::hex(t.text), font_size: px(17), font_weight: FontWeight::Bold),
                )
                View(
                    style: css!(padding: (px(12), px(18)), border_radius: px(10), background_color: Color::hex(t.accent)),
                    accessibility: Accessibility::new().identifier("btn-refresh"),
                    on_tap: move |_| {
                        if !st.loading.get() {
                            log(st, "Manual refresh requested".into());
                            fetch_status(st);
                        }
                    },
                ) {
                    Text(
                        value: computed(move || if st.loading.get() { "Refreshing…".to_string() } else { "↻ Refresh".to_string() }),
                        style: css!(color: Color::hex(t.on_accent), font_size: px(14), font_weight: FontWeight::Numeric(600)),
                    )
                }
            }
            ForEach(
                each: move || if st.loading.get() { vec![0u8] } else { Vec::new() },
                key: |k: &u8| *k,
                children: move |_k: ReadSignal<u8>| render! {
                    Text(value: "Loading live status…", accessibility: Accessibility::new().identifier("loading-indicator"), style: css!(color: Color::hex(t.muted), font_size: px(14)))
                },
            )
            Show(when: move || !st.error.get().is_empty()) {
                Text(value: computed(move || st.error.get()), style: css!(color: Color::hex(if t.dark { 0xfca5a5 } else { 0xb91c1c }), font_size: px(14), font_weight: FontWeight::Numeric(600)))
            }
            ScrollView(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("service-list")) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(t.gap()))) {
                    ForEach(
                        each: move || {
                            let f = st.filter.get();
                            st.status.with(|s| s.as_ref().map(|s| s.items.iter().filter(|i| f == "all" || i.region == f).cloned().collect::<Vec<_>>()).unwrap_or_default())
                        },
                        key: |item: &ServiceItem| item.id.clone(),
                        children: move |item: ReadSignal<ServiceItem>| render! { ServiceRow(t: t, item: item) },
                    )
                }
            }
        }
    }
}

#[component]
fn kpi(st: St, t: Th, kind: &'static str, label: &'static str, id: &'static str) -> Element {
    let (_, fg) = pill_colors(kind, t.dark);
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4), padding: px(16), border_radius: px(16), background_color: Color::hex(t.surface))) {
            Text(value: label, style: css!(color: Color::hex(t.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
            Text(
                value: computed(move || st.status.with(|s| match s {
                    Some(s) => match kind {
                        "operational" => s.summary.operational,
                        "degraded" => s.summary.degraded,
                        _ => s.summary.maintenance,
                    }.to_string(),
                    None => "—".to_string(),
                })),
                accessibility: Accessibility::new().identifier(id),
                style: css!(color: Color::hex(if t.dark { t.text } else { fg }), font_size: px(30), font_weight: FontWeight::Numeric(800)),
            )
        }
    }
}

#[component]
fn chip(st: St, t: Th, region: &'static str, settings: bool) -> Element {
    let id = if settings { format!("default-region-{region}") } else { format!("filter-region-{region}") };
    let label = region_label(region);
    let sig = if settings { st.default_region } else { st.filter };
    render! {
        View(
            style: css!(display: Display::Flex, flex_direction: FlexDirection::Row),
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                if sig.get() != region {
                    sig.set(region.to_string());
                    if settings {
                        save_settings(st);
                        log(st, format!("Default region set to {}", region_label(region)));
                    } else {
                        log(st, format!("Region filter changed to {}", region_label(region)));
                    }
                }
            },
        ) {
            ForEach(
                each: move || vec![sig.get() == region],
                key: |a: &bool| *a,
                children: move |a: ReadSignal<bool>| {
                    let on = a.get();
                    let (bg, fg) = if on { (t.accent, t.on_accent) } else { (t.surface, t.text) };
                    render! {
                        View(style: css!(padding: (px(12), px(16)), border_radius: px(22), background_color: Color::hex(bg))) {
                            Text(value: label, style: css!(color: Color::hex(fg), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                },
            )
        }
    }
}

#[component]
fn service_row(t: Th, item: ReadSignal<ServiceItem>) -> Element {
    let s = item.get();
    let (pbg, pfg) = pill_colors(&s.state, t.dark);
    let id = format!("service-row-{}", s.id);
    let latency = format!("{} ms", s.latency_ms);
    let uptime = format!("{}%", s.uptime_pct);
    let updated = format!("Updated {}", s.updated_at);
    render! {
        View(
            style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(t.gap()), padding: (px(t.pad()), px(16)), border_radius: px(14), background_color: Color::hex(t.surface)),
            accessibility: Accessibility::new().identifier(id),
        ) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(8))) {
                Text(value: s.service.clone(), style: css!(color: Color::hex(t.text), font_size: px(16), font_weight: FontWeight::Bold))
                View(style: css!(padding: (px(4), px(10)), border_radius: px(12), background_color: Color::hex(pbg))) {
                    Text(value: s.state.clone(), style: css!(color: Color::hex(pfg), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, align_items: AlignItems::Center, gap: px(12))) {
                View(style: css!(padding: (px(3), px(8)), border_radius: px(8), background_color: Color::hex(t.raised))) {
                    Text(value: s.region.clone(), style: css!(color: Color::hex(t.text), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                }
                Text(value: latency, style: css!(color: Color::hex(t.text), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                Text(value: uptime, style: css!(color: Color::hex(t.text), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                Text(value: updated, style: css!(color: Color::hex(t.muted), font_size: px(12)))
            }
        }
    }
}

#[component]
fn activity(st: St, t: Th) -> Element {
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12), padding: px(20), border_radius: px(16), background_color: Color::hex(t.surface))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: "Ping checks", style: css!(color: Color::hex(t.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    Text(value: computed(move || format!("{}", st.pings.get())), accessibility: Accessibility::new().identifier("ping-count"), style: css!(color: Color::hex(t.text), font_size: px(36), font_weight: FontWeight::Numeric(800)))
                }
                View(
                    style: css!(padding: (px(14), px(22)), border_radius: px(12), background_color: Color::hex(t.accent)),
                    accessibility: Accessibility::new().identifier("btn-ping-check"),
                    on_tap: move |_| {
                        let n = st.pings.get() + 1;
                        st.pings.set(n);
                        log(st, format!("Ping check #{n}"));
                    },
                ) {
                    Text(value: "Ping Check", style: css!(color: Color::hex(t.on_accent), font_size: px(15), font_weight: FontWeight::Bold))
                }
            }
            Text(value: "Session activity", style: css!(color: Color::hex(t.text), font_size: px(17), font_weight: FontWeight::Bold))
            Show(when: move || st.log.with(|l| l.is_empty())) {
                Text(value: "No actions yet — switch tabs, filter regions or run a ping check.", style: css!(color: Color::hex(t.muted), font_size: px(14)))
            }
            ScrollView(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("activity-log")) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8))) {
                    ForEach(
                        each: move || st.log.get(),
                        key: |e: &LogEntry| e.seq,
                        children: move |e: ReadSignal<LogEntry>| {
                            let v = e.get();
                            let seq = format!("#{}", v.seq);
                            render! {
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(12), padding: (px(12), px(14)), border_radius: px(12), background_color: Color::hex(t.surface))) {
                                    Text(value: seq, style: css!(color: Color::hex(t.accent), font_size: px(13), font_weight: FontWeight::Bold))
                                    Text(value: v.text.clone(), style: css!(color: Color::hex(t.text), font_size: px(14)))
                                }
                            }
                        },
                    )
                }
            }
        }
    }
}

#[component]
fn settings_tab(st: St, t: Th) -> Element {
    render! {
        ScrollView(style: css!(flex_grow: 1.0)) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12), padding: px(20), border_radius: px(16), background_color: Color::hex(t.surface))) {
                    Text(value: "Appearance", style: css!(color: Color::hex(t.text), font_size: px(17), font_weight: FontWeight::Bold))
                    Toggle(t: t, id: "toggle-theme", label: "Theme", value: if t.dark { "Dark" } else { "Light" }, on: t.dark, kind: "theme", st: st)
                    Toggle(t: t, id: "toggle-density", label: "Row density", value: if t.compact { "Compact" } else { "Comfortable" }, on: t.compact, kind: "density", st: st)
                }
                View(
                    style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12), padding: px(20), border_radius: px(16), background_color: Color::hex(t.surface)),
                    accessibility: Accessibility::new().identifier("select-default-region"),
                ) {
                    Text(value: "Default region", style: css!(color: Color::hex(t.text), font_size: px(17), font_weight: FontWeight::Bold))
                    Text(value: "Applied to the Overview filter on launch.", style: css!(color: Color::hex(t.muted), font_size: px(13)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, flex_wrap: FlexWrap::Wrap, gap: px(8))) {
                        Chip(st: st, t: t, region: "all", settings: true)
                        Chip(st: st, t: t, region: "us-west-2", settings: true)
                        Chip(st: st, t: t, region: "us-east-1", settings: true)
                        Chip(st: st, t: t, region: "eu-central-1", settings: true)
                        Chip(st: st, t: t, region: "ap-northeast-1", settings: true)
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), padding: px(20), border_radius: px(16), background_color: Color::hex(t.surface))) {
                    Text(value: "About / Build Info", style: css!(color: Color::hex(t.text), font_size: px(17), font_weight: FontWeight::Bold))
                    Text(value: "AppBench Season", style: css!(color: Color::hex(t.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    Text(
                        value: computed(move || st.status.with(|s| s.as_ref().map(|s| s.season_id.clone()).unwrap_or_else(|| "Loading…".into()))),
                        accessibility: Accessibility::new().identifier("about-season"),
                        style: css!(color: Color::hex(t.text), font_size: px(15), font_weight: FontWeight::Bold),
                    )
                    Text(value: "Fixture URL", style: css!(color: Color::hex(t.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    Text(value: st.base.get(), accessibility: Accessibility::new().identifier("about-fixture-url"), style: css!(color: Color::hex(t.text), font_size: px(14)))
                    Text(value: "Version 1.0.0 · Whisker 0.19.3", style: css!(color: Color::hex(t.muted), font_size: px(13)))
                }
            }
        }
    }
}

#[component]
fn toggle(st: St, t: Th, id: &'static str, label: &'static str, value: &'static str, on: bool, kind: &'static str) -> Element {
    let (tbg, tfg) = if on { (t.accent, t.on_accent) } else { (t.raised, t.text) };
    render! {
        View(
            style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12), padding: (px(10), px(12)), border_radius: px(12), background_color: Color::hex(t.bg)),
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                if kind == "theme" {
                    let d = !st.dark.get();
                    log(st, format!("Theme changed to {}", if d { "Dark" } else { "Light" }));
                    st.dark.set(d);
                } else {
                    let c = !st.compact.get();
                    log(st, format!("Density changed to {}", if c { "Compact" } else { "Comfortable" }));
                    st.compact.set(c);
                }
                save_settings(st);
            },
        ) {
            Text(value: label, style: css!(color: Color::hex(t.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
            View(style: css!(padding: (px(10), px(16)), border_radius: px(20), background_color: Color::hex(tbg))) {
                Text(value: value, style: css!(color: Color::hex(tfg), font_size: px(14), font_weight: FontWeight::Bold))
            }
        }
    }
}
