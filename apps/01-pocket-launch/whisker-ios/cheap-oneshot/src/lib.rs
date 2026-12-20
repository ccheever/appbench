//! PocketLaunch — AppBench 01-pocket-launch.

use whisker::css::{
    AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent,
};
use whisker::prelude::*;
use whisker::runtime::view::Element;

#[whisker::main]
fn app() -> Element {
    render! {
        Root
    }
}

#[derive(Clone, Debug, serde::Deserialize)]
struct Summary {
    #[serde(default)]
    operational: i32,
    #[serde(default)]
    degraded: i32,
    #[serde(default)]
    maintenance: i32,
}

#[derive(Clone, Debug, serde::Deserialize)]
struct ServiceItem {
    #[serde(default)]
    id: String,
    #[serde(default)]
    service: String,
    #[serde(default)]
    region: String,
    #[serde(default)]
    state: String,
    #[serde(default, rename = "latencyMs")]
    latency_ms: i32,
    #[serde(default, rename = "uptimePct")]
    uptime_pct: f64,
    #[serde(default, rename = "updatedAt")]
    updated_at: String,
}

#[derive(Clone, Debug, serde::Deserialize)]
struct Payload {
    #[serde(default, rename = "generatedAt")]
    generated_at: String,
    #[serde(default, rename = "seasonId")]
    season_id: String,
    summary: Summary,
    #[serde(default)]
    items: Vec<ServiceItem>,
}

impl Default for Summary {
    fn default() -> Self {
        Self { operational: 0, degraded: 0, maintenance: 0 }
    }
}

#[cfg(target_arch = "wasm32")]
fn query_param(search: &str, key: &str) -> Option<String> {
    let s = search.trim_start_matches('?');
    for part in s.split('&') {
        let mut kv = part.splitn(2, '=');
        let k = kv.next().unwrap_or("");
        let v = kv.next().unwrap_or("");
        if k == key && !v.is_empty() {
            return Some(url_decode(v));
        }
    }
    None
}

#[cfg(target_arch = "wasm32")]
fn url_decode(s: &str) -> String {
    let mut out = String::new();
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '%' {
            let h1 = chars.next().unwrap_or('0');
            let h2 = chars.next().unwrap_or('0');
            let hex = format!("{h1}{h2}");
            if let Ok(b) = u8::from_str_radix(&hex, 16) {
                out.push(b as char);
            }
        } else if c == '+' {
            out.push(' ');
        } else {
            out.push(c);
        }
    }
    out
}

#[cfg(target_arch = "wasm32")]
fn read_nonce() -> String {
    web_sys::window()
        .and_then(|w| w.location().search().ok())
        .and_then(|s| query_param(&s, "runNonce"))
        .unwrap_or_else(|| "dev-local".into())
}

#[cfg(target_arch = "wasm32")]
fn persist(key: &str, val: &str) {
    if let Some(w) = web_sys::window() {
        if let Ok(Some(ls)) = w.local_storage() {
            let _ = ls.set_item(key, val);
        }
    }
}

#[cfg(target_arch = "wasm32")]
fn load_persist(key: &str) -> Option<String> {
    web_sys::window()?
        .local_storage()
        .ok()??
        .get_item(key)
        .ok()?
}

#[cfg(not(target_arch = "wasm32"))]
fn persist(key: &str, val: &str) {
    let p = std::env::temp_dir().join(format!("pocket-launch-{key}.txt"));
    let _ = std::fs::write(p, val);
}

#[cfg(not(target_arch = "wasm32"))]
fn load_persist(key: &str) -> Option<String> {
    let p = std::env::temp_dir().join(format!("pocket-launch-{key}.txt"));
    std::fs::read_to_string(p).ok().map(|s| s.trim().to_string())
}

fn push_log(log: RwSignal<Vec<String>>, msg: String) {
    let mut v = log.get();
    v.push(msg);
    if v.len() > 100 {
        let skip = v.len() - 100;
        v = v.into_iter().skip(skip).collect();
    }
    log.set(v);
}

