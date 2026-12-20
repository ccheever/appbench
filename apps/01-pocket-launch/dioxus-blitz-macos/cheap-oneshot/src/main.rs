use dioxus::prelude::*;
use serde::{Deserialize, Serialize};
use std::fs;
use std::time::Duration;

fn main() {
    dioxus_native::launch(app);
}

#[derive(Debug, Clone, Deserialize)]
struct Summary {
    #[serde(default)]
    operational: i32,
    #[serde(default)]
    degraded: i32,
    #[serde(default)]
    maintenance: i32,
}
#[derive(Debug, Clone, Deserialize)]
struct Item {
    #[serde(default)]
    id: String,
    #[serde(default)]
    service: String,
    #[serde(default)]
    region: String,
    #[serde(default)]
    state: String,
    #[serde(default, rename = "latencyMs")]
    latency_ms: f64,
    #[serde(default, rename = "uptimePct")]
    uptime_pct: f64,
    #[serde(default, rename = "updatedAt")]
    updated_at: String,
}
#[derive(Debug, Clone, Deserialize)]
struct StatusPayload {
    #[serde(default, rename = "generatedAt")]
    generated_at: String,
    #[serde(default, rename = "seasonId")]
    season_id: String,
    #[serde(default)]
    summary: Option<Summary>,
    #[serde(default)]
    items: Vec<Item>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Settings {
    theme: String,
    default_region: String,
    density: String,
}
impl Default for Settings {
    fn default() -> Self {
        Self { theme: "light".into(), default_region: "All".into(), density: "comfortable".into() }
    }
}
fn settings_path() -> std::path::PathBuf {
    if let Ok(h) = std::env::var("HOME") {
        std::path::PathBuf::from(h).join(".pocketlaunch_settings.json")
    } else {
        std::path::PathBuf::from("/tmp/.pocketlaunch_settings.json")
    }
}
fn load_settings() -> Settings {
    fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
fn save_settings(s: &Settings) {
    let _ = fs::write(settings_path(), serde_json::to_string(s).unwrap_or_default());
}
fn base_url() -> String {
    std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or("http://127.0.0.1:4747".into())
}
fn nonce() -> String {
    std::env::var("APPBENCH_RUN_NONCE").unwrap_or_default()
}
fn do_fetch(base: &str, n: &str) -> Result<StatusPayload, String> {
    let url = format!("{}/api/v1/pocket/status", base.trim_end_matches('/'));
    let mut req = ureq::get(&url).timeout(Duration::from_secs(8));
    if !n.is_empty() {
        req = req.set("X-AppBench-Run-Nonce", n);
    }
    match req.call() {
        Ok(r) => r.into_string().map_err(|e| e.to_string()).and_then(|t| serde_json::from_str(&t).map_err(|e| e.to_string())),
        Err(e) => Err(e.to_string()),
    }
}

const REGIONS: [&str; 5] = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

fn pill_bg(state: &str, dark: bool) -> &'static str {
    match state {
        "operational" => if dark { "#052e16" } else { "#dcfce7" },
        "degraded" => if dark { "#451a03" } else { "#fef3c7" },
        _ => if dark { "#1e1b4b" } else { "#ede9fe" },
    }
}
fn pill_fg(state: &str, dark: bool) -> &'static str {
    match state {
        "operational" => if dark { "#4ade80" } else { "#166534" },
        "degraded" => if dark { "#fbbf24" } else { "#92400e" },
        _ => if dark { "#c4b5fd" } else { "#5b21b6" },
    }
}
fn chip_tid(r: &str) -> String {
    if r == "All" { "filter-region-all".to_string() } else { format!("filter-region-{r}") }
}

