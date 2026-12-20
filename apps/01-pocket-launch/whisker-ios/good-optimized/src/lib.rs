//! PocketLaunch — AppBench v2026.Q4 app #1 built with Whisker (Tier 3 optimized).

use serde::Deserialize;
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;

const REGIONS: [&'static str; 5] = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

// ---------- Data model ----------

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default)]
struct Summary {
    operational: u32,
    degraded: u32,
    maintenance: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    latency_ms: u32,
    uptime_pct: f64,
    updated_at: String,
}

#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Status {
    generated_at: String,
    season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

#[derive(Clone, Debug, PartialEq)]
struct LogEntry {
    seq: u32,
    text: String,
}

#[derive(Clone, Copy)]
struct AppState {
    tab: RwSignal<&'static str>,
    region: RwSignal<&'static str>,
    default_region: RwSignal<&'static str>,
    dark: RwSignal<bool>,
    compact: RwSignal<bool>,
    status: RwSignal<Option<Status>>,
    visible: RwSignal<Vec<ServiceItem>>,
    loading: RwSignal<bool>,
    error: RwSignal<Option<String>>,
    log: RwSignal<Vec<LogEntry>>,
    ping: RwSignal<u32>,
    fixture: RwSignal<String>,
    nonce: RwSignal<String>,
}

// ---------- Theme ----------

#[derive(Clone, Copy)]
struct Pal {
    bg: u32,
    surface: u32,
    text: u32,
    muted: u32,
    chip: u32,
    accent: u32,
    btn: u32,
    off: u32,
}

fn pal(dark: bool) -> Pal {
    if dark {
        Pal { bg: 0x0b1120, surface: 0x1e293b, text: 0xf1f5f9, muted: 0xcbd5e1, chip: 0x334155, accent: 0xa5b4fc, btn: 0x4f46e5, off: 0x475569 }
    } else {
        Pal { bg: 0xf1f5f9, surface: 0xffffff, text: 0x0f172a, muted: 0x475569, chip: 0xe2e8f0, accent: 0x4338ca, btn: 0x4f46e5, off: 0xcbd5e1 }
    }
}

/// (background, foreground) for a status pill — all pairs exceed 4.5:1.
fn pill(state: &str, dark: bool) -> (u32, u32) {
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

// ---------- Helpers ----------

fn push_log(s: AppState, text: String) {
    let mut v = s.log.get();
    let seq = v.len() as u32 + 1;
    v.push(LogEntry { seq, text });
    s.log.set(v);
}

fn persist(s: AppState) {
    store_all(
        if s.dark.get() { "dark" } else { "light" },
        s.default_region.get(),
        if s.compact.get() { "compact" } else { "comfortable" },
    );
}

/// Recompute the filtered list once per status/region change (instead of per reader).
fn refilter(s: AppState) {
    let r = s.region.get();
    let v: Vec<ServiceItem> = s
        .status
        .get()
        .map(|st| st.items.into_iter().filter(|i| r == "All" || i.region == r).collect())
        .unwrap_or_default();
    s.visible.set(v);
}

fn set_region(s: AppState, r: &'static str) {
    s.region.set(r);
    refilter(s);
}

fn apply(s: AppState, res: Result<Status, String>) {
    match res {
        Ok(st) => {
            s.status.set(Some(st));
            s.error.set(None);
            refilter(s);
        }
        Err(e) => s.error.set(Some(e)),
    }
    s.loading.set(false);
}

fn status_url(s: AppState) -> String {
    format!("{}/api/v1/pocket/status", s.fixture.get().trim_end_matches('/'))
}

fn parse_prefs(get: impl Fn(&str) -> Option<String>) -> (bool, bool, &'static str) {
    let dark = get("theme").as_deref() == Some("dark");
    let compact = get("density").as_deref() == Some("compact");
    let region = get("region").and_then(|r| REGIONS.iter().copied().find(|x| *x == r)).unwrap_or("All");
    (dark, compact, region)
}

// ---------- Platform: storage, config, fetch ----------

#[cfg(not(target_arch = "wasm32"))]
fn store_path() -> std::path::PathBuf {
    std::env::var("HOME")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir())
        .join("Library")
        .join("Preferences")
        .join("pocketlaunch.cfg")
}

