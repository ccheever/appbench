use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
struct Summary { operational: i32, degraded: i32, maintenance: i32 }
#[derive(Debug, Clone, Deserialize, Serialize)]
struct ServiceItem {
    id: String, service: String, region: String, state: String,
    #[serde(rename = "latencyMs")] latency_ms: i32,
    #[serde(rename = "uptimePct")] uptime_pct: f64,
    #[serde(rename = "updatedAt")] updated_at: String,
}
#[derive(Debug, Clone, Deserialize, Serialize)]
struct StatusResponse {
    #[serde(rename = "generatedAt")] generated_at: String,
    #[serde(rename = "seasonId")] season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

#[whisker::main]
fn app() -> Element { render! { Root } }

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::JsCast;

#[cfg(target_arch = "wasm32")]
fn query_param(search: &str, key: &str) -> Option<String> {
    for part in search.trim_start_matches('?').split('&') {
        let mut kv = part.splitn(2, '=');
        if let (Some(k), Some(v)) = (kv.next(), kv.next()) {
            if k == key { return Some(v.to_string()); }
        }
    }
    None
}
#[cfg(target_arch = "wasm32")]
fn fixture_cfg() -> (String, String) {
    let mut base = "http://127.0.0.1:4747".to_string();
    let mut nonce = "dev-local".to_string();
    if let Some(w) = web_sys::window() {
        if let Ok(s) = w.location().search() {
            if let Some(b) = query_param(&s, "fixtureBaseUrl") { if !b.is_empty() { base = b; } }
            if let Some(n) = query_param(&s, "runNonce") { if !n.is_empty() { nonce = n; } }
        }
    }
    (base, nonce)
}
#[cfg(target_arch = "wasm32")]
fn load_persist() -> (bool, String, bool) {
    let mut dark = false; let mut region = "All".to_string(); let mut compact = false;
    if let Some(w) = web_sys::window() {
        if let Ok(Some(ls)) = w.local_storage() {
            if let Ok(Some(v)) = ls.get_item("pl-theme") { dark = v == "dark"; }
            if let Ok(Some(v)) = ls.get_item("pl-region") { if !v.is_empty() { region = v; } }
            if let Ok(Some(v)) = ls.get_item("pl-density") { compact = v == "compact"; }
        }
    }
    (dark, region, compact)
}
#[cfg(target_arch = "wasm32")]
fn save_persist(dark: bool, region: &str, compact: bool) {
    if let Some(w) = web_sys::window() {
        if let Ok(Some(ls)) = w.local_storage() {
            let _ = ls.set_item("pl-theme", if dark { "dark" } else { "light" });
            let _ = ls.set_item("pl-region", region);
            let _ = ls.set_item("pl-density", if compact { "compact" } else { "comfortable" });
        }
    }
}
#[cfg(target_arch = "wasm32")]
fn save_region_only(region: &str) {
    if let Some(w) = web_sys::window() {
        if let Ok(Some(ls)) = w.local_storage() { let _ = ls.set_item("pl-region", region); }
    }
}
#[cfg(target_arch = "wasm32")]
fn do_fetch(base: String, nonce: String, status: RwSignal<Option<StatusResponse>>, loading: RwSignal<bool>, genat: RwSignal<String>) {
    loading.set(true);
    wasm_bindgen_futures::spawn_local(async move {
        let url = format!("{}/api/v1/pocket/status", base);
        let mut init = web_sys::RequestInit::new();
        init.set_method("GET");
        init.set_mode(web_sys::RequestMode::Cors);
        let headers = web_sys::Headers::new().unwrap();
        let _ = headers.set("X-AppBench-Run-Nonce", &nonce);
        init.set_headers(&headers);
        let req: web_sys::Request = match web_sys::Request::new_with_str_and_init(&url, &init) {
            Ok(r) => r, Err(_) => { loading.set(false); return; }
        };
        let w: web_sys::Window = match web_sys::window() {
            Some(w) => w, None => { loading.set(false); return; }
        };
        let prom: js_sys::Promise = match w.fetch_with_request(&req) {
            Ok(p) => p, Err(_) => { loading.set(false); return; }
        };
        let jsv: wasm_bindgen::JsValue = match wasm_bindgen_futures::JsFuture::from(prom).await {
            Ok(v) => v, Err(_) => { loading.set(false); return; }
        };
        let resp: web_sys::Response = match jsv.dyn_into() {
            Ok(r) => r, Err(_) => { loading.set(false); return; }
        };
        let tp: js_sys::Promise = match resp.text() {
            Ok(t) => t, Err(_) => { loading.set(false); return; }
        };
        let tv: wasm_bindgen::JsValue = match wasm_bindgen_futures::JsFuture::from(tp).await {
            Ok(v) => v, Err(_) => { loading.set(false); return; }
        };
        let s: String = match tv.as_string() {
            Some(s) => s, None => { loading.set(false); return; }
        };
        if let Ok(parsed) = serde_json::from_str::<StatusResponse>(&s) {
            genat.set(parsed.generated_at.clone());
            status.set(Some(parsed));
        }
        loading.set(false);
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn load_persist() -> (bool, String, bool) {
    let p = std::path::PathBuf::from("/tmp/pocket-launch-settings.json");
    if let Ok(s) = std::fs::read_to_string(p) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
            let dark = v.get("theme").and_then(|x| x.as_str()) == Some("dark");
            let region = v.get("region").and_then(|x| x.as_str()).unwrap_or("All").to_string();
            let compact = v.get("density").and_then(|x| x.as_str()) == Some("compact");
            return (dark, region, compact);
        }
    }
    (false, "All".into(), false)
}
#[cfg(not(target_arch = "wasm32"))]
fn save_persist(dark: bool, region: &str, compact: bool) {
    let v = serde_json::json!({"theme": if dark {"dark"} else {"light"}, "region": region, "density": if compact {"compact"} else {"comfortable"}});
    let _ = std::fs::write("/tmp/pocket-launch-settings.json", v.to_string());
}
#[cfg(not(target_arch = "wasm32"))]
fn save_region_only(_r: &str) {}
#[cfg(not(target_arch = "wasm32"))]
fn do_fetch_native(status: RwSignal<Option<StatusResponse>>, loading: RwSignal<bool>, genat: RwSignal<String>) {
    loading.set(true);
    let url = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
    let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
    std::thread::spawn(move || {
        let body = ureq::get(&format!("{url}/api/v1/pocket/status")).set("X-AppBench-Run-Nonce", &nonce).call().ok().and_then(|r| r.into_string().ok());
        let disp = runtime_dispatcher();
        disp.dispatch(move || {
            if let Some(b) = body { if let Ok(p) = serde_json::from_str::<StatusResponse>(&b) { genat.set(p.generated_at.clone()); status.set(Some(p)); } }
            loading.set(false);
        });
    });
}

#[cfg(target_arch = "wasm32")]
fn fixture_url() -> String { fixture_cfg().0 }
#[cfg(not(target_arch = "wasm32"))]
fn fixture_url() -> String { std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into()) }

#[component]
fn root() -> Element {
    let tab = signal("overview".to_string());
    let status: RwSignal<Option<StatusResponse>> = signal(None);
    let loading = signal(false);
    let genat = signal(String::new());
    let (d0, r0, c0) = load_persist();
    let dark = signal(d0);
    let region = signal(r0);
    let compact = signal(c0);
    let ping = signal(0);
    let log: RwSignal<Vec<String>> = signal(vec!["app launched".to_string()]);

    on_mount(move || {
        #[cfg(target_arch = "wasm32")]
        { let (base, nonce) = fixture_cfg(); do_fetch(base, nonce, status, loading, genat); }
        #[cfg(not(target_arch = "wasm32"))]
        { do_fetch_native(status, loading, genat); }
    });

    let bg: ReadSignal<Color> = computed(move || if dark.get() { Color::hex(0x0f172a) } else { Color::hex(0xf8fafc) });
    let card: ReadSignal<Color> = computed(move || if dark.get() { Color::hex(0x1e293b) } else { Color::hex(0xffffff) });
    let ink: ReadSignal<Color> = computed(move || if dark.get() { Color::hex(0xf1f5f9) } else { Color::hex(0x0f172a) });
    let sub: ReadSignal<Color> = computed(move || if dark.get() { Color::hex(0xcbd5e1) } else { Color::hex(0x475569) });

    render! {
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(16), gap: px(12), background_color: bg.get()), accessibility: Accessibility::new().identifier("app-root")) {
            Text(value: "PocketLaunch", style: css!(color: ink.get(), font_size: px(24), font_weight: FontWeight::Bold))
            Text(value: computed(move || if genat.get().is_empty() { "Loading status…".to_string() } else { format!("Updated: {}", genat.get()) }), style: css!(color: sub.get(), font_size: px(12)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(10), px(16)), border_radius: px(10), background_color: if tab.get() == "overview" { Color::hex(0x2563eb) } else { card.get() }), accessibility: Accessibility::new().identifier("tab-overview"), on_tap: move |_| { tab.set("overview".to_string()); let mut v = log.get(); v.push("tab: overview".to_string()); log.set(v); }) {
                    Text(value: "Overview", style: css!(color: if tab.get() == "overview" { Color::hex(0xffffff) } else { ink.get() }, font_size: px(14), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(10), px(16)), border_radius: px(10), background_color: if tab.get() == "activity" { Color::hex(0x2563eb) } else { card.get() }), accessibility: Accessibility::new().identifier("tab-activity"), on_tap: move |_| { tab.set("activity".to_string()); let mut v = log.get(); v.push("tab: activity".to_string()); log.set(v); }) {
                    Text(value: "Activity", style: css!(color: if tab.get() == "activity" { Color::hex(0xffffff) } else { ink.get() }, font_size: px(14), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(10), px(16)), border_radius: px(10), background_color: if tab.get() == "settings" { Color::hex(0x2563eb) } else { card.get() }), accessibility: Accessibility::new().identifier("tab-settings"), on_tap: move |_| { tab.set("settings".to_string()); let mut v = log.get(); v.push("tab: settings".to_string()); log.set(v); }) {
                    Text(value: "Settings", style: css!(color: if tab.get() == "settings" { Color::hex(0xffffff) } else { ink.get() }, font_size: px(14), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || tab.get() == "overview") {
                OverviewTab(status: status, loading: loading, genat: genat, region: region, compact: compact, ink: ink, sub: sub, card: card, log: log)
            }
            Show(when: move || tab.get() == "activity") {
                ActivityTab(ping: ping, log: log, ink: ink, sub: sub, card: card)
            }
            Show(when: move || tab.get() == "settings") {
                SettingsTab(dark: dark, compact: compact, region: region, status: status, ink: ink, sub: sub, card: card, log: log)
            }
        }
    }
}

