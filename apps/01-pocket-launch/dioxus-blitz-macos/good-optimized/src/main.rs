use dioxus::prelude::*;
use futures_channel::oneshot;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

const REGIONS: [&str; 5] = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const MAX_WINDOWS: u32 = 3;

type FetchResult = Result<StatusPayload, String>;
static PRELOAD: Mutex<Option<oneshot::Receiver<FetchResult>>> = Mutex::new(None);

fn main() {
    // Kick off the status request before the renderer/GPU initializes.
    let rx = spawn_fetch_thread();
    if let Ok(mut slot) = PRELOAD.lock() {
        *slot = Some(rx);
    }
    dioxus_native::launch(app);
}

// ---------- Data model ----------

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct Summary {
    operational: u32,
    degraded: u32,
    maintenance: u32,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    latency_ms: u32,
    uptime_pct: f64,
    updated_at: String,
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
struct StatusPayload {
    generated_at: String,
    season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
struct Settings {
    theme: String,
    region: String,
    compact: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { theme: "light".into(), region: "all".into(), compact: false }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Tab {
    Overview,
    Activity,
    Settings,
}

// ---------- Environment, persistence, network ----------

fn base_url() -> String {
    std::env::var("APPBENCH_FIXTURE_BASE_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http://127.0.0.1:4747".to_string())
}

fn run_nonce() -> String {
    std::env::var("APPBENCH_RUN_NONCE").unwrap_or_default()
}

fn settings_path() -> Option<PathBuf> {
    let home = std::env::var("HOME").ok()?;
    Some(PathBuf::from(home).join("Library/Application Support/PocketLaunch/settings.json"))
}

fn load_settings() -> Settings {
    settings_path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(s: Settings) {
    std::thread::spawn(move || {
        if let Some(path) = settings_path() {
            if let Some(dir) = path.parent() {
                let _ = std::fs::create_dir_all(dir);
            }
            if let Ok(json) = serde_json::to_string(&s) {
                let _ = std::fs::write(path, json);
            }
        }
    });
}

fn fetch_status(base: &str, nonce: &str) -> FetchResult {
    let url = format!("{}/api/v1/pocket/status", base.trim_end_matches('/'));
    let resp = ureq::get(&url)
        .set("X-AppBench-Run-Nonce", nonce)
        .timeout(Duration::from_secs(10))
        .call()
        .map_err(|e| e.to_string())?;
    resp.into_json::<StatusPayload>().map_err(|e| e.to_string())
}

fn spawn_fetch_thread() -> oneshot::Receiver<FetchResult> {
    let (tx, rx) = oneshot::channel();
    std::thread::spawn(move || {
        let _ = tx.send(fetch_status(&base_url(), &run_nonce()));
    });
    rx
}

fn await_fetch(
    rx: oneshot::Receiver<FetchResult>,
    mut status: Signal<Option<StatusPayload>>,
    mut loading: Signal<bool>,
    mut error: Signal<Option<String>>,
) {
    spawn(async move {
        match rx.await {
            Ok(Ok(p)) => status.set(Some(p)),
            Ok(Err(e)) => error.set(Some(e)),
            Err(_) => error.set(Some("Request cancelled".into())),
        }
        loading.set(false);
    });
}

fn start_fetch(status: Signal<Option<StatusPayload>>, mut loading: Signal<bool>, mut error: Signal<Option<String>>) {
    loading.set(true);
    error.set(None);
    await_fetch(spawn_fetch_thread(), status, loading, error);
}

fn log_push(mut log: Signal<Vec<String>>, msg: impl Into<String>) {
    let mut w = log.write();
    let n = w.len() + 1;
    w.push(format!("#{n:03}  {}", msg.into()));
}

// ---------- Theme ----------

#[derive(Clone, Copy)]
struct Palette {
    dark: bool,
    bg: &'static str,
    side: &'static str,
    surface: &'static str,
    text: &'static str,
    muted: &'static str,
    border: &'static str,
    accent: &'static str,
    accent_text: &'static str,
    chip: &'static str,
}

fn palette(dark: bool) -> Palette {
    if dark {
        Palette { dark, bg: "#0f1115", side: "#161a21", surface: "#1c212b", text: "#f1f4f9", muted: "#a9b2c3",
            border: "#2c3442", accent: "#7aa7ff", accent_text: "#0b1220", chip: "#252c38" }
    } else {
        Palette { dark, bg: "#f4f6fa", side: "#ffffff", surface: "#ffffff", text: "#141824", muted: "#4f586b",
            border: "#dde2ea", accent: "#2457d6", accent_text: "#ffffff", chip: "#eef1f6" }
    }
}

fn pill_colors(state: &str, dark: bool) -> (&'static str, &'static str) {
    match (state, dark) {
        ("operational", false) => ("#dcfce7", "#14532d"),
        ("operational", true) => ("#14532d", "#bbf7d0"),
        ("degraded", false) => ("#fef3c7", "#78350f"),
        ("degraded", true) => ("#713f12", "#fde68a"),
        ("maintenance", false) => ("#dbeafe", "#1e3a8a"),
        ("maintenance", true) => ("#1e3a8a", "#bfdbfe"),
        (_, false) => ("#e5e7eb", "#1f2937"),
        (_, true) => ("#374151", "#e5e7eb"),
    }
}

fn button_style(active: bool, p: &Palette) -> String {
    let (bg, fg, bd) = if active { (p.accent, p.accent_text, p.accent) } else { (p.chip, p.text, p.border) };
    format!("background:{bg}; color:{fg}; border:1px solid {bd}; border-radius:8px; padding:8px 14px; \
             min-height:32px; font-size:14px; font-weight:600; cursor:pointer;")
}

fn card_style(p: &Palette) -> String {
    format!("background:{}; border:1px solid {}; border-radius:12px; padding:16px;", p.surface, p.border)
}

fn region_label(r: &str) -> &str {
    if r == "all" { "All" } else { r }
}

// ---------- UI ----------

fn service_row(item: &ServiceItem, p: &Palette, compact: bool) -> Element {
    let (pill_bg, pill_fg) = pill_colors(&item.state, p.dark);
    let pad = if compact { "6px 12px" } else { "16px 18px" };
    let gap = if compact { "2px" } else { "6px" };
    let latency = format!("{} ms", item.latency_ms);
    let uptime = format!("{:.2}%", item.uptime_pct);
    rsx! {
        div {
            key: "{item.id}",
            "data-testid": "service-row-{item.id}",
            role: "listitem",
            style: "display:flex; align-items:center; justify-content:space-between; gap:12px; padding:{pad}; \
                    background:{p.surface}; border:1px solid {p.border}; border-radius:10px;",
            div { style: "display:flex; flex-direction:column; gap:{gap}; flex:1; min-width:0;",
                span { style: "font-size:15px; font-weight:600; color:{p.text};", "{item.service}" }
                div { style: "display:flex; gap:8px; align-items:center; flex-wrap:wrap;",
                    span { style: "font-size:12px; color:{p.text}; background:{p.chip}; border:1px solid {p.border}; \
                                   border-radius:6px; padding:2px 8px;", "{item.region}" }
                    span { style: "font-size:12px; color:{p.muted};", "Updated {item.updated_at}" }
                }
            }
            div { style: "display:flex; align-items:center; gap:14px; flex-shrink:0;",
                span { style: "font-size:13px; color:{p.text}; font-weight:500;", "{latency}" }
                span { style: "font-size:13px; color:{p.muted};", "{uptime}" }
                span { style: "background:{pill_bg}; color:{pill_fg}; border-radius:999px; padding:3px 10px; \
                               font-size:12px; font-weight:700;", "{item.state}" }
            }
        }
    }
}

fn app() -> Element {
    let initial = use_hook(load_settings);
    let mut dark = use_signal(|| initial.theme == "dark");
    let mut region = use_signal(|| {
        if REGIONS.contains(&initial.region.as_str()) { initial.region.clone() } else { "all".to_string() }
    });
    let mut compact = use_signal(|| initial.compact);
    let mut tab = use_signal(|| Tab::Overview);
    let status = use_signal(|| None::<StatusPayload>);
    let loading = use_signal(|| true);
    let error = use_signal(|| None::<String>);
    let log = use_signal(Vec::<String>::new);
    let mut pings = use_signal(|| 0u32);
    let mut windows = use_signal(|| 1u32);
    let fixture = use_hook(base_url);

    use_hook(move || {
        let pre = PRELOAD.lock().ok().and_then(|mut s| s.take());
        match pre {
            Some(rx) => await_fetch(rx, status, loading, error),
            None => await_fetch(spawn_fetch_thread(), status, loading, error),
        }
    });

    let rows = use_memo(move || {
        let r = region.read();
        status
            .read()
            .as_ref()
            .map(|s| s.items.iter().filter(|i| *r == "all" || i.region == *r).cloned().collect::<Vec<_>>())
            .unwrap_or_default()
    });
    let entries = use_memo(move || log.read().iter().rev().cloned().collect::<Vec<String>>());

    let persist = move || {
        save_settings(Settings {
            theme: if dark() { "dark".into() } else { "light".into() },
            region: region(),
            compact: compact(),
        })
    };

    let mut open_window = move || {
        if windows() >= MAX_WINDOWS {
            return;
        }
        if let Ok(exe) = std::env::current_exe() {
            if std::process::Command::new(exe).spawn().is_ok() {
                windows += 1;
                log_push(log, format!("Opened new window ({} of {MAX_WINDOWS})", windows()));
            }
        }
    };

    let p = palette(dark());
    let (summary, season, generated) = {
        let s = status.read();
        (
            s.as_ref().map(|s| s.summary.clone()).unwrap_or_default(),
            s.as_ref().map(|s| s.season_id.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| "Loading…".into()),
            s.as_ref().map(|s| s.generated_at.clone()).unwrap_or_default(),
        )
    };
    let cur_region = region();
    let is_compact = compact();
    let is_loading = loading();
    let row_gap = if is_compact { "4px" } else { "10px" };
    let (warn_bg, warn_fg) = pill_colors("degraded", p.dark);

    let tabs = [(Tab::Overview, "tab-overview", "Overview"), (Tab::Activity, "tab-activity", "Activity"), (Tab::Settings, "tab-settings", "Settings")];
    let kpis = [("kpi-operational", "Operational", summary.operational, "operational"),
                ("kpi-degraded", "Degraded", summary.degraded, "degraded"),
                ("kpi-maintenance", "Maintenance", summary.maintenance, "maintenance")];

    rsx! {
        div {
            "data-testid": "app-root",
            tabindex: "0",
            style: "display:flex; flex-direction:row; width:100vw; height:100vh; background:{p.bg}; color:{p.text}; \
                    font-family:-apple-system, 'Helvetica Neue', Helvetica, sans-serif; font-size:14px;",
            onkeydown: move |evt: KeyboardEvent| {
                if evt.modifiers().contains(Modifiers::META) && evt.key().to_string().eq_ignore_ascii_case("n") {
                    open_window();
                }
            },
            nav {
                role: "tablist",
                style: "display:flex; flex-direction:column; gap:6px; width:190px; flex-shrink:0; padding:20px 12px; \
                        background:{p.side}; border-right:1px solid {p.border};",
                div { style: "font-size:17px; font-weight:800; padding:0 8px 14px 8px; color:{p.text};", "PocketLaunch" }
                for (t, id, label) in tabs {
                    button {
                        key: "{id}",
                        "data-testid": "{id}",
                        role: "tab",
                        "aria-selected": if tab() == t { "true" } else { "false" },
                        style: "{button_style(tab() == t, &p)} text-align:left; width:100%;",
                        onclick: move |_| {
                            if tab() != t {
                                tab.set(t);
                                log_push(log, format!("Switched to {label} tab"));
                            }
                        },
                        "{label}"
                    }
                }
                div { style: "flex:1;" }
                button {
                    "data-testid": "btn-new-window",
                    style: "{button_style(false, &p)} width:100%;",
                    disabled: windows() >= MAX_WINDOWS,
                    onclick: move |_| open_window(),
                    "New Window (⌘N)"
                }
                span { style: "font-size:12px; color:{p.muted}; padding:4px 8px;", "Windows: {windows()} / {MAX_WINDOWS}" }
            }
            main {
                style: "flex:1; display:flex; flex-direction:column; gap:16px; padding:24px 28px; overflow-y:auto; min-width:0;",
                if let Some(err) = error() {
                    div { "data-testid": "error-banner",
                        style: "background:{warn_bg}; color:{warn_fg}; border-radius:10px; padding:10px 14px; font-weight:600;",
                        "Could not load status: {err}"
                    }
                }
                match tab() {
                    Tab::Overview => rsx! {
                        div { style: "display:flex; align-items:center; justify-content:space-between; gap:12px;",
                            div { style: "display:flex; flex-direction:column; gap:4px;",
                                h1 { style: "margin:0; font-size:26px; font-weight:800; color:{p.text};", "PocketLaunch" }
                                span { style: "font-size:13px; color:{p.muted};",
                                    if generated.is_empty() { "Fetching live status…" } else { "Generated {generated}" }
                                }
                            }
                            button {
                                "data-testid": "btn-refresh",
                                style: "{button_style(true, &p)}",
                                disabled: is_loading,
                                onclick: move |_| {
                                    log_push(log, "Manual refresh");
                                    start_fetch(status, loading, error);
                                },
                                if is_loading { "Refreshing…" } else { "Refresh" }
                            }
                        }
                        if is_loading {
                            div { "data-testid": "loading-indicator", style: "font-size:13px; color:{p.accent}; font-weight:600;",
                                "● Loading latest status…"
                            }
                        }
                        div { style: "display:flex; gap:12px; flex-wrap:wrap;",
                            for (id, label, value, state) in kpis {
                                div { key: "{id}", style: "{card_style(&p)} flex:1; min-width:140px; display:flex; flex-direction:column; gap:6px;",
                                    div { style: "display:flex; align-items:center; gap:8px;",
                                        span { style: "width:10px; height:10px; border-radius:5px; background:{pill_colors(state, false).1};" }
                                        span { style: "font-size:13px; color:{p.muted}; font-weight:600;", "{label}" }
                                    }
                                    span { "data-testid": "{id}", style: "font-size:30px; font-weight:800; color:{p.text};", "{value}" }
                                }
                            }
                        }
                        div { style: "display:flex; gap:8px; flex-wrap:wrap;",
                            for r in REGIONS {
                                button {
                                    key: "{r}",
                                    "data-testid": "filter-region-{r}",
                                    "aria-pressed": if cur_region == r { "true" } else { "false" },
                                    style: "{button_style(cur_region == r, &p)}",
                                    onclick: move |_| {
                                        if region() != r {
                                            region.set(r.to_string());
                                            persist();
                                            log_push(log, format!("Filter changed to {}", region_label(r)));
                                        }
                                    },
                                    "{region_label(r)}"
                                }
                            }
                        }
                        span { style: "font-size:13px; color:{p.muted};", "Showing {rows.read().len()} services" }
                        div {
                            "data-testid": "service-list",
                            role: "list",
                            style: "display:flex; flex-direction:column; gap:{row_gap};",
                            {rows.read().iter().map(|it| service_row(it, &p, is_compact))}
                            if rows.read().is_empty() && !is_loading {
                                div { style: "{card_style(&p)} color:{p.muted};", "No services match this region." }
                            }
                        }
                    },
                    Tab::Activity => rsx! {
                        h1 { style: "margin:0; font-size:26px; font-weight:800; color:{p.text};", "Activity" }
                        div { style: "{card_style(&p)} display:flex; align-items:center; justify-content:space-between; gap:12px;",
                            div { style: "display:flex; flex-direction:column; gap:4px;",
                                span { style: "font-size:13px; color:{p.muted}; font-weight:600;", "Ping checks" }
                                span { "data-testid": "ping-count", style: "font-size:30px; font-weight:800; color:{p.text};", "{pings()}" }
                            }
                            button {
                                "data-testid": "btn-ping-check",
                                style: "{button_style(true, &p)}",
                                onclick: move |_| {
                                    pings += 1;
                                    log_push(log, format!("Ping check #{}", pings()));
                                },
                                "Ping Check"
                            }
                        }
                        div { "data-testid": "activity-log", style: "{card_style(&p)} display:flex; flex-direction:column; gap:6px;",
                            span { style: "font-size:13px; color:{p.muted}; font-weight:600;", "Session log ({entries.read().len()})" }
                            if entries.read().is_empty() {
                                span { style: "color:{p.muted};", "No actions recorded yet." }
                            }
                            for e in entries.read().iter() {
                                div { key: "{e}", style: "padding:6px 0; border-top:1px solid {p.border}; color:{p.text}; font-family:Menlo, monospace; font-size:13px;", "{e}" }
                            }
                        }
                    },
                    Tab::Settings => rsx! {
                        h1 { style: "margin:0; font-size:26px; font-weight:800; color:{p.text};", "Settings" }
                        div { style: "{card_style(&p)} display:flex; flex-direction:column; gap:14px;",
                            div { style: "display:flex; align-items:center; justify-content:space-between; gap:12px;",
                                span { style: "font-weight:600; color:{p.text};", "Theme" }
                                button {
                                    "data-testid": "toggle-theme",
                                    role: "switch",
                                    "aria-checked": if dark() { "true" } else { "false" },
                                    style: "{button_style(dark(), &p)}",
                                    onclick: move |_| {
                                        dark.toggle();
                                        persist();
                                        log_push(log, format!("Theme set to {}", if dark() { "Dark" } else { "Light" }));
                                    },
                                    if dark() { "Dark" } else { "Light" }
                                }
                            }
                            div { style: "display:flex; align-items:center; justify-content:space-between; gap:12px;",
                                span { style: "font-weight:600; color:{p.text};", "Row density" }
                                button {
                                    "data-testid": "toggle-density",
                                    role: "switch",
                                    "aria-checked": if is_compact { "true" } else { "false" },
                                    style: "{button_style(is_compact, &p)}",
                                    onclick: move |_| {
                                        compact.toggle();
                                        persist();
                                        log_push(log, format!("Density set to {}", if compact() { "Compact" } else { "Comfortable" }));
                                    },
                                    if is_compact { "Compact" } else { "Comfortable" }
                                }
                            }
                            div { style: "display:flex; flex-direction:column; gap:8px;",
                                span { style: "font-weight:600; color:{p.text};", "Default region" }
                                div { "data-testid": "select-default-region", role: "radiogroup", style: "display:flex; gap:8px; flex-wrap:wrap;",
                                    for r in REGIONS {
                                        button {
                                            key: "{r}",
                                            "data-testid": "default-region-{r}",
                                            role: "radio",
                                            "aria-checked": if cur_region == r { "true" } else { "false" },
                                            style: "{button_style(cur_region == r, &p)}",
                                            onclick: move |_| {
                                                region.set(r.to_string());
                                                persist();
                                                log_push(log, format!("Default region set to {}", region_label(r)));
                                            },
                                            "{region_label(r)}"
                                        }
                                    }
                                }
                            }
                        }
                        div { style: "{card_style(&p)} display:flex; flex-direction:column; gap:10px;",
                            span { style: "font-size:13px; color:{p.muted}; font-weight:700;", "ABOUT / BUILD INFO" }
                            div { style: "display:flex; justify-content:space-between; gap:12px;",
                                span { style: "color:{p.muted};", "AppBench Season" }
                                span { "data-testid": "about-season", style: "font-weight:700; color:{p.text};", "{season}" }
                            }
                            div { style: "display:flex; justify-content:space-between; gap:12px;",
                                span { style: "color:{p.muted};", "Fixture URL" }
                                span { "data-testid": "about-fixture-url", style: "font-weight:600; color:{p.text};", "{fixture}" }
                            }
                            div { style: "display:flex; justify-content:space-between; gap:12px;",
                                span { style: "color:{p.muted};", "Version" }
                                span { style: "font-weight:600; color:{p.text};", "1.0.0" }
                            }
                        }
                    },
                }
            }
        }
    }
}
