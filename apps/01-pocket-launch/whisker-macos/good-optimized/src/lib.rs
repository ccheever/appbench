//! PocketLaunch — AppBench app #1 built with Whisker (Tier 3 optimized).

use serde::{Deserialize, Serialize};
use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;

// ---------- Data ----------

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary { operational: u32, degraded: u32, maintenance: u32 }

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    latency_ms: u32,
    uptime_pct: f64,
    updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status { generated_at: String, season_id: String, summary: Summary, items: Vec<ServiceItem> }

#[derive(Clone, Debug, PartialEq)]
pub struct LogEntry { seq: u32, text: String }

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
struct Settings { theme: String, default_region: String, compact: bool }

impl Default for Settings {
    fn default() -> Self { Settings { theme: "light".into(), default_region: "all".into(), compact: false } }
}

#[derive(Clone, Copy)]
pub struct AppState {
    tab: RwSignal<&'static str>,
    dark: RwSignal<bool>,
    compact: RwSignal<bool>,
    region: RwSignal<String>,
    default_region: RwSignal<String>,
    status: RwSignal<Option<Status>>,
    loading: RwSignal<bool>,
    error: RwSignal<Option<String>>,
    pings: RwSignal<u32>,
    log: RwSignal<Vec<LogEntry>>,
    seq: RwSignal<u32>,
    fixture: RwSignal<String>,
    syncs: RwSignal<u32>,
}

const REGIONS: [(&str, &str); 5] = [
    ("All", "all"), ("us-west-2", "us-west-2"), ("us-east-1", "us-east-1"),
    ("eu-central-1", "eu-central-1"), ("ap-northeast-1", "ap-northeast-1"),
];

// ---------- Palette ----------

#[derive(Clone, Copy)]
struct Pal { bg: u32, side: u32, surface: u32, surface2: u32, text: u32, muted: u32, accent: u32, on_accent: u32 }

fn pal(dark: bool) -> Pal {
    if dark {
        Pal { bg: 0x0b1120, side: 0x111827, surface: 0x1e293b, surface2: 0x334155, text: 0xf1f5f9, muted: 0xcbd5e1, accent: 0x2563eb, on_accent: 0xffffff }
    } else {
        Pal { bg: 0xf1f5f9, side: 0xe2e8f0, surface: 0xffffff, surface2: 0xe2e8f0, text: 0x0f172a, muted: 0x475569, accent: 0x1d4ed8, on_accent: 0xffffff }
    }
}

/// (background, foreground) for a status pill.
fn pill(dark: bool, state: &str) -> (u32, u32) {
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

// ---------- Platform: config, persistence, fetch ----------

static ENV: std::sync::OnceLock<(String, String)> = std::sync::OnceLock::new();

#[cfg(not(target_arch = "wasm32"))]
fn fixture_env() -> &'static (String, String) {
    ENV.get_or_init(|| {
        let url = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
        let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
        (url.trim_end_matches('/').to_string(), nonce)
    })
}

#[cfg(target_arch = "wasm32")]
fn query(name: &str) -> Option<String> {
    let s = web_sys::window()?.location().search().ok()?;
    for pair in s.trim_start_matches('?').split('&') {
        let mut kv = pair.splitn(2, '=');
        if kv.next() == Some(name) {
            return kv.next().and_then(|v| js_sys::decode_uri_component(v).ok()).map(String::from);
        }
    }
    None
}

#[cfg(target_arch = "wasm32")]
fn fixture_env() -> &'static (String, String) {
    ENV.get_or_init(|| {
        let url = query("fixtureBaseUrl").unwrap_or_else(|| "http://127.0.0.1:4747".into());
        let nonce = query("runNonce").unwrap_or_else(|| "dev-local".into());
        (url.trim_end_matches('/').to_string(), nonce)
    })
}

#[cfg(not(target_arch = "wasm32"))]
fn settings_path() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    std::path::PathBuf::from(home).join("Library/Application Support/PocketLaunch/settings.json")
}