#[component]
fn overview_tab(status: RwSignal<Option<StatusResponse>>, loading: RwSignal<bool>, genat: RwSignal<String>, region: RwSignal<String>, compact: RwSignal<bool>, ink: ReadSignal<Color>, sub: ReadSignal<Color>, card: ReadSignal<Color>, log: RwSignal<Vec<String>>) -> Element {
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: card.get())) {
                    Text(value: "Operational", style: css!(color: sub.get(), font_size: px(12)))
                    Text(value: computed(move || format!("{}", status.get().map(|s| s.summary.operational).unwrap_or(0))), accessibility: Accessibility::new().identifier("kpi-operational"), style: css!(color: Color::hex(0x16a34a), font_size: px(22), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: card.get())) {
                    Text(value: "Degraded", style: css!(color: sub.get(), font_size: px(12)))
                    Text(value: computed(move || format!("{}", status.get().map(|s| s.summary.degraded).unwrap_or(0))), accessibility: Accessibility::new().identifier("kpi-degraded"), style: css!(color: Color::hex(0xd97706), font_size: px(22), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: card.get())) {
                    Text(value: "Maintenance", style: css!(color: sub.get(), font_size: px(12)))
                    Text(value: computed(move || format!("{}", status.get().map(|s| s.summary.maintenance).unwrap_or(0))), accessibility: Accessibility::new().identifier("kpi-maintenance"), style: css!(color: Color::hex(0xdc2626), font_size: px(22), font_weight: FontWeight::Bold))
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                FilterChip(label: "All", rid: "filter-region-all", region: region, log: log, ink: ink, card: card)
                FilterChip(label: "us-west-2", rid: "filter-region-us-west-2", region: region, log: log, ink: ink, card: card)
                FilterChip(label: "us-east-1", rid: "filter-region-us-east-1", region: region, log: log, ink: ink, card: card)
                FilterChip(label: "eu-central-1", rid: "filter-region-eu-central-1", region: region, log: log, ink: ink, card: card)
                FilterChip(label: "ap-northeast-1", rid: "filter-region-ap-northeast-1", region: region, log: log, ink: ink, card: card)
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(10), px(16)), border_radius: px(10), background_color: Color::hex(0x2563eb), align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween), accessibility: Accessibility::new().identifier("btn-refresh"), on_tap: move |_| {
                let mut v = log.get(); v.push("manual refresh".to_string()); log.set(v);
                #[cfg(target_arch = "wasm32")]
                { let (b, n) = fixture_cfg(); do_fetch(b, n, status, loading, genat); }
                #[cfg(not(target_arch = "wasm32"))]
                { do_fetch_native(status, loading, genat); }
            }) {
                Text(value: computed(move || if loading.get() { "Refreshing…".to_string() } else { "Refresh".to_string() }), style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
            }
            ScrollView(accessibility: Accessibility::new().identifier("service-list")) {
                ForEach(each: move || { let r = region.get(); let items = status.get().map(|s| s.items).unwrap_or_default(); if r == "All" { items } else { items.into_iter().filter(|i| i.region == r).collect::<Vec<_>>() } }, key: |item: &ServiceItem| item.id.clone(), children: move |item: ReadSignal<ServiceItem>| render! {
                    ServiceRow(item: item, ink: ink, sub: sub, card: card, compact: compact)
                })
            }
        }
    }
}

