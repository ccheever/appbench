use dioxus::prelude::*;
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;
use web_sys::{Request, RequestInit, RequestMode, Response};

const REGIONS: [&str; 4] = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const ALL_REGIONS: [&str; 5] = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const DEFAULT_BASE: &str = "http://127.0.0.1:4747";

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

// ---------- Data ----------

#[derive(Deserialize, Clone, Debug, PartialEq, Default)]
struct Summary {
    #[serde(default)]
    operational: u32,
    #[serde(default)]
    degraded: u32,
    #[serde(default)]
    maintenance: u32,
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    latency_ms: u64,
    uptime_pct: f64,
    #[serde(default)]
    updated_at: String,
}

#[derive(Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct StatusPayload {
    #[serde(default)]
    generated_at: String,
    #[serde(default)]
    season_id: String,
    #[serde(default)]
    summary: Summary,
    #[serde(default)]
    items: Vec<ServiceItem>,
}

#[derive(Clone, Debug, PartialEq)]
struct Config {
    base: String,
    nonce: String,
}

#[derive(Clone, Copy, PartialEq)]
enum Tab {
    Overview,
    Activity,
    Settings,
}

impl Tab {
    fn label(self) -> &'static str {
        match self {
            Tab::Overview => "Overview",
            Tab::Activity => "Activity",
            Tab::Settings => "Settings",
        }
    }
    fn test_id(self) -> &'static str {
        match self {
            Tab::Overview => "tab-overview",
            Tab::Activity => "tab-activity",
            Tab::Settings => "tab-settings",
        }
    }
}

struct Palette {
    bg: &'static str,
    surface: &'static str,
    text: &'static str,
    muted: &'static str,
    border: &'static str,
    accent: &'static str,
    accent_text: &'static str,
    chip: &'static str,
    shadow: &'static str,
}

const LIGHT: Palette = Palette {
    bg: "#f1f5f9",
    surface: "#ffffff",
    text: "#0f172a",
    muted: "#475569",
    border: "#e2e8f0",
    accent: "#1d4ed8",
    accent_text: "#ffffff",
    chip: "#e2e8f0",
    shadow: "0 1px 2px rgba(15,23,42,0.06)",
};

const DARK: Palette = Palette {
    bg: "#0b1120",
    surface: "#1e293b",
    text: "#f1f5f9",
    muted: "#a3b1c6",
    border: "#334155",
    accent: "#60a5fa",
    accent_text: "#0b1120",
    chip: "#273449",
    shadow: "0 1px 2px rgba(0,0,0,0.4)",
};

fn palette(dark: bool) -> &'static Palette {
    if dark {
        &DARK
    } else {
        &LIGHT
    }
}

// ---------- Helpers ----------

fn read_config() -> Config {
    let search = web_sys::window()
        .and_then(|w| w.location().search().ok())
        .unwrap_or_default();
    let mut base = DEFAULT_BASE.to_string();
    let mut nonce = String::new();
    for pair in search.trim_start_matches('?').split('&') {
        let mut kv = pair.splitn(2, '=');
        let key = kv.next().unwrap_or("");
        let raw = kv.next().unwrap_or("").replace('+', " ");
        let val = js_sys::decode_uri_component(&raw)
            .map(String::from)
            .unwrap_or(raw);
        match key {
            "fixtureBaseUrl" if !val.is_empty() => base = val,
            "runNonce" => nonce = val,
            _ => {}
        }
    }
    Config {
        base: base.trim_end_matches('/').to_string(),
        nonce,
    }
}

fn storage() -> Option<web_sys::Storage> {
    web_sys::window()?.local_storage().ok()?
}

fn load_pref(key: &str) -> Option<String> {
    storage()?.get_item(key).ok()?
}

fn save_pref(key: &str, val: &str) {
    if let Some(s) = storage() {
        let _ = s.set_item(key, val);
    }
}

fn push_log(mut log: Signal<Vec<String>>, msg: impl Into<String>) {
    let mut w = log.write();
    let n = w.len() + 1;
    w.push(format!("#{:03} · {}", n, msg.into()));
}

fn region_label(r: &str) -> &str {
    if r == "all" {
        "All"
    } else {
        r
    }
}