#[cfg(not(target_arch = "wasm32"))]
fn load_settings() -> Settings {
    std::fs::read_to_string(settings_path()).ok()
        .and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

#[cfg(not(target_arch = "wasm32"))]
fn save_settings(s: &Settings) {
    let path = settings_path();
    if let Some(dir) = path.parent() { let _ = std::fs::create_dir_all(dir); }
    if let Ok(json) = serde_json::to_string(s) { let _ = std::fs::write(path, json); }
}

#[cfg(target_arch = "wasm32")]
const STORAGE_KEY: &str = "pocketlaunch.settings";

#[cfg(target_arch = "wasm32")]
fn load_settings() -> Settings {
    web_sys::window().and_then(|w| w.local_storage().ok().flatten())
        .and_then(|s| s.get_item(STORAGE_KEY).ok().flatten())
        .and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

#[cfg(target_arch = "wasm32")]
fn save_settings(s: &Settings) {
    if let (Some(st), Ok(json)) = (web_sys::window().and_then(|w| w.local_storage().ok().flatten()), serde_json::to_string(s)) {
        let _ = st.set_item(STORAGE_KEY, &json);
    }
}

fn persist(st: AppState) {
    save_settings(&Settings {
        theme: if st.dark.get() { "dark".into() } else { "light".into() },
        default_region: st.default_region.get(),
        compact: st.compact.get(),
    });
}

fn apply(st: AppState, res: Result<Status, String>, manual: bool) {
    st.loading.set(false);
    match res {
        Ok(s) => {
            if manual { log(st, format!("Refresh completed · {} services", s.items.len())); }
            st.status.set(Some(s));
            st.error.set(None);
            st.syncs.set(st.syncs.get() + 1);
        }
        Err(e) => {
            if manual { log(st, "Refresh failed".into()); }
            st.error.set(Some(e));
        }
    }
}

/// Shared keep-alive HTTP agent so refreshes reuse the TCP connection.
#[cfg(not(target_arch = "wasm32"))]
fn agent() -> &'static ureq::Agent {
    static A: std::sync::OnceLock<ureq::Agent> = std::sync::OnceLock::new();
    A.get_or_init(|| ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(5)).build())
}

#[cfg(not(target_arch = "wasm32"))]
fn request_status() -> Result<Status, String> {
    let (url, nonce) = fixture_env();
    agent().get(&format!("{url}/api/v1/pocket/status"))
        .set("X-AppBench-Run-Nonce", nonce)
        .call().map_err(|e| e.to_string())
        .and_then(|r| serde_json::from_reader(std::io::BufReader::new(r.into_reader())).map_err(|e| e.to_string()))
}

#[cfg(not(target_arch = "wasm32"))]
type Pending = std::thread::JoinHandle<Result<Status, String>>;

#[cfg(not(target_arch = "wasm32"))]
static PREFETCH: std::sync::Mutex<Option<Pending>> = std::sync::Mutex::new(None);

/// Kick off the launch request on a background thread as early as possible so
/// network time overlaps UI tree construction.
#[cfg(not(target_arch = "wasm32"))]
fn start_prefetch() {
    if let Ok(mut g) = PREFETCH.lock() {
        if g.is_none() { *g = Some(std::thread::spawn(request_status)); }
    }
}

#[cfg(target_arch = "wasm32")]
fn start_prefetch() {}

#[cfg(not(target_arch = "wasm32"))]
fn fetch_status(st: AppState, manual: bool) {
    st.loading.set(true);
    let pending = if manual { None } else { PREFETCH.lock().ok().and_then(|mut g| g.take()) };
    let res = match pending {
        Some(h) => h.join().unwrap_or_else(|_| Err("fetch thread panicked".into())),
        None => request_status(),
    };
    apply(st, res, manual);
}

#[cfg(target_arch = "wasm32")]
async fn get_text(url: String, nonce: &str) -> Result<String, String> {
    use wasm_bindgen::JsCast;
    use wasm_bindgen_futures::JsFuture;
    let err = |e: wasm_bindgen::JsValue| format!("{e:?}");
    let opts = web_sys::RequestInit::new();
    opts.set_method("GET");
    opts.set_mode(web_sys::RequestMode::Cors);
    let req = web_sys::Request::new_with_str_and_init(&url, &opts).map_err(err)?;
    req.headers().set("X-AppBench-Run-Nonce", nonce).map_err(err)?;
    let win = web_sys::window().ok_or_else(|| "no window".to_string())?;
    let resp: web_sys::Response = JsFuture::from(win.fetch_with_request(&req)).await.map_err(err)?
        .dyn_into().map_err(err)?;
    if !resp.ok() { return Err(format!("HTTP {}", resp.status())); }
    let text = JsFuture::from(resp.text().map_err(err)?).await.map_err(err)?;
    text.as_string().ok_or_else(|| "invalid body".to_string())
}