fn do_fetch(
    base: RwSignal<String>,
    status: RwSignal<Option<Payload>>,
    loading: RwSignal<bool>,
) {
    loading.set(true);
    #[cfg(target_arch = "wasm32")]
    {
        let base_url = base.get();
        let nonce = read_nonce();
        wasm_bindgen_futures::spawn_local(async move {
            let url = format!("{}/api/v1/pocket/status", base_url.trim_end_matches('/'));
            let headers = web_sys::Headers::new().unwrap();
            let _ = headers.append("X-AppBench-Run-Nonce", &nonce);
            let mut init = web_sys::RequestInit::new();
            init.method("GET");
            init.mode(web_sys::RequestMode::Cors);
            init.headers(&headers);
            let req = web_sys::Request::new_with_str_and_init(&url, &init).unwrap();
            let win = web_sys::window().unwrap();
            if let Ok(p) = win.fetch_with_request(&req) {
                if let Ok(resp) = wasm_bindgen_futures::JsFuture::from(p).await {
                    if let Ok(r) = resp.dyn_into::<web_sys::Response>() {
                        if let Ok(Some(txt)) = wasm_bindgen_futures::JsFuture::from(r.text().unwrap()).await.map(|v| v.as_string()) {
                            if let Ok(parsed) = serde_json::from_str::<Payload>(&txt) {
                                status.set(Some(parsed));
                            }
                        }
                    }
                }
            }
            loading.set(false);
        });
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let base_url = base.get();
        std::thread::spawn(move || {
            let url = format!("{}/api/v1/pocket/status", base_url.trim_end_matches('/'));
            let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
            if let Ok(resp) = ureq::get(&url).set("X-AppBench-Run-Nonce", &nonce).call() {
                if let Ok(txt) = resp.into_string() {
                    if let Ok(parsed) = serde_json::from_str::<Payload>(&txt) {
                        status.set(Some(parsed));
                    }
                }
            }
            loading.set(false);
        });
    }
}

fn pill_color(state: &str, dark: bool) -> Color {
    match state {
        "operational" => {
            if dark { Color::hex(0x34d399) } else { Color::hex(0x047857) }
        }
        "degraded" => {
            if dark { Color::hex(0xfbbf24) } else { Color::hex(0xb45309) }
        }
        _ => {
            if dark { Color::hex(0xf87171) } else { Color::hex(0xb91c1c) }
        }
    }
}