async fn fetch_status(cfg: Config) -> Result<StatusPayload, String> {
    let err = |e: JsValue| format!("{:?}", e);
    let opts = RequestInit::new();
    opts.set_method("GET");
    opts.set_mode(RequestMode::Cors);
    let url = format!("{}/api/v1/pocket/status", cfg.base);
    let req = Request::new_with_str_and_init(&url, &opts).map_err(err)?;
    req.headers()
        .set("X-AppBench-Run-Nonce", &cfg.nonce)
        .map_err(err)?;
    let win = web_sys::window().ok_or("No window available")?;
    let resp: Response = JsFuture::from(win.fetch_with_request(&req))
        .await
        .map_err(|_| format!("Network error reaching {}", url))?
        .dyn_into()
        .map_err(err)?;
    if !resp.ok() {
        return Err(format!("Server responded HTTP {}", resp.status()));
    }
    let body = JsFuture::from(resp.text().map_err(err)?)
        .await
        .map_err(err)?;
    let text = body.as_string().ok_or("Empty response body")?;
    serde_json::from_str(&text).map_err(|e| format!("Invalid JSON: {}", e))
}

fn pill_colors(state: &str, dark: bool) -> (&'static str, &'static str, &'static str) {
    match (state, dark) {
        ("operational", false) => ("#dcfce7", "#14532d", "#16a34a"),
        ("operational", true) => ("#14532d", "#bbf7d0", "#4ade80"),
        ("degraded", false) => ("#fef3c7", "#78350f", "#d97706"),
        ("degraded", true) => ("#713f12", "#fde68a", "#fbbf24"),
        ("maintenance", false) => ("#dbeafe", "#1e3a8a", "#2563eb"),
        ("maintenance", true) => ("#1e3a8a", "#bfdbfe", "#93c5fd"),
        (_, false) => ("#e2e8f0", "#1e293b", "#64748b"),
        (_, true) => ("#334155", "#e2e8f0", "#94a3b8"),
    }
}

// ---------- Memoized row ----------

#[component]
fn ServiceRow(item: ServiceItem, dark: bool, compact: bool) -> Element {
    let p = palette(dark);
    let (pbg, pfg, dot) = pill_colors(&item.state, dark);
    let pad = if compact { "8px 14px" } else { "18px 18px" };
    rsx! {
        li {
            "data-testid": "service-row-{item.id}",
            style: "background:{p.surface};border:1px solid {p.border};border-radius:14px;box-shadow:{p.shadow};padding:{pad};display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;",
            div { style: "display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 220px;",
                div { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;",
                    span { style: "font-weight:700;font-size:1rem;overflow-wrap:anywhere;", "{item.service}" }
                    span { style: "background:{p.chip};color:{p.text};border-radius:6px;padding:2px 8px;font-size:0.78rem;font-family:ui-monospace,Menlo,monospace;white-space:nowrap;", "{item.region}" }
                }
                span { style: "color:{p.muted};font-size:0.8rem;overflow-wrap:anywhere;", "Updated {item.updated_at}" }
            }
            div { style: "display:flex;flex-wrap:wrap;gap:14px;align-items:center;",
                span { style: "font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap;", "{item.latency_ms} ms" }
                span { style: "font-variant-numeric:tabular-nums;color:{p.muted};font-weight:600;white-space:nowrap;", "{item.uptime_pct}%" }
                span {
                    style: "display:inline-flex;align-items:center;gap:6px;background:{pbg};color:{pfg};border:1px solid {dot};padding:3px 10px;border-radius:999px;font-size:0.8rem;font-weight:700;text-transform:capitalize;white-space:nowrap;",
                    span { style: "width:8px;height:8px;border-radius:50%;background:{dot};display:inline-block;" }
                    "{item.state}"
                }
            }
        }
    }
}

// ---------- App ----------