#[cfg(not(target_arch = "wasm32"))]
fn load_prefs() -> (bool, bool, &'static str) {
    let body = std::fs::read_to_string(store_path()).unwrap_or_default();
    parse_prefs(|key| {
        let prefix = format!("{key}=");
        body.lines().find_map(|l| l.strip_prefix(prefix.as_str()).map(String::from))
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn store_all(theme: &str, region: &str, density: &str) {
    let path = store_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(&path, format!("theme={theme}\nregion={region}\ndensity={density}"));
}

#[cfg(not(target_arch = "wasm32"))]
fn fixture_config() -> (String, String) {
    (
        std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into()),
        std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into()),
    )
}

#[cfg(not(target_arch = "wasm32"))]
fn request_status(url: &str, nonce: &str) -> Result<Status, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(2))
        .timeout(std::time::Duration::from_secs(5))
        .build();
    agent
        .get(url)
        .set("X-AppBench-Run-Nonce", nonce)
        .call()
        .map_err(|e| e.to_string())
        .and_then(|r| r.into_string().map_err(|e| e.to_string()))
        .and_then(|b| serde_json::from_str::<Status>(&b).map_err(|e| e.to_string()))
}

#[cfg(not(target_arch = "wasm32"))]
fn fetch_status(s: AppState) {
    s.loading.set(true);
    let url = status_url(s);
    let nonce = s.nonce.get();
    apply(s, request_status(&url, &nonce));
}

#[cfg(target_arch = "wasm32")]
fn storage() -> Option<web_sys::Storage> {
    web_sys::window()?.local_storage().ok()?
}

#[cfg(target_arch = "wasm32")]
fn load_prefs() -> (bool, bool, &'static str) {
    let st = storage();
    parse_prefs(|key| st.as_ref()?.get_item(&format!("pocketlaunch.{key}")).ok()?)
}

#[cfg(target_arch = "wasm32")]
fn store_all(theme: &str, region: &str, density: &str) {
    if let Some(st) = storage() {
        let _ = st.set_item("pocketlaunch.theme", theme);
        let _ = st.set_item("pocketlaunch.region", region);
        let _ = st.set_item("pocketlaunch.density", density);
    }
}

#[cfg(target_arch = "wasm32")]
fn fixture_config() -> (String, String) {
    let search = web_sys::window().and_then(|w| w.location().search().ok()).unwrap_or_default();
    let mut base = "http://127.0.0.1:4747".to_string();
    let mut nonce = "dev-local".to_string();
    for pair in search.trim_start_matches('?').split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            let v = js_sys::decode_uri_component(v).map(String::from).unwrap_or_else(|_| v.to_string());
            match k {
                "fixtureBaseUrl" => base = v,
                "runNonce" => nonce = v,
                _ => {}
            }
        }
    }
    (base, nonce)
}

#[cfg(target_arch = "wasm32")]
async fn fetch_text(url: &str, nonce: &str) -> Result<String, String> {
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;
    let w = web_sys::window().ok_or("no window")?;
    let init = web_sys::RequestInit::new();
    init.set_method("GET");
    init.set_mode(web_sys::RequestMode::Cors);
    let req = web_sys::Request::new_with_str_and_init(url, &init).map_err(|_| "bad request")?;
    req.headers().set("X-AppBench-Run-Nonce", nonce).map_err(|_| "bad header")?;
    let resp: web_sys::Response = JsFuture::from(w.fetch_with_request(&req))
        .await
        .map_err(|_| "network error")?
        .dyn_into()
        .map_err(|_| "bad response")?;
    if !resp.ok() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let text = JsFuture::from(resp.text().map_err(|_| "no body")?).await.map_err(|_| "body error")?;
    text.as_string().ok_or_else(|| "empty body".to_string())
}

