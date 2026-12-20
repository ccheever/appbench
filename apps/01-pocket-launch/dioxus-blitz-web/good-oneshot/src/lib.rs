use dioxus::prelude::*;
use serde::Deserialize;
use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;
use web_sys::{Request, RequestInit, RequestMode, Response};

const REGIONS: [&str; 4] = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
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
};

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
    let n = log.read().len() + 1;
    log.write().push(format!("#{:03} · {}", n, msg.into()));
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

fn pill_style(state: &str, dark: bool) -> String {
    let (bg, fg) = match (state, dark) {
        ("operational", false) => ("#dcfce7", "#14532d"),
        ("operational", true) => ("#14532d", "#bbf7d0"),
        ("degraded", false) => ("#fef3c7", "#78350f"),
        ("degraded", true) => ("#713f12", "#fde68a"),
        ("maintenance", false) => ("#dbeafe", "#1e3a8a"),
        ("maintenance", true) => ("#1e3a8a", "#bfdbfe"),
        (_, false) => ("#e2e8f0", "#1e293b"),
        (_, true) => ("#334155", "#e2e8f0"),
    };
    format!(
        "background:{};color:{};padding:4px 10px;border-radius:999px;font-size:0.8rem;font-weight:600;text-transform:capitalize;white-space:nowrap;",
        bg, fg
    )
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
        });
    };

    use_effect(move || load());

    // ----- Precomputed view values -----
    let is_dark = dark();
    let is_compact = compact();
    let is_loading = loading();
    let p = if is_dark { &DARK } else { &LIGHT };
    let bg = p.bg;
    let surface = p.surface;
    let text = p.text;
    let muted = p.muted;
    let border = p.border;
    let chip = p.chip;
    let row_pad = if is_compact { "8px 14px" } else { "18px 18px" };
    let row_gap = if is_compact { "6px" } else { "12px" };
    let card = format!(
        "background:{};border:1px solid {};border-radius:14px;",
        surface, border
    );
    let btn_primary = format!(
        "background:{};color:{};border:none;border-radius:10px;padding:10px 18px;min-height:44px;font-size:0.95rem;font-weight:600;cursor:pointer;",
        p.accent, p.accent_text
    );
    let refresh_style = format!(
        "{}opacity:{};",
        btn_primary,
        if is_loading { "0.75" } else { "1" }
    );
    let (err_bg, err_fg, err_border) = if is_dark {
        ("#450a0a", "#fecaca", "#7f1d1d")
    } else {
        ("#fee2e2", "#7f1d1d", "#fca5a5")
    };
    let theme_attr = if is_dark { "dark" } else { "light" };
    let theme_label = if is_dark { "Dark mode" } else { "Light mode" };
    let theme_btn = if is_dark { "🌙 Dark" } else { "☀️ Light" };
    let theme_checked = if is_dark { "true" } else { "false" };
    let density_label = if is_compact { "Compact rows" } else { "Comfortable rows" };
    let density_btn = if is_compact { "Compact" } else { "Comfortable" };
    let density_checked = if is_compact { "true" } else { "false" };
    let busy = if is_loading { "true" } else { "false" };
    let fixture_url = cfg.read().base.clone();

    let cur_tab = tab();
    let tabs: Vec<(Tab, &'static str, &'static str, String, &'static str)> =
        [Tab::Overview, Tab::Activity, Tab::Settings]
            .into_iter()
            .map(|t| {
                let active = cur_tab == t;
                let style = if active {
                    format!("{}padding:8px 16px;", btn_primary)
                } else {
                    format!(
                        "background:transparent;color:{};border:none;border-radius:10px;padding:8px 16px;min-height:44px;font-size:0.95rem;font-weight:600;cursor:pointer;",
                        text
                    )
                };
                (t, t.test_id(), t.label(), style, if active { "true" } else { "false" })
            })
            .collect();

    let cur_region = region();
    let chips: Vec<(&'static str, &'static str, String, &'static str, bool)> =
        std::iter::once("all")
            .chain(REGIONS)
            .map(|r| {
                let active = cur_region == r;
                let style = if active {
                    format!(
                        "{}padding:8px 14px;border-radius:999px;font-size:0.88rem;",
                        btn_primary
                    )
                } else {
                    format!(
                        "background:{};color:{};border:1px solid {};border-radius:999px;padding:8px 14px;min-height:44px;font-size:0.88rem;font-weight:600;cursor:pointer;",
                        surface, text, border
                    )
                };
                (r, region_label(r), style, if active { "true" } else { "false" }, active)
            })
            .collect();

    let st = status.read().clone();
    let items: Vec<(ServiceItem, String)> = st
        .as_ref()
        .map(|s| {
            s.items
                .iter()
                .filter(|i| cur_region == "all" || i.region == cur_region)
                .map(|i| (i.clone(), pill_style(&i.state, is_dark)))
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
    let kpis = vec![
        ("Operational", "kpi-operational", kpi(|s| s.operational), "#16a34a"),
        ("Degraded", "kpi-degraded", kpi(|s| s.degraded), "#d97706"),
        ("Maintenance", "kpi-maintenance", kpi(|s| s.maintenance), "#2563eb"),
    ];
    let season = st
        .as_ref()
        .map(|s| s.season_id.clone())
        .unwrap_or_else(|| "Loading…".into());
    let generated = st.as_ref().map(|s| s.generated_at.clone()).unwrap_or_default();
    let has_generated = !generated.is_empty();

    let entries: Vec<(usize, String)> = log.read().iter().cloned().enumerate().rev().collect();
    let log_empty = entries.is_empty();
    let error_msg = error();

    rsx! {
        style { "body {{ margin:0; }} * {{ box-sizing:border-box; }} button:focus-visible, select:focus-visible {{ outline:3px solid #60a5fa; outline-offset:2px; }}" }
        div {
            "data-testid": "app-root",
            "data-theme": theme_attr,
            style: "min-height:100vh;background:{bg};color:{text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.45;",
            header {
                style: "background:{surface};border-bottom:1px solid {border};position:sticky;top:0;z-index:2;",
                div {
                    style: "max-width:960px;margin:0 auto;padding:14px 20px;display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;",
                    div { style: "display:flex;align-items:center;gap:10px;",
                        span { style: "font-size:1.5rem;", "🚀" }
                        h1 { style: "margin:0;font-size:1.35rem;font-weight:700;", "PocketLaunch" }
                    }
                    nav {
                        role: "tablist",
                        style: "display:flex;gap:4px;background:{chip};padding:4px;border-radius:12px;flex-wrap:wrap;",
                        for (t, tid, lbl, tstyle, selected) in tabs {
                            button {
                                key: "{tid}",
                                "data-testid": tid,
                                role: "tab",
                                "aria-selected": selected,
                                style: tstyle,
                                onclick: move |_| {
                                    if tab() != t {
                                        tab.set(t);
                                        push_log(log, format!("Switched to {} tab", t.label()));
                                    }
                                },
                                "{lbl}"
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
                        style: "margin-bottom:16px;padding:12px 16px;border-radius:12px;background:{err_bg};color:{err_fg};border:1px solid {err_border};",
                        "Could not load status: {e}"
                    }
                }
                match cur_tab {
                    Tab::Overview => rsx! {
                        section { style: "display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px;",
                            for (label, id, val, color) in kpis {
                                div { key: "{id}", style: "{card}padding:16px 18px;border-top:4px solid {color};",
                                    div { style: "color:{muted};font-size:0.85rem;font-weight:600;text-transform:uppercase;letter-spacing:0.04em;", "{label}" }
                                    div { "data-testid": id, style: "font-size:2rem;font-weight:700;margin-top:4px;", "{val}" }
                                }
                            }
                        }
                        div { style: "display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:14px;",
                            div { role: "group", "aria-label": "Region filter", style: "display:flex;flex-wrap:wrap;gap:8px;",
                                for (r, rlabel, cstyle, pressed, _active) in chips.clone() {
                                    button {
                                        key: "{r}",
                                        "data-testid": "filter-region-{r}",
                                        "aria-pressed": pressed,
                                        style: cstyle,
                                        onclick: move |_| {
                                            if region() != r {
                                                region.set(r.to_string());
                                                save_pref("pocket.region", r);
                                                push_log(log, format!("Filter changed to {}", region_label(r)));
                                            }
                                        },
                                        "{rlabel}"
                                    }
                                }
                            }
                            button {
                                "data-testid": "btn-refresh",
                                "aria-busy": busy,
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
                            div { style: "color:{muted};font-size:0.85rem;margin-bottom:10px;", "Generated at {generated} · {item_count} services shown" }
                        }
                        ul {
                            "data-testid": "service-list",
                            role: "list",
                            style: "list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:{row_gap};max-height:70vh;overflow-y:auto;",
                            if no_items {
                                li { style: "{card}padding:18px;color:{muted};text-align:center;", "No services match this region." }
                            }
                            for (item, pstyle) in items {
                                li {
                                    key: "{item.id}",
                                    "data-testid": "service-row-{item.id}",
                                    style: "{card}padding:{row_pad};display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;",
                                    div { style: "display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 220px;",
                                        div { style: "display:flex;flex-wrap:wrap;gap:8px;align-items:center;",
                                            span { style: "font-weight:700;font-size:1rem;overflow-wrap:anywhere;", "{item.service}" }
                                            span { style: "background:{chip};color:{text};border-radius:6px;padding:2px 8px;font-size:0.78rem;font-family:ui-monospace,Menlo,monospace;", "{item.region}" }
                                        }
                                        span { style: "color:{muted};font-size:0.8rem;", "Updated {item.updated_at}" }
                                    }
                                    div { style: "display:flex;flex-wrap:wrap;gap:14px;align-items:center;",
                                        span { style: "font-variant-numeric:tabular-nums;font-weight:600;", "{item.latency_ms} ms" }
                                        span { style: "font-variant-numeric:tabular-nums;color:{muted};font-weight:600;", "{item.uptime_pct}%" }
                                        span { style: pstyle, "{item.state}" }
                                    }
                                }
                            }
                        }
                    },
                    Tab::Activity => rsx! {
                        section { style: "{card}padding:20px;margin-bottom:16px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;",
                            div {
                                h2 { style: "margin:0 0 4px;font-size:1.15rem;", "Ping Check" }
                                div { style: "color:{muted};font-size:0.9rem;",
                                    "Checks run: "
                                    span { "data-testid": "ping-count", style: "color:{text};font-weight:700;font-size:1.3rem;", "{pings}" }
                                }
                            }
                            button {
                                "data-testid": "btn-ping-check",
                                style: btn_primary.clone(),
                                onclick: move |_| {
                                    pings += 1;
                                    push_log(log, format!("Ping check #{}", pings()));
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
                                    "aria-checked": theme_checked,
                                    style: btn_primary.clone(),
                                    onclick: move |_| {
                                        let d = !dark();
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
                                    "aria-checked": density_checked,
                                    style: btn_primary.clone(),
                                    onclick: move |_| {
                                        let c = !compact();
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
                                    for (r, rlabel, _s, _p, active) in chips {
                                        option { key: "{r}", value: "{r}", selected: active, "{rlabel}" }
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