fn app() -> Element {
    let cfg = use_signal(read_config);
    let mut tab = use_signal(|| Tab::Overview);
    let mut dark = use_signal(|| load_pref("pocket.theme").as_deref() == Some("dark"));
    let mut compact = use_signal(|| load_pref("pocket.density").as_deref() == Some("compact"));
    let mut region = use_signal(|| {
        load_pref("pocket.region")
            .filter(|r| r == "all" || REGIONS.contains(&r.as_str()))
            .unwrap_or_else(|| "all".to_string())
    });
    let mut status = use_signal(|| None::<StatusPayload>);
    let mut loading = use_signal(|| false);
    let mut error = use_signal(|| None::<String>);
    let mut pings = use_signal(|| 0u32);
    let log = use_signal(Vec::<String>::new);

    // Captures only Copy signals, so the closure itself is Copy.
    let load = move || {
        spawn(async move {
            loading.set(true);
            error.set(None);
            let c = cfg.peek().clone();
            match fetch_status(c).await {
                Ok(p) => status.set(Some(p)),
                Err(e) => error.set(Some(e)),
            }
            loading.set(false);
        })
    };
    // Kick off the fetch during the first render (earlier than use_effect).
    use_hook(move || load());

    let is_dark = dark();
    let is_compact = compact();
    let is_loading = loading();
    let p = palette(is_dark);
    let (bg, surface, text, muted, border, chip) = (p.bg, p.surface, p.text, p.muted, p.border, p.chip);
    let row_gap = if is_compact { "6px" } else { "12px" };
    let card = format!(
        "background:{};border:1px solid {};border-radius:14px;box-shadow:{};",
        surface, border, p.shadow
    );
    let btn_primary = format!(
        "background:{};color:{};border:none;border-radius:10px;padding:10px 18px;min-height:44px;font-size:0.95rem;font-weight:600;cursor:pointer;",
        p.accent, p.accent_text
    );
    let btn_ghost = format!(
        "background:transparent;color:{};border:none;border-radius:10px;padding:8px 16px;min-height:44px;font-size:0.95rem;font-weight:600;cursor:pointer;",
        text
    );
    let chip_on = format!("{}padding:8px 14px;border-radius:999px;font-size:0.88rem;", btn_primary);
    let chip_off = format!(
        "background:{};color:{};border:1px solid {};border-radius:999px;padding:8px 14px;min-height:44px;font-size:0.88rem;font-weight:600;cursor:pointer;",
        surface, text, border
    );
    let tab_on = format!("{}padding:8px 16px;", btn_primary);
    let refresh_style = format!("{}opacity:{};", btn_primary, if is_loading { "0.75" } else { "1" });
    let (err_bg, err_fg, err_border) = if is_dark {
        ("#450a0a", "#fecaca", "#7f1d1d")
    } else {
        ("#fee2e2", "#7f1d1d", "#fca5a5")
    };
    let theme_attr = if is_dark { "dark" } else { "light" };
    let theme_label = if is_dark { "Dark mode" } else { "Light mode" };
    let theme_btn = if is_dark { "🌙 Dark" } else { "☀️ Light" };
    let density_label = if is_compact { "Compact rows" } else { "Comfortable rows" };
    let density_btn = if is_compact { "Compact" } else { "Comfortable" };
    let fixture_url = cfg.peek().base.clone();

    let cur_tab = tab();
    let cur_region = region();

    let st = status.read();
    let items: Vec<ServiceItem> = st
        .as_ref()
        .map(|s| {
            s.items
                .iter()
                .filter(|i| cur_region == "all" || i.region == cur_region)
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    let item_count = items.len();
    let no_items = items.is_empty() && !is_loading;
    let kpi = |f: fn(&Summary) -> u32| -> String {
        st.as_ref()
            .map(|s| f(&s.summary).to_string())
            .unwrap_or_else(|| "…".into())
    };
    let kpis = [
        ("Operational", "kpi-operational", kpi(|s| s.operational), "#16a34a"),
        ("Degraded", "kpi-degraded", kpi(|s| s.degraded), "#d97706"),
        ("Maintenance", "kpi-maintenance", kpi(|s| s.maintenance), "#2563eb"),
    ];
    let season = st
        .as_ref()
        .map(|s| s.season_id.clone())
        .unwrap_or_else(|| "Loading…".into());
    let generated = st.as_ref().map(|s| s.generated_at.clone()).unwrap_or_default();
    drop(st);
    let has_generated = !generated.is_empty();

    let log_r = log.read();
    let log_empty = log_r.is_empty();
    let entries: Vec<(usize, String)> = log_r.iter().cloned().enumerate().rev().collect();
    drop(log_r);
    let error_msg = error();

    rsx! {
        style { "body {{ margin:0; }} * {{ box-sizing:border-box; }} button:focus-visible, select:focus-visible {{ outline:3px solid #60a5fa; outline-offset:2px; }}" }
        div {
            "data-testid": "app-root",
            "data-theme": theme_attr,
            style: "min-height:100vh;background:{bg};color:{text};color-scheme:{theme_attr};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.45;overflow-x:hidden;",
            header {
                style: "background:{surface};border-bottom:1px solid {border};position:sticky;top:0;z-index:2;",
                div {
                    style: "max-width:960px;margin:0 auto;padding:14px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;",
                    div { style: "display:flex;align-items:center;gap:10px;",
                        span { style: "font-size:1.5rem;", "🚀" }
                        h1 { style: "margin:0;font-size:1.35rem;font-weight:700;letter-spacing:-0.01em;", "PocketLaunch" }
                    }
                    nav {
                        role: "tablist",
                        style: "display:flex;gap:4px;background:{chip};padding:4px;border-radius:12px;flex-wrap:wrap;",
                        for t in [Tab::Overview, Tab::Activity, Tab::Settings] {
                            button {
                                key: "{t.test_id()}",
                                "data-testid": t.test_id(),
                                role: "tab",
                                "aria-selected": if cur_tab == t { "true" } else { "false" },
                                style: if cur_tab == t { tab_on.clone() } else { btn_ghost.clone() },
                                onclick: move |_| {
                                    if *tab.peek() != t {
                                        tab.set(t);
                                        push_log(log, format!("Switched to {} tab", t.label()));
                                    }
                                },
                                "{t.label()}"
                            }
                        }
                    }
                }
            }
            main { style: "max-width:960px;margin:0 auto;padding:20px;",
                if let Some(e) = error_msg {
                    div {
                        "data-testid": "error-banner",
                        role: "alert",
                        style: "margin-bottom:16px;padding:12px 16px;border-radius:12px;background:{err_bg};color:{err_fg};border:1px solid {err_border};overflow-wrap:anywhere;",
                        "Could not load status: {e}"
                    }
                }
                match cur_tab {
                    Tab::Overview => rsx! {
                        section { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px;",
                            for (label, id, val, color) in kpis {
                                div { key: "{id}", style: "{card}padding:16px 18px;border-top:4px solid {color};",
                                    div { style: "color:{muted};font-size:0.85rem;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;", "{label}" }
                                    div { "data-testid": id, style: "font-size:2rem;font-weight:700;margin-top:4px;font-variant-numeric:tabular-nums;", "{val}" }
                                }
                            }
                        }
                        div { style: "display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:14px;",
                            div { role: "group", "aria-label": "Region filter", style: "display:flex;flex-wrap:wrap;gap:8px;",
                                for r in ALL_REGIONS {
                                    button {
                                        key: "{r}",
                                        "data-testid": "filter-region-{r}",
                                        "aria-pressed": if cur_region == r { "true" } else { "false" },
                                        style: if cur_region == r { chip_on.clone() } else { chip_off.clone() },
                                        onclick: move |_| {
                                            if *region.peek() != r {
                                                region.set(r.to_string());
                                                save_pref("pocket.region", r);
                                                push_log(log, format!("Filter changed to {}", region_label(r)));
                                            }
                                        },
                                        "{region_label(r)}"
                                    }
                                }
                            }
                            button {
                                "data-testid": "btn-refresh",
                                "aria-busy": if is_loading { "true" } else { "false" },
                                disabled: is_loading,
                                style: refresh_style,
                                onclick: move |_| {
                                    push_log(log, "Manual refresh requested");
                                    load();
                                },
                                if is_loading { "⟳ Refreshing…" } else { "⟳ Refresh" }
                            }
                        }
                        if is_loading {
                            div { "data-testid": "loading-indicator", role: "status", style: "color:{muted};margin-bottom:10px;font-weight:600;", "Loading live status…" }
                        }
                        if has_generated {
                            div { style: "color:{muted};font-size:0.85rem;margin-bottom:10px;overflow-wrap:anywhere;", "Generated at {generated} · {item_count} services shown" }
                        }
                        ul {
                            "data-testid": "service-list",
                            role: "list",
                            style: "list-style:none;margin:0;padding:0 2px 2px 0;display:flex;flex-direction:column;gap:{row_gap};max-height:70vh;overflow-y:auto;contain:content;-webkit-overflow-scrolling:touch;",
                            if no_items {
                                li { style: "{card}padding:18px;color:{muted};text-align:center;", "No services match this region." }
                            }
                            for item in items {
                                ServiceRow { key: "{item.id}", item: item, dark: is_dark, compact: is_compact }
                            }
                        }
                    },
                    Tab::Activity => rsx! {
                        section { style: "{card}padding:20px;margin-bottom:16px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;",
                            div {
                                h2 { style: "margin:0 0 4px;font-size:1.15rem;", "Ping Check" }
                                div { style: "color:{muted};font-size:0.9rem;",
                                    "Checks run: "
                                    span { "data-testid": "ping-count", style: "color:{text};font-weight:700;font-size:1.3rem;font-variant-numeric:tabular-nums;", "{pings}" }
                                }
                            }
                            button {
                                "data-testid": "btn-ping-check",
                                style: btn_primary.clone(),
                                onclick: move |_| {
                                    pings += 1;
                                    push_log(log, format!("Ping check #{}", *pings.peek()));
                                },
                                "Run Ping Check"
                            }
                        }
                        section { style: "{card}padding:20px;",
                            h2 { style: "margin:0 0 12px;font-size:1.15rem;", "Session Activity" }
                            if log_empty {
                                p { style: "color:{muted};margin:0;", "No actions recorded yet this session." }
                            }
                            ol { "data-testid": "activity-log", style: "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;",
                                for (i, entry) in entries {
                                    li { key: "{i}", style: "padding:8px 12px;border-radius:8px;background:{chip};color:{text};font-family:ui-monospace,Menlo,monospace;font-size:0.85rem;overflow-wrap:anywhere;", "{entry}" }
                                }
                            }
                        }
                    },
                    Tab::Settings => rsx! {
                        section { style: "{card}padding:8px 20px;margin-bottom:16px;",
                            h2 { style: "margin:12px 0 4px;font-size:1.15rem;", "Preferences" }
                            div { style: "display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid {border};",
                                div {
                                    div { style: "font-weight:600;", "Theme" }
                                    div { style: "color:{muted};font-size:0.85rem;", "{theme_label}" }
                                }
                                button {
                                    "data-testid": "toggle-theme",
                                    role: "switch",
                                    "aria-checked": if is_dark { "true" } else { "false" },
                                    style: btn_primary.clone(),
                                    onclick: move |_| {
                                        let d = !*dark.peek();
                                        dark.set(d);
                                        save_pref("pocket.theme", if d { "dark" } else { "light" });
                                        push_log(log, format!("Theme set to {}", if d { "Dark" } else { "Light" }));
                                    },
                                    "{theme_btn}"
                                }
                            }
                            div { style: "display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid {border};",
                                div {
                                    div { style: "font-weight:600;", "Row density" }
                                    div { style: "color:{muted};font-size:0.85rem;", "{density_label}" }
                                }
                                button {
                                    "data-testid": "toggle-density",
                                    role: "switch",
                                    "aria-checked": if is_compact { "true" } else { "false" },
                                    style: btn_primary.clone(),
                                    onclick: move |_| {
                                        let c = !*compact.peek();
                                        compact.set(c);
                                        save_pref("pocket.density", if c { "compact" } else { "comfortable" });
                                        push_log(log, format!("Density set to {}", if c { "Compact" } else { "Comfortable" }));
                                    },
                                    "{density_btn}"
                                }
                            }
                            div { style: "display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:12px 0;",
                                label { r#for: "default-region", style: "font-weight:600;", "Default region" }
                                select {
                                    id: "default-region",
                                    "data-testid": "select-default-region",
                                    style: "background:{surface};color:{text};border:1px solid {border};border-radius:10px;padding:8px 12px;min-height:44px;font-size:0.95rem;",
                                    onchange: move |e: Event<FormData>| {
                                        let v = e.value();
                                        save_pref("pocket.region", &v);
                                        push_log(log, format!("Default region set to {}", region_label(&v)));
                                        region.set(v);
                                    },
                                    for r in ALL_REGIONS {
                                        option { key: "{r}", value: "{r}", selected: cur_region == r, "{region_label(r)}" }
                                    }
                                }
                            }
                        }
                        section { style: "{card}padding:8px 20px;",
                            h2 { style: "margin:12px 0 4px;font-size:1.15rem;", "About / Build Info" }
                            div { style: "display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:12px 0;border-bottom:1px solid {border};",
                                span { style: "color:{muted};", "AppBench Season" }
                                span { "data-testid": "about-season", style: "font-weight:700;", "{season}" }
                            }
                            div { style: "display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:12px 0;",
                                span { style: "color:{muted};", "Fixture URL" }
                                span { "data-testid": "about-fixture-url", style: "font-family:ui-monospace,Menlo,monospace;overflow-wrap:anywhere;", "{fixture_url}" }
                            }
                        }
                    },
                }
            }
        }
    }
}