#[cfg(target_arch = "wasm32")]
fn fetch_status(st: AppState, manual: bool) {
    st.loading.set(true);
    wasm_bindgen_futures::spawn_local(async move {
        let (url, nonce) = fixture_env();
        let res = get_text(format!("{url}/api/v1/pocket/status"), nonce).await
            .and_then(|b| serde_json::from_str::<Status>(&b).map_err(|e| e.to_string()));
        apply(st, res, manual);
    });
}

// ---------- Helpers ----------

fn log(st: AppState, text: String) {
    let seq = st.seq.get() + 1;
    st.seq.set(seq);
    let mut v = st.log.get();
    v.push(LogEntry { seq, text });
    st.log.set(v);
}

fn filtered(st: AppState) -> Vec<ServiceItem> {
    let region = st.region.get();
    st.status.get().map(|s| s.items).unwrap_or_default().into_iter()
        .filter(|i| region == "all" || i.region == region).collect()
}

fn is_empty_filtered(st: AppState) -> bool {
    let region = st.region.get();
    match st.status.get() {
        Some(s) => !s.items.iter().any(|i| region == "all" || i.region == region),
        None => false,
    }
}

fn select_region(st: AppState, value: &'static str, default_pick: bool) {
    if default_pick {
        if st.default_region.get() != value {
            st.default_region.set(value.to_string());
            persist(st);
            log(st, format!("Default region set to {value}"));
        }
    } else if st.region.get() != value {
        st.region.set(value.to_string());
        log(st, format!("Filter changed to {value}"));
    }
}

// ---------- App ----------

#[whisker::main]
fn app() -> Element {
    render! { Root }
}

#[component]
fn root() -> Element {
    start_prefetch();
    let s = load_settings();
    let st = AppState {
        tab: signal("overview"),
        dark: signal(s.theme == "dark"),
        compact: signal(s.compact),
        region: signal(s.default_region.clone()),
        default_region: signal(s.default_region),
        status: signal(None),
        loading: signal(false),
        error: signal(None),
        pings: signal(0u32),
        log: signal(Vec::new()),
        seq: signal(0u32),
        fixture: signal(fixture_env().0.clone()),
        syncs: signal(0u32),
    };
    on_mount(move || fetch_status(st, false));
    render! {
        View(
            style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column),
            accessibility: Accessibility::new().identifier("app-root"),
        ) {
            Show(when: move || st.dark.get()) { Shell(st: st, dark: true) }
            Show(when: move || !st.dark.get()) { Shell(st: st, dark: false) }
        }
    }
}

#[component]
fn shell(st: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Row, background_color: Color::hex(p.bg))) {
            View(style: css!(width: px(200), display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(16), gap: px(6), background_color: Color::hex(p.side))) {
                Text(value: "PocketLaunch", style: css!(color: Color::hex(p.text), font_size: px(18), font_weight: FontWeight::Bold, margin_bottom: px(12)))
                TabButton(st: st, dark: dark, label: "Overview", key: "overview", id: "tab-overview")
                TabButton(st: st, dark: dark, label: "Activity", key: "activity", id: "tab-activity")
                TabButton(st: st, dark: dark, label: "Settings", key: "settings", id: "tab-settings")
            }
            View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(24), gap: px(16))) {
                Show(when: move || st.tab.get() == "overview") { Overview(st: st, dark: dark) }
                Show(when: move || st.tab.get() == "activity") { Activity(st: st, dark: dark) }
                Show(when: move || st.tab.get() == "settings") { SettingsTab(st: st, dark: dark) }
            }
        }
    }
}

#[component]
fn tab_button(st: AppState, dark: bool, label: &'static str, key: &'static str, id: &'static str) -> Element {
    let p = pal(dark);
    let tap = move || if st.tab.get() != key { st.tab.set(key); log(st, format!("Switched to {label} tab")); };
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column)) {
            Show(when: move || st.tab.get() == key) {
                View(style: css!(padding: (px(12), px(14)), border_radius: px(10), background_color: Color::hex(p.accent)),
                     accessibility: Accessibility::new().identifier(id), on_tap: move |_| tap()) {
                    Text(value: label, style: css!(color: Color::hex(p.on_accent), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                }
            }
            Show(when: move || st.tab.get() != key) {
                View(style: css!(padding: (px(12), px(14)), border_radius: px(10)),
                     accessibility: Accessibility::new().identifier(id), on_tap: move |_| tap()) {
                    Text(value: label, style: css!(color: Color::hex(p.text), font_size: px(14), font_weight: FontWeight::Numeric(500)))
                }
            }
        }
    }
}