#[cfg(target_arch = "wasm32")]
fn fetch_status(s: AppState) {
    s.loading.set(true);
    let url = status_url(s);
    let nonce = s.nonce.get();
    wasm_bindgen_futures::spawn_local(async move {
        let res = fetch_text(&url, &nonce)
            .await
            .and_then(|b| serde_json::from_str::<Status>(&b).map_err(|e| e.to_string()));
        apply(s, res);
    });
}

// ---------- App ----------

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    let (saved_dark, saved_compact, saved_region) = load_prefs();
    let (base, nonce) = fixture_config();
    let s = AppState {
        tab: signal("overview"),
        region: signal(saved_region),
        default_region: signal(saved_region),
        dark: signal(saved_dark),
        compact: signal(saved_compact),
        status: signal(None),
        visible: signal(Vec::new()),
        loading: signal(true),
        error: signal(None),
        log: signal(Vec::new()),
        ping: signal(0u32),
        fixture: signal(base),
        nonce: signal(nonce),
    };
    on_mount(move || fetch_status(s));
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column)) {
            Show(when: move || s.dark.get()) { Shell(s: s, dark: true) }
            Show(when: move || !s.dark.get()) { Shell(s: s, dark: false) }
        }
    }
}

#[component]
fn shell(s: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(
            style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, background_color: Color::hex(p.bg), padding_top: px(52)),
            accessibility: Accessibility::new().identifier("app-root"),
        ) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2), padding: (px(4), px(20), px(12), px(20)))) {
                Text(value: "PocketLaunch", style: css!(color: Color::hex(p.text), font_size: px(28), font_weight: FontWeight::Bold))
                Text(
                    value: computed(move || s.status.with(|st| match st {
                        Some(st) => format!("Season {} · generated {}", st.season_id, st.generated_at),
                        None => if s.error.with(|e| e.is_some()) { "Status unavailable".to_string() } else { "Connecting to status service…".to_string() },
                    })),
                    style: css!(color: Color::hex(p.muted), font_size: px(13)),
                )
            }
            View(style: css!(flex_grow: 1.0, min_height: px(0), display: Display::Flex, flex_direction: FlexDirection::Column)) {
                Show(when: move || s.tab.get() == "overview") { Overview(s: s, dark: dark) }
                Show(when: move || s.tab.get() == "activity") { Activity(s: s, dark: dark) }
                Show(when: move || s.tab.get() == "settings") { Settings(s: s, dark: dark) }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8), padding: (px(10), px(12), px(28), px(12)), background_color: Color::hex(p.surface))) {
                TabButton(s: s, dark: dark, key: "overview", label: "Overview", id: "tab-overview")
                TabButton(s: s, dark: dark, key: "activity", label: "Activity", id: "tab-activity")
                TabButton(s: s, dark: dark, key: "settings", label: "Settings", id: "tab-settings")
            }
        }
    }
}

#[component]
fn chip_face(label: &'static str, active: bool, dark: bool) -> Element {
    let p = pal(dark);
    let (bg, fg) = if active { (p.btn, 0xffffff) } else { (p.chip, p.text) };
    render! {
        View(style: css!(min_height: px(44), padding: (px(0), px(14)), border_radius: px(22), background_color: Color::hex(bg), display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center)) {
            Text(value: label, style: css!(color: Color::hex(fg), font_size: px(14), font_weight: FontWeight::Numeric(600)))
        }
    }
}