fn app() -> Element {
    let init = load_settings();
    let mut tab = use_signal(|| "overview".to_string());
    let mut payload = use_signal(|| None::<StatusPayload>);
    let mut loading = use_signal(|| true);
    let mut err = use_signal(|| None::<String>);
    let mut region = use_signal(|| init.default_region.clone());
    let mut theme = use_signal(|| init.theme.clone());
    let mut density = use_signal(|| init.density.clone());
    let mut default_region = use_signal(|| init.default_region.clone());
    let mut ping = use_signal(|| 0);
    let mut log = use_signal(|| Vec::<String>::new());
    let mut gen = use_signal(|| "".to_string());

    // fetch helper using dioxus spawn (Unsync-safe, no std::thread)
    let do_refresh = move || {
        let mut payload = payload.clone();
        let mut loading = loading.clone();
        let mut err = err.clone();
        let mut gen = gen.clone();
        loading.set(true);
        err.set(None);
        spawn(async move {
            let b = base_url();
            let n = nonce();
            match do_fetch(&b, &n) {
                Ok(p) => {
                    gen.set(p.generated_at.clone());
                    payload.set(Some(p));
                }
                Err(e) => err.set(Some(e)),
            }
            loading.set(false);
        });
    };

    {
        let mut started = use_signal(|| false);
        use_effect(move || {
            if !*started.read() {
                started.set(true);
                do_refresh();
            }
        });
    }

    let dark = theme.read().clone() == "dark";
    let bg: &str = if dark { "#0f172a" } else { "#f1f5f9" };
    let card: &str = if dark { "#1e293b" } else { "#ffffff" };
    let txt: &str = if dark { "#f1f5f9" } else { "#0f172a" };
    let sub: &str = if dark { "#94a3b8" } else { "#64748b" };
    let accent = "#2563eb";
    let row_pad: &str = if density.read().as_str() == "compact" { "6px 10px" } else { "14px 12px" };
    let theme_label: &str = if dark { "Dark" } else { "Light" };

    let persist = move || {
        save_settings(&Settings {
            theme: theme.read().clone(),
            default_region: default_region.read().clone(),
            density: density.read().clone(),
        });
    };

    let items: Vec<Item> = payload.read().as_ref().map(|p| p.items.clone()).unwrap_or_default();
    let (op, dg, mt) = payload.read().as_ref()
        .map(|p| {
            if let Some(s) = &p.summary {
                (s.operational, s.degraded, s.maintenance)
            } else {
                let mut a = (0, 0, 0);
                for i in &p.items {
                    match i.state.as_str() { "operational" => a.0 += 1, "degraded" => a.1 += 1, _ => a.2 += 1 }
                }
                a
            }
        }).unwrap_or((0, 0, 0));
    let season = payload.read().as_ref().map(|p| p.season_id.clone()).unwrap_or_default();
    let season_show = if season.is_empty() { "—".to_string() } else { season.clone() };
    let rf = region.read().clone();
    let filtered: Vec<Item> = items.iter().filter(|i| rf == "All" || i.region == rf).cloned().collect();
    let logv = log.read().clone();
    let cur_tab = tab.read().clone();
    let is_overview = cur_tab == "overview";
    let is_activity = cur_tab == "activity";
    let ov_bg = if is_overview { accent } else { "transparent" };
    let ov_fg = if is_overview { "#ffffff" } else { txt };
    let ac_bg = if is_activity { accent } else { "transparent" };
    let ac_fg = if is_activity { "#ffffff" } else { txt };
    let se_bg = if !is_overview && !is_activity { accent } else { "transparent" };
    let se_fg = if !is_overview && !is_activity { "#ffffff" } else { txt };
    let is_loading = *loading.read();
    let err_msg = err.read().clone().unwrap_or_default();
    let has_err = !err_msg.is_empty();
    let gen_txt = gen.read().clone();
    let ping_n = *ping.read();
    let theme_txt = theme.read().clone();
    let density_txt = density.read().clone();
    let def_reg_txt = default_region.read().clone();
    let fixture = base_url();

    rsx! {
        div {
            "data-testid": "app-root",
            style: "display:flex; flex-direction:column; min-height:100vh; background:{bg}; color:{txt}; font-family:system-ui,sans-serif;",
            div { style: "display:flex; align-items:center; gap:8px; padding:12px 16px; background:{card}; border-bottom:1px solid {sub};",
                div { style: "font-size:20px; font-weight:800;", "PocketLaunch" }
                div { style: "flex:1;", }
                button { "data-testid": "tab-overview", style: "padding:10px 14px; min-height:44px; background:{ov_bg}; color:{ov_fg}; border:1px solid {accent}; border-radius:8px;",
                    onclick: move |_| { tab.set("overview".into()); log.write().push("tab: overview".into()); }, "Overview" }
                button { "data-testid": "tab-activity", style: "padding:10px 14px; min-height:44px; background:{ac_bg}; color:{ac_fg}; border:1px solid {accent}; border-radius:8px;",
                    onclick: move |_| { tab.set("activity".into()); log.write().push("tab: activity".into()); }, "Activity" }
                button { "data-testid": "tab-settings", style: "padding:10px 14px; min-height:44px; background:{se_bg}; color:{se_fg}; border:1px solid {accent}; border-radius:8px;",
                    onclick: move |_| { tab.set("settings".into()); log.write().push("tab: settings".into()); }, "Settings" }
                button { style: "padding:10px; min-height:44px; border:1px solid {sub}; border-radius:8px; background:transparent; color:{txt};",
                    onclick: move |_| {
                        if let Ok(exe) = std::env::current_exe() { let _ = std::process::Command::new(exe).spawn(); }
                    }, "+ Window" }
            }
            if is_overview {
                div { style: "padding:16px; display:flex; flex-direction:column; gap:12px;",
                    div { style: "display:flex; gap:12px;",
                        div { "data-testid": "kpi-operational", style: "flex:1; background:{card}; border-radius:12px; padding:14px; text-align:center;", div { style: "font-size:12px; color:{sub};", "Operational" } div { style: "font-size:24px; font-weight:800; color:#16a34a;", "{op}" } }
                        div { "data-testid": "kpi-degraded", style: "flex:1; background:{card}; border-radius:12px; padding:14px; text-align:center;", div { style: "font-size:12px; color:{sub};", "Degraded" } div { style: "font-size:24px; font-weight:800; color:#d97706;", "{dg}" } }
                        div { "data-testid": "kpi-maintenance", style: "flex:1; background:{card}; border-radius:12px; padding:14px; text-align:center;", div { style: "font-size:12px; color:{sub};", "Maintenance" } div { style: "font-size:24px; font-weight:800; color:#7c3aed;", "{mt}" } }
                    }
                    div { style: "display:flex; gap:8px; flex-wrap:wrap;",
                        for r in REGIONS {
                            {
                                let rv = r.to_string();
                                let tid = chip_tid(r);
                                let active = rf == rv;
                                let cbg: &str = if active { accent } else { "transparent" };
                                let cfg: &str = if active { "#ffffff" } else { txt };
                                let lbl = rv.clone();
                                let val = rv.clone();
                                rsx! {
                                    button {
                                        "data-testid": "{tid}",
                                        style: "padding:10px 14px; min-height:44px; border-radius:20px; border:1px solid {accent}; background:{cbg}; color:{cfg};",
                                        onclick: move |_| { region.set(val.clone()); log.write().push(format!("filter: {val}")); },
                                        "{lbl}"
                                    }
                                }
                            }
                        }
                    }
                    div { style: "display:flex; gap:8px; align-items:center;",
                        button { "data-testid": "btn-refresh", style: "padding:10px 16px; min-height:44px; background:{accent}; color:#ffffff; border:none; border-radius:8px; font-weight:700;",
                            onclick: move |_| { log.write().push("action: refresh".into()); do_refresh(); }, "Refresh" }
                        if is_loading { span { style: "color:{sub};", "Loading…" } }
                        if has_err { span { style: "color:#dc2626;", "{err_msg}" } }
                        span { style: "color:{sub}; font-size:12px;", "Updated: {gen_txt}" }
                    }
                    div { "data-testid": "service-list", style: "display:flex; flex-direction:column; gap:8px;",
                        for it in filtered.clone() {
                            {
                                let rid = format!("service-row-{}", it.id);
                                let pbg = pill_bg(&it.state, dark);
                                let pfg = pill_fg(&it.state, dark);
                                let svc = it.service.clone();
                                let reg = it.region.clone();
                                let st = it.state.clone();
                                let lat = it.latency_ms;
                                let up = it.uptime_pct;
                                let upd = it.updated_at.clone();
                                rsx! {
                                    div { "data-testid": "{rid}", style: "background:{card}; border-radius:10px; padding:{row_pad}; display:flex; flex-direction:column; gap:4px;",
                                        div { style: "display:flex; gap:8px; align-items:center;",
                                            span { style: "font-weight:700; font-size:15px;", "{svc}" }
                                            span { style: "font-size:12px; background:{bg}; color:{sub}; padding:2px 8px; border-radius:6px;", "{reg}" }
                                            span { style: "font-size:12px; font-weight:700; background:{pbg}; color:{pfg}; padding:3px 10px; border-radius:20px;", "{st}" }
                                        }
                                        div { style: "font-size:13px; color:{sub};", "{lat} ms · {up}% · {upd}" }
                                    }
                                }
                            }
                        }
                        if filtered.is_empty() {
                            if !is_loading { div { style: "color:{sub}; padding:20px; text-align:center;", "No services in this region." } }
                        }
                    }
                }
            } else if is_activity {
                div { style: "padding:16px; display:flex; flex-direction:column; gap:12px;",
                    div { style: "background:{card}; border-radius:12px; padding:16px; display:flex; gap:12px; align-items:center;",
                        button { "data-testid": "btn-ping-check", style: "padding:12px 18px; min-height:44px; background:{accent}; color:#ffffff; border:none; border-radius:8px; font-weight:700;",
                            onclick: move |_| { ping.set(*ping.read() + 1); log.write().push(format!("ping check #{n}", n = *ping.read() + 1)); }, "Ping Check" }
                        div { "data-testid": "ping-count", style: "font-size:22px; font-weight:800;", "{ping_n}" }
                    }
                    div { style: "background:{card}; border-radius:12px; padding:16px;",
                        div { style: "font-weight:700; margin-bottom:8px;", "Activity Log ({logv.len()})" }
                        for (i, e) in logv.iter().enumerate() {
                            div { style: "font-size:13px; color:{sub}; padding:4px 0;", "{i + 1}. {e}" }
                        }
                        if logv.is_empty() { div { style: "color:{sub}; font-size:13px;", "No activity yet." } }
                    }
                }
            } else {
                div { style: "padding:16px; display:flex; flex-direction:column; gap:12px;",
                    div { style: "background:{card}; border-radius:12px; padding:16px; display:flex; gap:12px; align-items:center; justify-content:space-between;",
                        span { "Theme: {theme_txt} ({theme_label})" }
                        button { "data-testid": "toggle-theme", style: "padding:10px 16px; min-height:44px; background:{accent}; color:#ffffff; border:none; border-radius:8px; font-weight:700;",
                            onclick: move |_| {
                                let nt = if *theme.read() == "dark" { "light" } else { "dark" }.to_string();
                                theme.set(nt); log.write().push("action: theme toggle".into()); persist();
                            }, "Toggle Theme" }
                    }
                    div { style: "background:{card}; border-radius:12px; padding:16px; display:flex; gap:12px; align-items:center; justify-content:space-between;",
                        span { "Density: {density_txt}" }
                        button { "data-testid": "toggle-density", style: "padding:10px 16px; min-height:44px; background:{accent}; color:#ffffff; border:none; border-radius:8px; font-weight:700;",
                            onclick: move |_| {
                                let nd = if *density.read() == "compact" { "comfortable" } else { "compact" }.to_string();
                                density.set(nd); log.write().push("action: density toggle".into()); persist();
                            }, "Toggle Density" }
                    }
                    div { "data-testid": "select-default-region", style: "background:{card}; border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:8px;",
                        span { style: "font-weight:700;", "Default region: {def_reg_txt}" }
                        div { style: "display:flex; gap:8px; flex-wrap:wrap;",
                            for r in REGIONS {
                                {
                                    let rv = r.to_string();
                                    let active = def_reg_txt == rv;
                                    let b: &str = if active { accent } else { "transparent" };
                                    let f: &str = if active { "#ffffff" } else { txt };
                                    let lbl = rv.clone();
                                    let val = rv.clone();
                                    rsx! {
                                        button { style: "padding:10px 14px; min-height:44px; border-radius:8px; border:1px solid {accent}; background:{b}; color:{f};",
                                            onclick: move |_| { default_region.set(val.clone()); region.set(val.clone()); log.write().push(format!("default region: {val}")); persist(); }, "{lbl}" }
                                    }
                                }
                            }
                        }
                    }
                    div { style: "background:{card}; border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:4px;",
                        div { style: "font-weight:700;", "About / Build Info" }
                        div { "data-testid": "about-season", style: "font-size:14px;", "AppBench Season: {season_show}" }
                        div { style: "font-size:12px; color:{sub};", "Fixture: {fixture}" }
                        div { style: "font-size:12px; color:{sub};", "PocketLaunch 1.0.0 · dioxus-blitz · macos" }
                    }
                }
            }
        }
    }
}