#[component]
fn chip(st: AppState, dark: bool, label: &'static str, value: &'static str, id: &'static str, default_pick: bool) -> Element {
    let p = pal(dark);
    let target = if default_pick { st.default_region } else { st.region };
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row)) {
            Show(when: move || target.get() == value) {
                View(style: css!(padding: (px(8), px(14)), border_radius: px(999), background_color: Color::hex(p.accent)),
                     accessibility: Accessibility::new().identifier(id), on_tap: move |_| select_region(st, value, default_pick)) {
                    Text(value: label, style: css!(color: Color::hex(p.on_accent), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                }
            }
            Show(when: move || target.get() != value) {
                View(style: css!(padding: (px(8), px(14)), border_radius: px(999), background_color: Color::hex(p.surface2)),
                     accessibility: Accessibility::new().identifier(id), on_tap: move |_| select_region(st, value, default_pick)) {
                    Text(value: label, style: css!(color: Color::hex(p.text), font_size: px(13), font_weight: FontWeight::Numeric(500)))
                }
            }
        }
    }
}

#[component]
fn kpi(st: AppState, dark: bool, label: &'static str, id: &'static str, kind: u8) -> Element {
    let p = pal(dark);
    let (_, fg) = pill(dark, label);
    let title = match label { "operational" => "Operational", "degraded" => "Degraded", _ => "Maintenance" };
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4), padding: px(16), border_radius: px(14), background_color: Color::hex(p.surface))) {
            Text(value: title, style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Numeric(500)))
            Text(
                value: computed(move || st.status.get().map(|s| match kind { 0 => s.summary.operational, 1 => s.summary.degraded, _ => s.summary.maintenance }.to_string()).unwrap_or_else(|| "—".into())),
                accessibility: Accessibility::new().identifier(id),
                style: css!(color: Color::hex(fg), font_size: px(30), font_weight: FontWeight::Bold),
            )
        }
    }
}

#[component]
fn overview(st: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: "PocketLaunch", style: css!(color: Color::hex(p.text), font_size: px(26), font_weight: FontWeight::Bold))
                    Text(value: computed(move || st.status.get().map(|s| format!("Generated {} · Sync #{}", s.generated_at, st.syncs.get())).unwrap_or_else(|| "Loading status…".into())),
                         style: css!(color: Color::hex(p.muted), font_size: px(13)))
                }
                View(style: css!(padding: (px(10), px(18)), border_radius: px(10), background_color: Color::hex(p.accent)),
                     accessibility: Accessibility::new().identifier("btn-refresh"),
                     on_tap: move |_| if !st.loading.get() { log(st, "Manual refresh".into()); fetch_status(st, true); }) {
                    Text(value: computed(move || if st.loading.get() { "Refreshing…".to_string() } else { "Refresh".to_string() }),
                         style: css!(color: Color::hex(p.on_accent), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                }
            }
            Show(when: move || st.error.get().is_some()) {
                Text(value: computed(move || format!("Could not load status: {}", st.error.get().unwrap_or_default())),
                     style: css!(color: Color::hex(if dark { 0xfca5a5 } else { 0xb91c1c }), font_size: px(13)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(12))) {
                Kpi(st: st, dark: dark, label: "operational", id: "kpi-operational", kind: 0)
                Kpi(st: st, dark: dark, label: "degraded", id: "kpi-degraded", kind: 1)
                Kpi(st: st, dark: dark, label: "maintenance", id: "kpi-maintenance", kind: 2)
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                Chip(st: st, dark: dark, label: REGIONS[0].0, value: REGIONS[0].1, id: "filter-region-all", default_pick: false)
                Chip(st: st, dark: dark, label: REGIONS[1].0, value: REGIONS[1].1, id: "filter-region-us-west-2", default_pick: false)
                Chip(st: st, dark: dark, label: REGIONS[2].0, value: REGIONS[2].1, id: "filter-region-us-east-1", default_pick: false)
                Chip(st: st, dark: dark, label: REGIONS[3].0, value: REGIONS[3].1, id: "filter-region-eu-central-1", default_pick: false)
                Chip(st: st, dark: dark, label: REGIONS[4].0, value: REGIONS[4].1, id: "filter-region-ap-northeast-1", default_pick: false)
            }
            Show(when: move || st.compact.get()) { ServiceList(st: st, dark: dark, compact: true) }
            Show(when: move || !st.compact.get()) { ServiceList(st: st, dark: dark, compact: false) }
        }
    }
}