#[component]
fn service_row(item: ReadSignal<ServiceItem>, ink: ReadSignal<Color>, sub: ReadSignal<Color>, card: ReadSignal<Color>, compact: RwSignal<bool>) -> Element {
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: if compact.get() { px(6) } else { px(14) }, border_radius: px(12), gap: px(4), background_color: card.get()), accessibility: Accessibility::new().identifier(format!("service-row-{}", item.get().id))) {
            Text(value: computed(move || item.get().service.clone()), style: css!(color: ink.get(), font_size: px(16), font_weight: FontWeight::Bold))
            Text(value: computed(move || format!("{} · {} ms · {}%", item.get().region.clone(), item.get().latency_ms, item.get().uptime_pct)), style: css!(color: sub.get(), font_size: px(13)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(4), px(10)), border_radius: px(8), background_color: if item.get().state == "operational" { Color::hex(0xdcfce7) } else if item.get().state == "degraded" { Color::hex(0xfef3c7) } else { Color::hex(0xfee2e2) })) {
                Text(value: computed(move || item.get().state.clone()), style: css!(color: if item.get().state == "operational" { Color::hex(0x14532d) } else if item.get().state == "degraded" { Color::hex(0x78350f) } else { Color::hex(0x7f1d1d) }, font_size: px(12), font_weight: FontWeight::Bold))
            }
        }
    }
}