#[component]
fn tab_button(s: AppState, dark: bool, key: &'static str, label: &'static str, id: &'static str) -> Element {
    render! {
        View(
            style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column),
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                if s.tab.get() != key {
                    s.tab.set(key);
                    push_log(s, format!("Switched to {label} tab"));
                }
            },
        ) {
            Show(when: move || s.tab.get() == key) { ChipFace(label: label, active: true, dark: dark) }
            Show(when: move || s.tab.get() != key) { ChipFace(label: label, active: false, dark: dark) }
        }
    }
}

#[component]
fn region_chip(s: AppState, dark: bool, r: &'static str) -> Element {
    let id = format!("filter-region-{}", if r == "All" { "all" } else { r });
    render! {
        View(
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                if s.region.get() != r {
                    set_region(s, r);
                    push_log(s, format!("Region filter changed to {r}"));
                }
            },
        ) {
            Show(when: move || s.region.get() == r) { ChipFace(label: r, active: true, dark: dark) }
            Show(when: move || s.region.get() != r) { ChipFace(label: r, active: false, dark: dark) }
        }
    }
}

#[component]
fn default_region_chip(s: AppState, dark: bool, r: &'static str) -> Element {
    let id = format!("select-default-region-{}", if r == "All" { "all" } else { r });
    render! {
        View(
            accessibility: Accessibility::new().identifier(id),
            on_tap: move |_| {
                s.default_region.set(r);
                set_region(s, r);
                persist(s);
                push_log(s, format!("Default region set to {r}"));
            },
        ) {
            Show(when: move || s.default_region.get() == r) { ChipFace(label: r, active: true, dark: dark) }
            Show(when: move || s.default_region.get() != r) { ChipFace(label: r, active: false, dark: dark) }
        }
    }
}

#[component]
fn kpi(s: AppState, dark: bool, kind: &'static str, label: &'static str, id: &'static str) -> Element {
    let p = pal(dark);
    let (dot, fg) = pill(kind, dark);
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4), padding: px(12), border_radius: px(16), background_color: Color::hex(p.surface))) {
            View(style: css!(width: px(28), height: px(6), border_radius: px(3), background_color: Color::hex(dot)))
            Text(
                value: computed(move || s.status.with(|st| st.as_ref().map(|st| match kind {
                    "operational" => st.summary.operational,
                    "degraded" => st.summary.degraded,
                    _ => st.summary.maintenance,
                }.to_string()).unwrap_or_else(|| "—".to_string()))),
                accessibility: Accessibility::new().identifier(id),
                style: css!(color: Color::hex(if dark { fg } else { p.text }), font_size: px(28), font_weight: FontWeight::Bold),
            )
            Text(value: label, style: css!(color: Color::hex(p.muted), font_size: px(12), font_weight: FontWeight::Numeric(600)))
        }
    }
}

#[component]
fn overview(s: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(style: css!(flex_grow: 1.0, min_height: px(0), display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12), padding: (px(0), px(16)))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(10))) {
                Kpi(s: s, dark: dark, kind: "operational", label: "Operational", id: "kpi-operational")
                Kpi(s: s, dark: dark, kind: "degraded", label: "Degraded", id: "kpi-degraded")
                Kpi(s: s, dark: dark, kind: "maintenance", label: "Maintenance", id: "kpi-maintenance")
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                RegionChip(s: s, dark: dark, r: "All")
                RegionChip(s: s, dark: dark, r: "us-west-2")
                RegionChip(s: s, dark: dark, r: "us-east-1")
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                RegionChip(s: s, dark: dark, r: "eu-central-1")
                RegionChip(s: s, dark: dark, r: "ap-northeast-1")
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(8))) {
                Text(
                    value: computed(move || format!("{} services · {}", s.visible.with(|v| v.len()), s.region.get())),
                    style: css!(color: Color::hex(p.muted), font_size: px(14), font_weight: FontWeight::Numeric(600)),
                )
                View(
                    style: css!(min_height: px(44), padding: (px(0), px(18)), border_radius: px(12), background_color: Color::hex(p.btn), display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center),
                    accessibility: Accessibility::new().identifier("btn-refresh"),
                    on_tap: move |_| {
                        if !s.loading.get() {
                            push_log(s, "Manual refresh requested".to_string());
                            fetch_status(s);
                        }
                    },
                ) {
                    Text(
                        value: computed(move || if s.loading.get() { "Refreshing…".to_string() } else { "↻ Refresh".to_string() }),
                        style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Numeric(600)),
                    )
                }
            }
            Show(when: move || s.error.with(|e| e.is_some())) {
                View(style: css!(padding: px(12), border_radius: px(12), background_color: Color::hex(if dark { 0x7f1d1d } else { 0xfee2e2 }))) {
                    Text(
                        value: computed(move || format!("Could not load status: {}", s.error.get().unwrap_or_default())),
                        style: css!(color: Color::hex(if dark { 0xfecaca } else { 0x991b1b }), font_size: px(13)),
                    )
                }
            }
            Show(when: move || s.compact.get()) { ServiceList(s: s, dark: dark, compact: true) }
            Show(when: move || !s.compact.get()) { ServiceList(s: s, dark: dark, compact: false) }
        }
    }
}