#[component]
fn service_list(st: AppState, dark: bool, compact: bool) -> Element {
    let p = pal(dark);
    let gap = if compact { 6 } else { 12 };
    render! {
        ScrollView(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("service-list")) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(gap))) {
                Show(when: move || is_empty_filtered(st)) {
                    Text(value: "No services in this region.", style: css!(color: Color::hex(p.muted), font_size: px(14), padding: px(16)))
                }
                ForEach(
                    each: move || filtered(st),
                    key: |i: &ServiceItem| format!("{}|{}", i.id, i.state),
                    children: move |item: ReadSignal<ServiceItem>| {
                        let it = item.get();
                        let (pbg, pfg) = pill(dark, &it.state);
                        let pad = if compact { (px(8), px(14)) } else { (px(18), px(18)) };
                        render! {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12), padding: pad, border_radius: px(12), background_color: Color::hex(p.surface)),
                                 accessibility: Accessibility::new().identifier(format!("service-row-{}", it.id))) {
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(if compact { 2 } else { 6 }))) {
                                    Text(value: computed(move || item.get().service), style: css!(color: Color::hex(p.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8), align_items: AlignItems::Center)) {
                                        View(style: css!(padding: (px(2), px(8)), border_radius: px(6), background_color: Color::hex(p.surface2))) {
                                            Text(value: computed(move || item.get().region), style: css!(color: Color::hex(p.text), font_size: px(12)))
                                        }
                                        Text(value: computed(move || format!("Updated {}", item.get().updated_at)), style: css!(color: Color::hex(p.muted), font_size: px(12)))
                                    }
                                }
                                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(14), align_items: AlignItems::Center)) {
                                    Text(value: computed(move || format!("{} ms", item.get().latency_ms)), style: css!(color: Color::hex(p.text), font_size: px(13)))
                                    Text(value: computed(move || format!("{}%", item.get().uptime_pct)), style: css!(color: Color::hex(p.muted), font_size: px(13)))
                                    View(style: css!(padding: (px(4), px(10)), border_radius: px(999), background_color: Color::hex(pbg))) {
                                        Text(value: computed(move || item.get().state), style: css!(color: Color::hex(pfg), font_size: px(12), font_weight: FontWeight::Numeric(600)))
                                    }
                                }
                            }
                        }
                    },
                )
            }
        }
    }
}

#[component]
fn activity(st: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
            Text(value: "Activity", style: css!(color: Color::hex(p.text), font_size: px(26), font_weight: FontWeight::Bold))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, padding: px(18), border_radius: px(14), background_color: Color::hex(p.surface))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(2))) {
                    Text(value: "Ping checks", style: css!(color: Color::hex(p.muted), font_size: px(13)))
                    Text(value: computed(move || st.pings.get().to_string()), accessibility: Accessibility::new().identifier("ping-count"),
                         style: css!(color: Color::hex(p.text), font_size: px(34), font_weight: FontWeight::Bold))
                }
                View(style: css!(padding: (px(12), px(22)), border_radius: px(10), background_color: Color::hex(p.accent)),
                     accessibility: Accessibility::new().identifier("btn-ping-check"),
                     on_tap: move |_| { let n = st.pings.get() + 1; st.pings.set(n); log(st, format!("Ping check #{n}")); }) {
                    Text(value: "Ping Check", style: css!(color: Color::hex(p.on_accent), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                }
            }
            Text(value: "Session log", style: css!(color: Color::hex(p.text), font_size: px(16), font_weight: FontWeight::Numeric(600)))
            Show(when: move || st.seq.get() == 0) {
                Text(value: "No activity recorded yet.", style: css!(color: Color::hex(p.muted), font_size: px(14)))
            }
            ScrollView(style: css!(flex_grow: 1.0), accessibility: Accessibility::new().identifier("activity-log")) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6))) {
                    ForEach(
                        each: move || { let mut v = st.log.get(); v.reverse(); v },
                        key: |e: &LogEntry| e.seq,
                        children: move |e: ReadSignal<LogEntry>| render! {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(12), padding: (px(10), px(14)), border_radius: px(10), background_color: Color::hex(p.surface))) {
                                Text(value: computed(move || format!("#{}", e.get().seq)), style: css!(color: Color::hex(p.muted), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                                Text(value: computed(move || e.get().text), style: css!(color: Color::hex(p.text), font_size: px(13)))
                            }
                        },
                    )
                }
            }
        }
    }
}

