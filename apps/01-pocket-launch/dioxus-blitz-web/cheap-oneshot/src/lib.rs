use dioxus::prelude::*;
use wasm_bindgen::prelude::*;
use serde::{Deserialize, Serialize};

#[wasm_bindgen(start)]
pub fn start() {
    dioxus::launch(app);
}

#[derive(Debug, Clone, Deserialize, Serialize, Default, PartialEq)]
struct Summary {
    #[serde(default)]
    operational: i32,
    #[serde(default)]
    degraded: i32,
    #[serde(default)]
    maintenance: i32,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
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

#[derive(Debug, Clone, Deserialize, Serialize, Default, PartialEq)]
struct StatusPayload {
    #[serde(default, rename = "generatedAt")]
    generated_at: String,
    #[serde(default, rename = "seasonId")]
    season_id: String,
    #[serde(default)]
    summary: Summary,
    #[serde(default)]
    items: Vec<ServiceItem>,
}

fn query_param(search: &str, key: &str) -> Option<String> {
    let s = search.trim_start_matches('?');
    for part in s.split('&') {
        let mut kv = part.splitn(2, '=');
        let k = kv.next().unwrap_or("");
        let v = kv.next().unwrap_or("");
        if k == key && !v.is_empty() {
            return Some(js_sys::decode_uri_component(v).ok()?.as_string()?);
        }
    }
    None
}

fn ls_get(key: &str) -> Option<String> {
    web_sys::window()?.local_storage().ok()??.get_item(key).ok()?
}

fn ls_set(key: &str, val: &str) {
    if let Some(w) = web_sys::window() {
        if let Ok(Some(ls)) = w.local_storage() {
            let _ = ls.set_item(key, val);
        }
    }
}

async fn fetch_status(base: String, nonce: String) -> Option<StatusPayload> {
    let url = format!("{}/api/v1/pocket/status", base.trim_end_matches('/'));
    let opts = web_sys::RequestInit::new();
    opts.set_method("GET");
    opts.set_mode(web_sys::RequestMode::Cors);
    let headers = web_sys::Headers::new().ok()?;
    let _ = headers.set("X-AppBench-Run-Nonce", &nonce);
    opts.set_headers(&headers);
    let req = web_sys::Request::new_with_str_and_init(&url, &opts).ok()?;
    let win = web_sys::window()?;
    let resp_val = wasm_bindgen_futures::JsFuture::from(win.fetch_with_request(&req)).await.ok()?;
    let resp: web_sys::Response = resp_val.dyn_into().ok()?;
    let json = wasm_bindgen_futures::JsFuture::from(resp.json().ok()?).await.ok()?;
    serde_wasm_bindgen::from_value(json).ok()
}

fn app() -> Element {
    let mut tab = use_signal(|| "overview".to_string());
    let mut payload = use_signal(|| None::<StatusPayload>);
    let mut loading = use_signal(|| true);
    let mut error = use_signal(|| None::<String>);
    let mut region = use_signal(|| "All".to_string());
    let mut theme = use_signal(|| ls_get("pocketlaunch-theme").unwrap_or_else(|| "light".to_string()));
    let mut density = use_signal(|| ls_get("pocketlaunch-density").unwrap_or_else(|| "comfortable".to_string()));
    let mut default_region = use_signal(|| ls_get("pocketlaunch-region").unwrap_or_else(|| "All".to_string()));
    let mut ping = use_signal(|| 0);
    let mut log = use_signal(|| Vec::<String>::new());
    let mut base_url = use_signal(|| "http://127.0.0.1:4747".to_string());
    let mut nonce = use_signal(|| String::new());
    let mut gen_at = use_signal(|| String::new());

    use_effect(move || {
        let dr = ls_get("pocketlaunch-region").unwrap_or_else(|| "All".to_string());
        region.set(dr);
    });

    use_effect(move || {
        spawn(async move {
            let (b, n) = if let Some(w) = web_sys::window() {
                let search = w.location().search().unwrap_or_default();
                let b = query_param(&search, "fixtureBaseUrl").unwrap_or_else(|| "http://127.0.0.1:4747".to_string());
                let n = query_param(&search, "runNonce").unwrap_or_default();
                (b, n)
            } else {
                ("http://127.0.0.1:4747".to_string(), String::new())
            };
            base_url.set(b.clone());
            nonce.set(n.clone());
            loading.set(true);
            match fetch_status(b, n).await {
                Some(p) => {
                    gen_at.set(p.generated_at.clone());
                    payload.set(Some(p));
                    error.set(None);
                }
                None => error.set(Some("Failed to load status".to_string())),
            }
            loading.set(false);
        });
    });

    let do_refresh = move |_| {
        let b = base_url.read().clone();
        let n = nonce.read().clone();
        spawn(async move {
            loading.set(true);
            match fetch_status(b, n).await {
                Some(p) => {
                    gen_at.set(p.generated_at.clone());
                    payload.set(Some(p));
                    error.set(None);
                }
                None => error.set(Some("Failed to load status".to_string())),
            }
            loading.set(false);
            log.write().push("Manual refresh".to_string());
        });
    };

    let dark = theme.read().clone() == "dark";
    let bg = if dark { "#0f172a" } else { "#f1f5f9" };
    let card = if dark { "#1e293b" } else { "#ffffff" };
    let txt = if dark { "#f1f5f9" } else { "#0f172a" };
    let sub = if dark { "#94a3b8" } else { "#64748b" };
    let compact = density.read().clone() == "compact";
    let row_pad = if compact { "6px 12px" } else { "16px 12px" };
    let cur_tab = tab.read().clone();
    let ov_bg = if cur_tab == "overview" { "#2563eb" } else { "transparent" };
    let ov_fg = if cur_tab == "overview" { "#ffffff" } else { txt };
    let ac_bg = if cur_tab == "activity" { "#2563eb" } else { "transparent" };
    let ac_fg = if cur_tab == "activity" { "#ffffff" } else { txt };
    let st_bg = if cur_tab == "settings" { "#2563eb" } else { "transparent" };
    let st_fg = if cur_tab == "settings" { "#ffffff" } else { txt };

    let items: Vec<ServiceItem> = payload.read().as_ref().map(|p| p.items.clone()).unwrap_or_default();
    let rf = region.read().clone();
    let filtered: Vec<ServiceItem> = items.iter().filter(|i| rf == "All" || i.region == rf).cloned().collect();
    let (op, deg, maint) = payload.read().as_ref().map(|p| (p.summary.operational, p.summary.degraded, p.summary.maintenance)).unwrap_or((0, 0, 0));
    let season = payload.read().as_ref().map(|p| p.season_id.clone()).unwrap_or_default();
    let gen = gen_at.read().clone();
    let all_bg = if rf == "All" { "#2563eb" } else { card };
    let all_fg = if rf == "All" { "#ffffff" } else { txt };
    let w2_bg = if rf == "us-west-2" { "#2563eb" } else { card };
    let w2_fg = if rf == "us-west-2" { "#ffffff" } else { txt };
    let e1_bg = if rf == "us-east-1" { "#2563eb" } else { card };
    let e1_fg = if rf == "us-east-1" { "#ffffff" } else { txt };
    let eu_bg = if rf == "eu-central-1" { "#2563eb" } else { card };
    let eu_fg = if rf == "eu-central-1" { "#ffffff" } else { txt };
    let ap_bg = if rf == "ap-northeast-1" { "#2563eb" } else { card };
    let ap_fg = if rf == "ap-northeast-1" { "#ffffff" } else { txt };
    let theme_txt = theme.read().clone();
    let density_txt = density.read().clone();
    let base_txt = base_url.read().clone();
    let loading_now = *loading.read();
    let err_now = error.read().clone();
    let ping_now = *ping.read();

    rsx! {
        div {
            "data-testid": "app-root",
            style: "min-height:100vh;background:{bg};color:{txt};font-family:system-ui,sans-serif;padding-bottom:40px;",
            div { style: "display:flex;gap:8px;padding:12px;background:{card};border-bottom:1px solid {sub};position:sticky;top:0;z-index:5;",
                button { "data-testid": "tab-overview", style: "flex:1;min-height:44px;border-radius:8px;border:none;background:{ov_bg};color:{ov_fg};font-weight:700;cursor:pointer;", onclick: move |_| { tab.set("overview".to_string()); log.write().push("Switched to Overview".to_string()); }, "Overview" }
                button { "data-testid": "tab-activity", style: "flex:1;min-height:44px;border-radius:8px;border:none;background:{ac_bg};color:{ac_fg};font-weight:700;cursor:pointer;", onclick: move |_| { tab.set("activity".to_string()); log.write().push("Switched to Activity".to_string()); }, "Activity" }
                button { "data-testid": "tab-settings", style: "flex:1;min-height:44px;border-radius:8px;border:none;background:{st_bg};color:{st_fg};font-weight:700;cursor:pointer;", onclick: move |_| { tab.set("settings".to_string()); log.write().push("Switched to Settings".to_string()); }, "Settings" }
            }
            div { style: "max-width:720px;margin:0 auto;padding:16px;",
                if cur_tab == "overview" {
                    h1 { style: "font-size:28px;margin:8px 0;", "PocketLaunch" }
                    if !gen.is_empty() {
                        p { style: "color:{sub};font-size:12px;margin:0 0 12px;", "Updated: {gen}" }
                    }
                    div { style: "display:flex;gap:12px;margin-bottom:12px;",
                        div { "data-testid": "kpi-operational", style: "flex:1;background:{card};border-radius:12px;padding:14px;text-align:center;font-weight:800;font-size:22px;color:#16a34a;", "{op}", div { style: "font-size:12px;color:{sub};font-weight:400;", "Operational" } }
                        div { "data-testid": "kpi-degraded", style: "flex:1;background:{card};border-radius:12px;padding:14px;text-align:center;font-weight:800;font-size:22px;color:#d97706;", "{deg}", div { style: "font-size:12px;color:{sub};font-weight:400;", "Degraded" } }
                        div { "data-testid": "kpi-maintenance", style: "flex:1;background:{card};border-radius:12px;padding:14px;text-align:center;font-weight:800;font-size:22px;color:#dc2626;", "{maint}", div { style: "font-size:12px;color:{sub};font-weight:400;", "Maintenance" } }
                    }
                    div { style: "display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;",
                        button { "data-testid": "filter-region-all", style: "min-height:44px;min-width:44px;padding:8px 14px;border-radius:20px;border:1px solid {sub};background:{all_bg};color:{all_fg};cursor:pointer;", onclick: move |_| { region.set("All".to_string()); log.write().push("Filter changed to All".to_string()); }, "All" }
                        button { "data-testid": "filter-region-us-west-2", style: "min-height:44px;padding:8px 14px;border-radius:20px;border:1px solid {sub};background:{w2_bg};color:{w2_fg};cursor:pointer;", onclick: move |_| { region.set("us-west-2".to_string()); log.write().push("Filter changed to us-west-2".to_string()); }, "us-west-2" }
                        button { "data-testid": "filter-region-us-east-1", "data-region": "us-east-1", style: "min-height:44px;padding:8px 14px;border-radius:20px;border:1px solid {sub};background:{e1_bg};color:{e1_fg};cursor:pointer;", onclick: move |_| { region.set("us-east-1".to_string()); log.write().push("Filter changed to us-east-1".to_string()); }, "us-east-1" }
                        button { "data-testid": "filter-region-eu-central-1", "data-region": "eu-central-1", style: "min-height:44px;padding:8px 14px;border-radius:20px;border:1px solid {sub};background:{eu_bg};color:{eu_fg};cursor:pointer;", onclick: move |_| { region.set("eu-central-1".to_string()); log.write().push("Filter changed to eu-central-1".to_string()); }, "eu-central-1" }
                        button { "data-testid": "filter-region-ap-northeast-1", "data-region": "ap-northeast-1", style: "min-height:44px;padding:8px 14px;border-radius:20px;border:1px solid {sub};background:{ap_bg};color:{ap_fg};cursor:pointer;", onclick: move |_| { region.set("ap-northeast-1".to_string()); log.write().push("Filter changed to ap-northeast-1".to_string()); }, "ap-northeast-1" }
                    }
                    button { "data-testid": "btn-refresh", style: "min-height:44px;padding:10px 18px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;margin-bottom:12px;", onclick: do_refresh, "Refresh" }
                    if loading_now {
                        p { "Loading…" }
                    }
                    if let Some(e) = err_now {
                        p { style: "color:#dc2626;", "{e}" }
                    }
                    div { "data-testid": "service-list", style: "display:flex;flex-direction:column;gap:8px;",
                        for it in filtered {
                            ServiceRow { item: it, card: card.to_string(), sub: sub.to_string(), row_pad: row_pad.to_string() }
                        }
                    }
                } else if cur_tab == "activity" {
                    h1 { "Activity" }
                    p { "data-testid": "ping-count", style: "font-size:20px;font-weight:800;", "{ping_now}" }
                    button { "data-testid": "btn-ping-check", style: "min-height:44px;padding:10px 18px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;", onclick: move |_| { ping.set(ping_now + 1); log.write().push(format!("Ping check #{}", ping_now + 1)); }, "Ping Check" }
                    div { style: "margin-top:12px;display:flex;flex-direction:column;gap:6px;",
                        for entry in log.read().iter() {
                            p { style: "background:{card};padding:8px 12px;border-radius:8px;font-size:14px;margin:0;", "{entry}" }
                        }
                    }
                } else {
                    h1 { "Settings" }
                    button {
                        "data-testid": "toggle-theme",
                        style: "min-height:44px;padding:10px 18px;border-radius:8px;border:1px solid {sub};background:{card};color:{txt};cursor:pointer;display:block;margin-bottom:12px;",
                        onclick: move |_| {
                            let nt = if *theme.read() == "dark" { "light" } else { "dark" };
                            theme.set(nt.to_string());
                            ls_set("pocketlaunch-theme", nt);
                            log.write().push(format!("Theme toggled to {}", nt));
                        },
                        "Theme: {theme_txt} (toggle)"
                    }
                    button {
                        "data-testid": "toggle-density",
                        style: "min-height:44px;padding:10px 18px;border-radius:8px;border:1px solid {sub};background:{card};color:{txt};cursor:pointer;display:block;margin-bottom:12px;",
                        onclick: move |_| {
                            let nd = if *density.read() == "compact" { "comfortable" } else { "compact" };
                            density.set(nd.to_string());
                            ls_set("pocketlaunch-density", nd);
                            log.write().push(format!("Density toggled to {}", nd));
                        },
                        "Density: {density_txt} (toggle)"
                    }
                    label { style: "display:block;margin-bottom:6px;font-weight:600;", "Default region" }
                    select {
                        "data-testid": "select-default-region",
                        style: "min-height:44px;padding:8px;border-radius:8px;margin-bottom:12px;background:{card};color:{txt};",
                        onchange: move |e: Event<FormData>| {
                            let v: String = e.value();
                            default_region.set(v.clone());
                            region.set(v.clone());
                            ls_set("pocketlaunch-region", &v);
                            log.write().push(format!("Default region set to {}", v));
                        },
                        for opt in ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"] {
                            option { value: "{opt}", "{opt}" }
                        }
                    }
                    div { style: "background:{card};border-radius:10px;padding:12px;",
                        p { "data-testid": "about-season", "Season: {season}" }
                        p { style: "font-size:12px;color:{sub};word-break:break-all;", "Fixture: {base_txt}" }
                    }
                }
            }
        }
    }
}

#[component]
fn ServiceRow(item: ServiceItem, card: String, sub: String, row_pad: String) -> Element {
    let pill = match item.state.as_str() {
        "operational" => "#16a34a",
        "degraded" => "#d97706",
        _ => "#dc2626",
    };
    let tid = format!("service-row-{}", item.id);
    let svc = item.service.clone();
    let reg = item.region.clone();
    let st = item.state.clone();
    let lat = item.latency_ms;
    let up = item.uptime_pct;
    rsx! {
        div {
            "data-testid": "{tid}",
            style: "background:{card};border-radius:10px;padding:{row_pad};display:flex;align-items:center;gap:8px;flex-wrap:wrap;",
            div { style: "flex:1;min-width:120px;font-weight:700;", "{svc}" }
            span { style: "font-size:12px;background:{sub};color:#fff;padding:2px 8px;border-radius:10px;", "{reg}" }
            span { style: "font-size:12px;background:{pill};color:#fff;padding:2px 8px;border-radius:10px;", "{st}" }
            span { style: "font-size:13px;color:{sub};", "{lat} ms" }
            span { style: "font-size:13px;color:{sub};", "{up}%" }
        }
    }
}