#[component]
fn service_list(s: AppState, dark: bool, compact: bool) -> Element {
    let p = pal(dark);
    render! {
        ScrollView(
            style: css!(flex_grow: 1.0, min_height: px(0)),
            accessibility: Accessibility::new().identifier("service-list"),
        ) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(if compact { 6 } else { 12 }), padding_bottom: px(16))) {
                ForEach(
                    each: move || s.visible.get(),
                    key: |i: &ServiceItem| format!("{}-{}-{}-{}-{}", i.id, i.state, i.updated_at, i.latency_ms, i.uptime_pct),
                    children: move |item: ReadSignal<ServiceItem>| {
                        let it = item.get();
                        render! { ServiceRow(item: it, dark: dark, compact: compact) }
                    },
                )
                Show(when: move || s.visible.with(|v| v.is_empty())) {
                    Text(
                        value: computed(move || if s.loading.get() { "Loading services…".to_string() } else { "No services match this region.".to_string() }),
                        style: css!(color: Color::hex(p.muted), font_size: px(14), padding: px(16)),
                    )
                }
            }
        }
    }
}

#[component]
fn service_row(item: ServiceItem, dark: bool, compact: bool) -> Element {
    let p = pal(dark);
    let (pbg, pfg) = pill(&item.state, dark);
    let id = format!("service-row-{}", item.id);
    let metrics = format!("{} ms · {:.2}%", item.latency_ms, item.uptime_pct);
    let updated = format!("Updated {}", item.updated_at);
    let name = item.service.clone();
    let region = item.region.clone();
    let state = item.state.clone();
    let pad = if compact { 10 } else { 18 };
    let gap = if compact { 4 } else { 10 };
    render! {
        View(
            style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(gap), padding: (px(pad), px(16)), border_radius: px(14), background_color: Color::hex(p.surface)),
            accessibility: Accessibility::new().identifier(id),
        ) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(8))) {
                Text(value: computed(move || name.clone()), style: css!(color: Color::hex(p.text), font_size: px(16), font_weight: FontWeight::Bold, flex_shrink: 1.0))
                View(style: css!(padding: (px(4), px(10)), border_radius: px(12), background_color: Color::hex(pbg))) {
                    Text(value: computed(move || state.clone()), style: css!(color: Color::hex(pfg), font_size: px(12), font_weight: FontWeight::Bold))
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(8))) {
                View(style: css!(padding: (px(3), px(8)), border_radius: px(8), background_color: Color::hex(p.chip))) {
                    Text(value: computed(move || region.clone()), style: css!(color: Color::hex(p.text), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                }
                Text(value: computed(move || metrics.clone()), style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
            }
            Show(when: move || !compact) {
                Text(
                    value: { let u = updated.clone(); computed(move || u.clone()) },
                    style: css!(color: Color::hex(p.muted), font_size: px(12)),
                )
            }
        }
    }
}