#[component]
fn filter_chip(label: &'static str, rid: &'static str, region: RwSignal<String>, log: RwSignal<Vec<String>>, ink: ReadSignal<Color>, card: ReadSignal<Color>) -> Element {
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(10), px(14)), border_radius: px(16), background_color: if region.get() == label { Color::hex(0x2563eb) } else { card.get() }), accessibility: Accessibility::new().identifier(rid), on_tap: move |_| { region.set(label.to_string()); save_region_only(label); let mut v = log.get(); v.push(format!("filter: {}", label)); log.set(v); }) {
            Text(value: label, style: css!(color: if region.get() == label { Color::hex(0xffffff) } else { ink.get() }, font_size: px(13), font_weight: FontWeight::Bold))
        }
    }
}

#[component]
fn activity_tab(ping: RwSignal<i32>, log: RwSignal<Vec<String>>, ink: ReadSignal<Color>, sub: ReadSignal<Color>, card: ReadSignal<Color>) -> Element {
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(8), background_color: card.get())) {
                Text(value: "Ping Check", style: css!(color: ink.get(), font_size: px(16), font_weight: FontWeight::Bold))
                Text(value: computed(move || format!("{}", ping.get())), accessibility: Accessibility::new().identifier("ping-count"), style: css!(color: ink.get(), font_size: px(32), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(18)), border_radius: px(10), background_color: Color::hex(0x16a34a)), accessibility: Accessibility::new().identifier("btn-ping-check"), on_tap: move |_| { ping.set(ping.get() + 1); let mut v = log.get(); v.push(format!("ping check #{}", ping.get())); log.set(v); }) {
                    Text(value: "Ping Check", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(6), background_color: card.get())) {
                Text(value: "Activity Log", style: css!(color: ink.get(), font_size: px(15), font_weight: FontWeight::Bold))
                ForEach(each: move || log.get(), key: |item: &String| item.clone(), children: move |item: ReadSignal<String>| render! {
                    Text(value: computed(move || item.get()), style: css!(color: sub.get(), font_size: px(13)))
                })
            }
        }
    }
}