#[component]
fn settings_tab(st: AppState, dark: bool) -> Element {
    let p = pal(dark);
    render! {
        ScrollView(style: css!(flex_grow: 1.0)) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(16))) {
                Text(value: "Settings", style: css!(color: Color::hex(p.text), font_size: px(26), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(14), padding: px(18), border_radius: px(14), background_color: Color::hex(p.surface))) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12))) {
                        Text(value: "Theme", style: css!(color: Color::hex(p.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                        View(style: css!(padding: (px(10), px(18)), border_radius: px(10), background_color: Color::hex(p.accent)),
                             accessibility: Accessibility::new().identifier("toggle-theme"),
                             on_tap: move |_| { let d = !st.dark.get(); st.dark.set(d); persist(st); log(st, format!("Theme set to {}", if d { "dark" } else { "light" })); }) {
                            Text(value: if dark { "Dark" } else { "Light" }, style: css!(color: Color::hex(p.on_accent), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, gap: px(12))) {
                        Text(value: "Row density", style: css!(color: Color::hex(p.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                        View(style: css!(padding: (px(10), px(18)), border_radius: px(10), background_color: Color::hex(p.surface2)),
                             accessibility: Accessibility::new().identifier("toggle-density"),
                             on_tap: move |_| { let c = !st.compact.get(); st.compact.set(c); persist(st); log(st, format!("Density set to {}", if c { "compact" } else { "comfortable" })); }) {
                            Text(value: computed(move || if st.compact.get() { "Compact".to_string() } else { "Comfortable".to_string() }),
                                 style: css!(color: Color::hex(p.text), font_size: px(14), font_weight: FontWeight::Numeric(600)))
                        }
                    }
                    Text(value: "Default region", style: css!(color: Color::hex(p.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8)), accessibility: Accessibility::new().identifier("select-default-region")) {
                        Chip(st: st, dark: dark, label: REGIONS[0].0, value: REGIONS[0].1, id: "default-region-all", default_pick: true)
                        Chip(st: st, dark: dark, label: REGIONS[1].0, value: REGIONS[1].1, id: "default-region-us-west-2", default_pick: true)
                        Chip(st: st, dark: dark, label: REGIONS[2].0, value: REGIONS[2].1, id: "default-region-us-east-1", default_pick: true)
                        Chip(st: st, dark: dark, label: REGIONS[3].0, value: REGIONS[3].1, id: "default-region-eu-central-1", default_pick: true)
                        Chip(st: st, dark: dark, label: REGIONS[4].0, value: REGIONS[4].1, id: "default-region-ap-northeast-1", default_pick: true)
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8), padding: px(18), border_radius: px(14), background_color: Color::hex(p.surface))) {
                    Text(value: "About / Build Info", style: css!(color: Color::hex(p.text), font_size: px(15), font_weight: FontWeight::Numeric(600)))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Text(value: "AppBench Season:", style: css!(color: Color::hex(p.muted), font_size: px(13)))
                        Text(value: computed(move || st.status.get().map(|s| s.season_id).unwrap_or_else(|| "Loading…".into())),
                             accessibility: Accessibility::new().identifier("about-season"),
                             style: css!(color: Color::hex(p.text), font_size: px(13), font_weight: FontWeight::Numeric(600)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                        Text(value: "Fixture URL:", style: css!(color: Color::hex(p.muted), font_size: px(13)))
                        Text(value: computed(move || st.fixture.get()), accessibility: Accessibility::new().identifier("about-fixture-url"),
                             style: css!(color: Color::hex(p.text), font_size: px(13)))
                    }
                    Text(value: "PocketLaunch 0.1.0 · spec 1.0.0", style: css!(color: Color::hex(p.muted), font_size: px(12)))
                }
            }
        }
    }
}