#[component]
fn activity(s: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        ScrollView(style: css!(flex_grow: 1.0, min_height: px(0))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12), padding: (px(0), px(16), px(16), px(16)))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), padding: px(16), border_radius: px(16), background_color: Color::hex(p.surface))) {
                    Text(value: "Ping Check", style: css!(color: Color::hex(p.text), font_size: px(18), font_weight: FontWeight::Bold))
                    Text(value: "Checks performed this session", style: css!(color: Color::hex(p.muted), font_size: px(13)))
                    Text(
                        value: computed(move || s.ping.get().to_string()),
                        accessibility: Accessibility::new().identifier("ping-count"),
                        style: css!(color: Color::hex(p.accent), font_size: px(44), font_weight: FontWeight::Numeric(800)),
                    )
                    View(
                        style: css!(min_height: px(48), border_radius: px(12), background_color: Color::hex(p.btn), display: Display::Flex, align_items: AlignItems::Center, justify_content: JustifyContent::Center),
                        accessibility: Accessibility::new().identifier("btn-ping-check"),
                        on_tap: move |_| {
                            let n = s.ping.get() + 1;
                            s.ping.set(n);
                            push_log(s, format!("Ping check #{n} completed"));
                        },
                    ) {
                        Text(value: "Run Ping Check", style: css!(color: Color::hex(0xffffff), font_size: px(16), font_weight: FontWeight::Numeric(600)))
                    }
                }
                Text(value: "Session activity", style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6)), accessibility: Accessibility::new().identifier("activity-log")) {
                    ForEach(
                        each: move || s.log.with(|v| v.iter().rev().cloned().collect::<Vec<_>>()),
                        key: |e: &LogEntry| e.seq.to_string(),
                        children: move |e: ReadSignal<LogEntry>| {
                            let entry = e.get();
                            render! { LogRow(entry: entry, dark: dark) }
                        },
                    )
                    Show(when: move || s.log.with(|v| v.is_empty())) {
                        Text(value: "No interactions yet. Switch tabs, filter, or run a ping check.", style: css!(color: Color::hex(p.muted), font_size: px(14)))
                    }
                }
            }
        }
    }
}

#[component]
fn log_row(entry: LogEntry, dark: bool) -> Element {
    let p = pal(dark);
    let seq = format!("#{}", entry.seq);
    let text = entry.text.clone();
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, align_items: AlignItems::Center, gap: px(10), padding: (px(10), px(14)), border_radius: px(12), background_color: Color::hex(p.surface))) {
            Text(value: computed(move || seq.clone()), style: css!(color: Color::hex(p.accent), font_size: px(13), font_weight: FontWeight::Bold))
            Text(value: computed(move || text.clone()), style: css!(color: Color::hex(p.text), font_size: px(14), flex_shrink: 1.0))
        }
    }
}

#[component]
fn toggle_knob(on: bool, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(style: css!(width: px(52), height: px(32), border_radius: px(16), padding: px(3), background_color: Color::hex(if on { p.btn } else { p.off }), display: Display::Flex, flex_direction: FlexDirection::Row)) {
            Show(when: move || on) { View(style: css!(flex_grow: 1.0)) }
            View(style: css!(width: px(26), height: px(26), border_radius: px(13), background_color: Color::hex(0xffffff)))
        }
    }
}