#[component]
fn settings_tab(dark: RwSignal<bool>, compact: RwSignal<bool>, region: RwSignal<String>, status: RwSignal<Option<StatusResponse>>, ink: ReadSignal<Color>, sub: ReadSignal<Color>, card: ReadSignal<Color>, log: RwSignal<Vec<String>>) -> Element {
    render! {
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10))) {
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: px(14), border_radius: px(12), background_color: card.get(), align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween), accessibility: Accessibility::new().identifier("toggle-theme"), on_tap: move |_| { dark.set(!dark.get()); save_persist(dark.get(), &region.get(), compact.get()); let mut v = log.get(); v.push(format!("theme: {}", if dark.get() { "dark".to_string() } else { "light".to_string() })); log.set(v); }) {
                Text(value: computed(move || format!("Theme: {}", if dark.get() { "Dark".to_string() } else { "Light".to_string() })), style: css!(color: ink.get(), font_size: px(15), font_weight: FontWeight::Bold))
                Text(value: computed(move || if dark.get() { "On".to_string() } else { "Off".to_string() }), style: css!(color: sub.get(), font_size: px(14)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: px(14), border_radius: px(12), background_color: card.get(), align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween), accessibility: Accessibility::new().identifier("toggle-density"), on_tap: move |_| { compact.set(!compact.get()); save_persist(dark.get(), &region.get(), compact.get()); let mut v = log.get(); v.push("density toggled".to_string()); log.set(v); }) {
                Text(value: computed(move || format!("Density: {}", if compact.get() { "Compact".to_string() } else { "Comfortable".to_string() })), style: css!(color: ink.get(), font_size: px(15), font_weight: FontWeight::Bold))
                Text(value: computed(move || if compact.get() { "Compact".to_string() } else { "Comfortable".to_string() }), style: css!(color: sub.get(), font_size: px(14)))
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(8), background_color: card.get()), accessibility: Accessibility::new().identifier("select-default-region")) {
                Text(value: "Default Region", style: css!(color: ink.get(), font_size: px(15), font_weight: FontWeight::Bold))
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                    FilterChip(label: "All", rid: "pref-region-all", region: region, log: log, ink: ink, card: card)
                    FilterChip(label: "us-west-2", rid: "pref-region-us-west-2", region: region, log: log, ink: ink, card: card)
                    FilterChip(label: "eu-central-1", rid: "pref-region-eu-central-1", region: region, log: log, ink: ink, card: card)
                }
            }
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(4), background_color: card.get())) {
                Text(value: "About / Build Info", style: css!(color: ink.get(), font_size: px(15), font_weight: FontWeight::Bold))
                Text(value: computed(move || format!("Season: {}", status.get().map(|s| s.season_id).unwrap_or_else(|| "—".to_string()))), accessibility: Accessibility::new().identifier("about-season"), style: css!(color: ink.get(), font_size: px(14)))
                Text(value: computed(move || format!("Fixture: {}", fixture_url())), style: css!(color: sub.get(), font_size: px(12)))
            }
        }
    }
}