#[component]
fn root() -> Element {
    let tab: RwSignal<String> = signal("overview".to_string());
    let theme: RwSignal<String> = signal("light".to_string());
    let density: RwSignal<String> = signal("comfortable".to_string());
    let region: RwSignal<String> = signal("All".to_string());
    let ping: RwSignal<i32> = signal(0);
    let log: RwSignal<Vec<String>> = signal(Vec::new());
    let loading: RwSignal<bool> = signal(false);
    let status: RwSignal<Option<Payload>> = signal(None);
    let fixture_url: RwSignal<String> =
        signal("http://127.0.0.1:4747".to_string());

    {
        let theme0 = theme.clone();
        let density0 = density.clone();
        let region0 = region.clone();
        let fixture0 = fixture_url.clone();
        let status0 = status.clone();
        let loading0 = loading.clone();
        on_mount(move || {
            #[cfg(target_arch = "wasm32")]
            {
                if let Some(t) = load_persist("pl-theme") {
                    if t == "dark" || t == "light" {
                        theme0.set(t);
                    }
                }
                if let Some(d) = load_persist("pl-density") {
                    density0.set(d);
                }
                if let Some(r) = load_persist("pl-region") {
                    region0.set(r);
                }
                if let Some(w) = web_sys::window() {
                    if let Ok(search) = w.location().search() {
                        if let Some(b) = query_param(&search, "fixtureBaseUrl") {
                            fixture0.set(b.clone());
                        }
                    }
                }
            }
            #[cfg(not(target_arch = "wasm32"))]
            {
                if let Ok(b) = std::env::var("APPBENCH_FIXTURE_BASE_URL") {
                    if !b.is_empty() {
                        fixture0.set(b);
                    }
                }
                if let Some(t) = load_persist("theme") {
                    if t == "dark" || t == "light" {
                        theme0.set(t);
                    }
                }
                if let Some(d) = load_persist("density") {
                    density0.set(d);
                }
                if let Some(r) = load_persist("region") {
                    region0.set(r);
                }
            }
            do_fetch(fixture0, status0, loading0);
        });
    }

    let dark = theme.get() == "dark";
    let bg = if dark { Color::hex(0x0f172a) } else { Color::hex(0xf8fafc) };
    let card_bg = if dark { Color::hex(0x1e293b) } else { Color::hex(0xffffff) };
    let txt = if dark { Color::hex(0xf1f5f9) } else { Color::hex(0x0f172a) };
    let sub = if dark { Color::hex(0x94a3b8) } else { Color::hex(0x475569) };
    let bar_bg = if dark { Color::hex(0x1e293b) } else { Color::hex(0xffffff) };
    let row_pad: i32 = if density.get() == "compact" { 6 } else { 12 };
    let fixture_show = fixture_url.clone();

    let tab_ov = tab.clone();
    let tab_ac = tab.clone();
    let tab_se = tab.clone();
    let tab_ov2 = tab.clone();
    let tab_ac2 = tab.clone();
    let tab_se2 = tab.clone();
    let log_ov = log.clone();
    let log_ac = log.clone();
    let log_se = log.clone();
    let theme_t = theme.clone();
    let theme_lbl = theme.clone();
    let density_t = density.clone();
    let density_lbl = density.clone();
    let region_all = region.clone();
    let region_w = region.clone();
    let region_e = region.clone();
    let region_eu = region.clone();
    let region_ap = region.clone();
    let region_cur = region.clone();
    let ping_b = ping.clone();
    let ping_t = ping.clone();
    let log_ping = log.clone();
    let log_refresh = log.clone();
    let status_r = status.clone();
    let loading_r = loading.clone();
    let fixture_r = fixture_url.clone();
    let status_f = status.clone();
    let region_f = region.clone();
    let log_list = log.clone();
    let status_kpi_o = status.clone();
    let status_kpi_d = status.clone();
    let status_kpi_m = status.clone();
    let status_season = status.clone();
    let status_gen = status.clone();
    let loading_show = loading.clone();
    let theme_show = theme.clone();
    let density_show = density.clone();
    let region_pick_all = region.clone();
    let region_pick_w = region.clone();
    let region_pick_e = region.clone();
    let region_pick_eu = region.clone();
    let region_pick_ap = region.clone();

    render! {
        View(
            style: css!(
                flex_grow: 1.0,
                display: Display::Flex,
                flex_direction: FlexDirection::Column,
                background_color: bg,
                padding: px(16),
                gap: px(12),
            ),
            accessibility: Accessibility::new().identifier("app-root"),
        ) {
            Text(
                value: "PocketLaunch",
                style: css!(color: txt, font_size: px(24), font_weight: FontWeight::Bold),
            )
            View(style: css!(
                display: Display::Flex,
                flex_direction: FlexDirection::Row,
                gap: px(8),
                background_color: bar_bg,
                padding: px(8),
                border_radius: px(12),
            )) {
                View(
                    style: css!(
                        display: Display::Flex,
                        flex_direction: FlexDirection::Row,
                        justify_content: JustifyContent::Center,
                        align_items: AlignItems::Center,
                        padding: (px(12), px(16)),
                        border_radius: px(8),
                        background_color: if tab.get() == "overview" { Color::hex(0x2563eb) } else { Color::hex(0x000000) },
                    ),
                    accessibility: Accessibility::new().identifier("tab-overview"),
                    on_tap: move |_| { tab_ov.set("overview".into()); push_log(log_ov.clone(), "tab:overview".into()); },
                ) {
                    Text(value: "Overview", style: css!(color: if tab_ov2.get() == "overview" { Color::hex(0xffffff) } else { txt }, font_size: px(15), font_weight: FontWeight::Bold))
                }
                View(
                    style: css!(
                        display: Display::Flex,
                        flex_direction: FlexDirection::Row,
                        justify_content: JustifyContent::Center,
                        align_items: AlignItems::Center,
                        padding: (px(12), px(16)),
                        border_radius: px(8),
                        background_color: if tab.get() == "activity" { Color::hex(0x2563eb) } else { Color::hex(0x000000) },
                    ),
                    accessibility: Accessibility::new().identifier("tab-activity"),
                    on_tap: move |_| { tab_ac.set("activity".into()); push_log(log_ac.clone(), "tab:activity".into()); },
                ) {
                    Text(value: "Activity", style: css!(color: if tab_ac2.get() == "activity" { Color::hex(0xffffff) } else { txt }, font_size: px(15), font_weight: FontWeight::Bold))
                }
                View(
                    style: css!(
                        display: Display::Flex,
                        flex_direction: FlexDirection::Row,
                        justify_content: JustifyContent::Center,
                        align_items: AlignItems::Center,
                        padding: (px(12), px(16)),
                        border_radius: px(8),
                        background_color: if tab.get() == "settings" { Color::hex(0x2563eb) } else { Color::hex(0x000000) },
                    ),
                    accessibility: Accessibility::new().identifier("tab-settings"),
                    on_tap: move |_| { tab_se.set("settings".into()); push_log(log_se.clone(), "tab:settings".into()); },
                ) {
                    Text(value: "Settings", style: css!(color: if tab_se2.get() == "settings" { Color::hex(0xffffff) } else { txt }, font_size: px(15), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move || tab.get() == "overview") {
                View(style: css!(
                    display: Display::Flex,
                    flex_direction: FlexDirection::Row,
                    gap: px(8),
                )) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(12), border_radius: px(12))) {
                        Text(value: "Operational", style: css!(color: sub, font_size: px(12)))
                        Text(value: computed(move || status_kpi_o.get().map(|s| format!("{}", s.summary.operational)).unwrap_or_else(|| "0".into())), accessibility: Accessibility::new().identifier("kpi-operational"), style: css!(color: txt, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(12), border_radius: px(12))) {
                        Text(value: "Degraded", style: css!(color: sub, font_size: px(12)))
                        Text(value: computed(move || status_kpi_d.get().map(|s| format!("{}", s.summary.degraded)).unwrap_or_else(|| "0".into())), accessibility: Accessibility::new().identifier("kpi-degraded"), style: css!(color: txt, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(12), border_radius: px(12))) {
                        Text(value: "Maintenance", style: css!(color: sub, font_size: px(12)))
                        Text(value: computed(move || status_kpi_m.get().map(|s| format!("{}", s.summary.maintenance)).unwrap_or_else(|| "0".into())), accessibility: Accessibility::new().identifier("kpi-maintenance"), style: css!(color: txt, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                    View(accessibility: Accessibility::new().identifier("filter-region-all"), on_tap: move |_| { region_all.set("All".into()); persist("pl-theme-region", "All"); persist("region", "All"); persist("pl-region", "All"); }, style: css!(background_color: card_bg, padding: (px(10), px(14)), border_radius: px(16))) {
                        Text(value: "All", style: css!(color: txt, font_size: px(14), font_weight: FontWeight::Bold))
                    }
                    View(accessibility: Accessibility::new().identifier("filter-region-us-west-2"), on_tap: move |_| { region_w.set("us-west-2".into()); persist("pl-region", "us-west-2"); persist("region", "us-west-2"); }, style: css!(background_color: card_bg, padding: (px(10), px(14)), border_radius: px(16))) {
                        Text(value: "us-west-2", style: css!(color: txt, font_size: px(14)))
                    }
                    View(on_tap: move |_| { region_e.set("us-east-1".into()); persist("pl-region", "us-east-1"); persist("region", "us-east-1"); }, style: css!(background_color: card_bg, padding: (px(10), px(14)), border_radius: px(16))) {
                        Text(value: "us-east-1", style: css!(color: txt, font_size: px(14)))
                    }
                    View(on_tap: move |_| { region_eu.set("eu-central-1".into()); persist("pl-region", "eu-central-1"); persist("region", "eu-central-1"); }, style: css!(background_color: card_bg, padding: (px(10), px(14)), border_radius: px(16))) {
                        Text(value: "eu-central-1", style: css!(color: txt, font_size: px(14)))
                    }
                    View(on_tap: move |_| { region_ap.set("ap-northeast-1".into()); persist("pl-region", "ap-northeast-1"); persist("region", "ap-northeast-1"); }, style: css!(background_color: card_bg, padding: (px(10), px(14)), border_radius: px(16))) {
                        Text(value: "ap-northeast-1", style: css!(color: txt, font_size: px(14)))
                    }
                }
                View(
                    accessibility: Accessibility::new().identifier("btn-refresh"),
                    on_tap: move |_| { push_log(log_refresh.clone(), "refresh".into()); do_fetch(fixture_r.clone(), status_r.clone(), loading_r.clone()); },
                    style: css!(background_color: Color::hex(0x2563eb), padding: (px(12), px(16)), border_radius: px(10), align_items: AlignItems::Center),
                ) {
                    Text(value: "Refresh", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
                }
                Show(when: move || loading_show.get()) {
                    Text(value: "Loading…", style: css!(color: sub, font_size: px(13)))
                }
                Text(value: computed(move || status_gen.get().map(|s| format!("Updated: {}", s.generated_at)).unwrap_or_else(|| "Updated: —".into())), style: css!(color: sub, font_size: px(12)))
                ScrollView(
                    style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(8)),
                    accessibility: Accessibility::new().identifier("service-list"),
                ) {
                    ForEach(
                        each: move || {
                            let cur = region_f.get();
                            match status_f.get() {
                                None => Vec::new(),
                                Some(p) => p.items.into_iter().filter(|i| cur == "All" || i.region == cur).collect::<Vec<ServiceItem>>(),
                            }
                        },
                        key: |item: &ServiceItem| item.id.clone(),
                        children: move |item: ReadSignal<ServiceItem>| {
                            let it = item.get();
                            let sid = format!("service-row-{}", it.id.clone());
                            let pill = pill_color(it.state.as_str(), theme_show.get() == "dark");
                            let svc = it.service.clone();
                            let rg = it.region.clone();
                            let st = it.state.clone();
                            let lat = format!("{} ms", it.latency_ms);
                            let up = format!("{:.2}%", it.uptime_pct);
                            render! {
                                View(
                                    style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(row_pad), border_radius: px(12), gap: px(4)),
                                    accessibility: Accessibility::new().identifier(sid),
                                ) {
                                    Text(value: svc, style: css!(color: txt, font_size: px(16), font_weight: FontWeight::Bold))
                                    Text(value: rg, style: css!(color: sub, font_size: px(13)))
                                    Text(value: st, style: css!(color: pill, font_size: px(13), font_weight: FontWeight::Bold))
                                    Text(value: lat, style: css!(color: txt, font_size: px(13)))
                                    Text(value: up, style: css!(color: txt, font_size: px(13)))
                                }
                            }
                        }
                    )
                }
            }
            Show(when: move || tab.clone().get() == "activity") {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10), background_color: card_bg, padding: px(14), border_radius: px(12))) {
                    Text(value: "Ping Check", style: css!(color: txt, font_size: px(18), font_weight: FontWeight::Bold))
                    Text(value: computed(move || format!("{}", ping_t.get())), accessibility: Accessibility::new().identifier("ping-count"), style: css!(color: txt, font_size: px(32), font_weight: FontWeight::Bold))
                    View(accessibility: Accessibility::new().identifier("btn-ping-check"), on_tap: move |_| { ping_b.set(ping_b.get() + 1); push_log(log_ping.clone(), format!("ping:{}", ping_b.get() + 1)); }, style: css!(background_color: Color::hex(0x16a34a), padding: (px(12), px(16)), border_radius: px(10), align_items: AlignItems::Center)) {
                        Text(value: "Ping Check", style: css!(color: Color::hex(0xffffff), font_size: px(15), font_weight: FontWeight::Bold))
                    }
                }
                ScrollView(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6))) {
                    ForEach(each: move || log_list.get(), key: |item: &String| item.clone(), children: move |item: ReadSignal<String>| {
                        let v = item.get();
                        render! {
                            View(style: css!(background_color: card_bg, padding: px(10), border_radius: px(8))) {
                                Text(value: v, style: css!(color: txt, font_size: px(13)))
                            }
                        }
                    })
                }
            }
            Show(when: move || tab.clone().get() == "settings") {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(10))) {
                    View(accessibility: Accessibility::new().identifier("toggle-theme"), on_tap: move |_| { let n = if theme_t.get() == "dark" { "light" } else { "dark" }; theme_t.set(n.into()); persist("pl-theme", n); persist("theme", n); }, style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, background_color: card_bg, padding: px(14), border_radius: px(12))) {
                        Text(value: computed(move || format!("Theme: {}", theme_lbl.get())), style: css!(color: txt, font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    View(accessibility: Accessibility::new().identifier("toggle-density"), on_tap: move |_| { let n = if density_t.get() == "compact" { "comfortable" } else { "compact" }; density_t.set(n.into()); persist("pl-density", n); persist("density", n); }, style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, justify_content: JustifyContent::SpaceBetween, align_items: AlignItems::Center, background_color: card_bg, padding: px(14), border_radius: px(12))) {
                        Text(value: computed(move || format!("Density: {}", density_lbl.get())), style: css!(color: txt, font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    View(accessibility: Accessibility::new().identifier("select-default-region"), style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(14), border_radius: px(12), gap: px(8))) {
                        Text(value: computed(move || format!("Default region: {}", region_cur.get())), style: css!(color: txt, font_size: px(15), font_weight: FontWeight::Bold))
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                            View(on_tap: move |_| { region_pick_all.set("All".into()); persist("pl-region", "All"); persist("region", "All"); }, style: css!(background_color: bg, padding: (px(10), px(12)), border_radius: px(8))) {
                                Text(value: "All", style: css!(color: txt, font_size: px(13)))
                            }
                            View(on_tap: move |_| { region_pick_w.set("us-west-2".into()); persist("pl-region", "us-west-2"); persist("region", "us-west-2"); }, style: css!(background_color: bg, padding: (px(10), px(12)), border_radius: px(8))) {
                                Text(value: "us-west-2", style: css!(color: txt, font_size: px(13)))
                            }
                            View(on_tap: move |_| { region_pick_e.set("us-east-1".into()); persist("pl-region", "us-east-1"); persist("region", "us-east-1"); }, style: css!(background_color: bg, padding: (px(10), px(12)), border_radius: px(8))) {
                                Text(value: "us-east-1", style: css!(color: txt, font_size: px(13)))
                            }
                            View(on_tap: move |_| { region_pick_eu.set("eu-central-1".into()); persist("pl-region", "eu-central-1"); persist("region", "eu-central-1"); }, style: css!(background_color: bg, padding: (px(10), px(12)), border_radius: px(8))) {
                                Text(value: "eu-central-1", style: css!(color: txt, font_size: px(13)))
                            }
                            View(on_tap: move |_| { region_pick_ap.set("ap-northeast-1".into()); persist("pl-region", "ap-northeast-1"); persist("region", "ap-northeast-1"); }, style: css!(background_color: bg, padding: (px(10), px(12)), border_radius: px(8))) {
                                Text(value: "ap-northeast-1", style: css!(color: txt, font_size: px(13)))
                            }
                        }
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, background_color: card_bg, padding: px(14), border_radius: px(12), gap: px(4))) {
                        Text(value: "About / Build Info", style: css!(color: txt, font_size: px(16), font_weight: FontWeight::Bold))
                        Text(value: computed(move || status_season.get().map(|s| format!("Season {}", s.season_id)).unwrap_or_else(|| "Season —".into())), accessibility: Accessibility::new().identifier("about-season"), style: css!(color: txt, font_size: px(14)))
                        Text(value: computed(move || fixture_show.get()), style: css!(color: sub, font_size: px(12)))
                        Text(value: computed(move || format!("Density {}", density_show.get())), style: css!(color: sub, font_size: px(12)))
                    }
                }
            }
        }
    }
}