#[component]
fn settings(s: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        ScrollView(style: css!(flex_grow: 1.0, min_height: px(0))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(12), padding: (px(0), px(16), px(16), px(16)))) {
                Text(value: "Appearance", style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, border_radius: px(16), background_color: Color::hex(p.surface), padding: (px(4), px(16)))) {
                    View(
                        style: css!(min_height: px(60), display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12)),
                        accessibility: Accessibility::new().identifier("toggle-theme"),
                        on_tap: move |_| {
                            let d = !s.dark.get();
                            s.dark.set(d);
                            persist(s);
                            push_log(s, format!("Theme changed to {}", if d { "Dark" } else { "Light" }));
                        },
                    ) {
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2), flex_shrink: 1.0)) {
                            Text(value: "Dark mode", style: css!(color: Color::hex(p.text), font_size: px(16), font_weight: FontWeight::Numeric(600)))
                            Text(value: if dark { "Dark theme active" } else { "Light theme active" }, style: css!(color: Color::hex(p.muted), font_size: px(13)))
                        }
                        ToggleKnob(on: dark, dark: dark)
                    }
                    View(
                        style: css!(min_height: px(60), display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12)),
                        accessibility: Accessibility::new().identifier("toggle-density"),
                        on_tap: move |_| {
                            let c = !s.compact.get();
                            s.compact.set(c);
                            persist(s);
                            push_log(s, format!("Density changed to {}", if c { "Compact" } else { "Comfortable" }));
                        },
                    ) {
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2), flex_shrink: 1.0)) {
                            Text(value: "Compact density", style: css!(color: Color::hex(p.text), font_size: px(16), font_weight: FontWeight::Numeric(600)))
                            Text(
                                value: computed(move || if s.compact.get() { "Compact rows".to_string() } else { "Comfortable rows".to_string() }),
                                style: css!(color: Color::hex(p.muted), font_size: px(13)),
                            )
                        }
                        Show(when: move || s.compact.get()) { ToggleKnob(on: true, dark: dark) }
                        Show(when: move || !s.compact.get()) { ToggleKnob(on: false, dark: dark) }
                    }
                }
                Text(value: "Default region", style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Bold))
                View(
                    style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), padding: px(16), border_radius: px(16), background_color: Color::hex(p.surface)),
                    accessibility: Accessibility::new().identifier("select-default-region"),
                ) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        DefaultRegionChip(s: s, dark: dark, r: "All")
                        DefaultRegionChip(s: s, dark: dark, r: "us-west-2")
                        DefaultRegionChip(s: s, dark: dark, r: "us-east-1")
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        DefaultRegionChip(s: s, dark: dark, r: "eu-central-1")
                        DefaultRegionChip(s: s, dark: dark, r: "ap-northeast-1")
                    }
                }
                Text(value: "About / Build Info", style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), padding: px(16), border_radius: px(16), background_color: Color::hex(p.surface))) {
                    Text(value: "AppBench Season", style: css!(color: Color::hex(p.muted), font_size: px(12)))
                    Text(
                        value: computed(move || s.status.with(|st| st.as_ref().map(|st| st.season_id.clone())).unwrap_or_else(|| if s.loading.get() { "Loading…".to_string() } else { "Unavailable".to_string() })),
                        accessibility: Accessibility::new().identifier("about-season"),
                        style: css!(color: Color::hex(p.text), font_size: px(16), font_weight: FontWeight::Bold),
                    )
                    Text(value: "Fixture URL", style: css!(color: Color::hex(p.muted), font_size: px(12)))
                    Text(
                        value: computed(move || s.fixture.get()),
                        accessibility: Accessibility::new().identifier("about-fixture-url"),
                        style: css!(color: Color::hex(p.text), font_size: px(14)),
                    )
                    Text(value: "Status generated at", style: css!(color: Color::hex(p.muted), font_size: px(12)))
                    Text(
                        value: computed(move || s.status.with(|st| st.as_ref().map(|st| st.generated_at.clone())).unwrap_or_else(|| "—".to_string())),
                        style: css!(color: Color::hex(p.text), font_size: px(14)),
                    )
                    Text(value: "PocketLaunch 0.1.0 · Whisker", style: css!(color: Color::hex(p.muted), font_size: px(12)))
                }
            }
        }
    }
}
