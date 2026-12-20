use nilk::prelude::*;
use serde::{Deserialize, Serialize};
use std::rc::Rc;
use std::sync::Arc;

const REGIONS: [&str; 5] = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub operational: u32,
    pub degraded: u32,
    pub maintenance: u32,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub service: String,
    pub region: String,
    pub state: String,
    pub latency_ms: u32,
    pub uptime_pct: f64,
    pub updated_at: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusPayload {
    pub generated_at: String,
    pub season_id: String,
    pub summary: Summary,
    pub items: Vec<Item>,
}

#[derive(Clone, Copy, PartialEq)]
struct Pal {
    bg: &'static str,
    card: &'static str,
    text: &'static str,
    sub: &'static str,
    border: &'static str,
    accent: &'static str,
    accent_text: &'static str,
    chip: &'static str,
    dark: bool,
}

const LIGHT: Pal = Pal { bg: "#F1F5F9", card: "#FFFFFF", text: "#0F172A", sub: "#475569", border: "#E2E8F0", accent: "#4338CA", accent_text: "#FFFFFF", chip: "#E2E8F0", dark: false };
const DARK: Pal = Pal { bg: "#0B1120", card: "#1E293B", text: "#F8FAFC", sub: "#CBD5E1", border: "#334155", accent: "#818CF8", accent_text: "#0B1120", chip: "#334155", dark: true };

fn c(h: &str) -> Color {
    Color::hex(h)
}

/// Central hook for attaching accessibility / test identifiers.
/// Nilk 0.0.12 exposes no `Semantics` wrapper, so this is currently a pass-through.
#[inline(always)]
fn tid(_id: &str, child: Widget) -> Widget {
    child
}

fn region_label(r: &str) -> &str {
    if r == "all" { "All" } else { r }
}

fn pill_colors(state: &str, dark: bool) -> (&'static str, &'static str) {
    match (state, dark) {
        ("operational", false) => ("#DCFCE7", "#166534"),
        ("operational", true) => ("#14532D", "#BBF7D0"),
        ("degraded", false) => ("#FEF3C7", "#92400E"),
        ("degraded", true) => ("#78350F", "#FDE68A"),
        ("maintenance", false) => ("#DBEAFE", "#1E40AF"),
        ("maintenance", true) => ("#1E3A8A", "#BFDBFE"),
        (_, false) => ("#E2E8F0", "#334155"),
        (_, true) => ("#334155", "#E2E8F0"),
    }
}

fn card(p: Pal, pad: i32, child: Widget) -> Widget {
    ui! {
        Container(
            padding: EdgeInsets::all(pad),
            decoration: BoxDecoration::new().color(c(p.card)).border_radius(BorderRadius::circular(14)).border(Border::all(c(p.border), 1)),
            child: child
        )
    }
}

fn kpi(p: Pal, id: &str, label: &str, value: String, accent: &'static str) -> Widget {
    let label = label.to_string();
    let value_w = tid(id, ui! { Text(value, style: TextStyle::new().font_size(26).font_weight(FontWeight::BOLD).color(c(accent))) });
    let inner = ui! {
        Column(spacing: 4, cross_axis_alignment: CrossAxisAlignment::Start, children: [
            {value_w},
            Text(label, style: TextStyle::new().font_size(13).color(c(p.sub)), max_lines: 1, overflow: TextOverflow::Ellipsis)
        ])
    };
    let boxed = card(p, 12, inner);
    ui! { Expanded(child: boxed) }
}

fn service_row(it: &Item, p: Pal, compact: bool) -> Widget {
    let pad: i32 = if compact { 8 } else { 18 };
    let gap: i32 = if compact { 4 } else { 10 };
    let (pbg, pfg) = pill_colors(&it.state, p.dark);
    let name = it.service.clone();
    let region = it.region.clone();
    let state = it.state.clone();
    let metrics = format!("{} ms  ·  {:.2}%", it.latency_ms, it.uptime_pct);
    let updated = format!("Updated {}", it.updated_at);
    let inner = ui! {
        Column(spacing: gap, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Expanded(child: Text(name, style: TextStyle::new().font_size(17).font_weight(FontWeight::BOLD).color(c(p.text)), max_lines: 2, overflow: TextOverflow::Ellipsis)),
                Container(
                    padding: EdgeInsets::symmetric(10, 4),
                    decoration: BoxDecoration::new().color(c(pbg)).border_radius(BorderRadius::circular(999)),
                    child: Text(state, style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD).color(c(pfg)))
                )
            ]),
            Wrap(spacing: 8, run_spacing: 6, children: [
                Container(
                    padding: EdgeInsets::symmetric(8, 3),
                    decoration: BoxDecoration::new().color(c(p.chip)).border_radius(BorderRadius::circular(6)),
                    child: Text(region, style: TextStyle::new().font_size(12).color(c(p.text)))
                ),
                Text(metrics, style: TextStyle::new().font_size(14).color(c(p.sub)))
            ]),
            Text(updated, style: TextStyle::new().font_size(12).color(c(p.sub)), max_lines: 1, overflow: TextOverflow::Ellipsis)
        ])
    };
    tid(&format!("service-row-{}", it.id), card(p, pad, inner))
}

fn chip(p: Pal, label: &str, selected: bool) -> Widget {
    let label = label.to_string();
    let (bg, fg) = if selected { (p.accent, p.accent_text) } else { (p.chip, p.text) };
    ui! {
        Container(
            padding: EdgeInsets::symmetric(14, 12),
            decoration: BoxDecoration::new().color(c(bg)).border_radius(BorderRadius::circular(22)),
            child: Text(label, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(c(fg)))
        )
    }
}

fn switch_row(p: Pal, title: &str, value_label: &str, on: bool) -> Widget {
    let title = title.to_string();
    let value_label = value_label.to_string();
    let (track, knob_txt) = if on { (p.accent, p.accent_text) } else { (p.chip, p.text) };
    let inner = ui! {
        Row(spacing: 12, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
            Expanded(child: Text(title, style: TextStyle::new().font_size(16).color(c(p.text)))),
            Container(
                padding: EdgeInsets::symmetric(14, 10),
                decoration: BoxDecoration::new().color(c(track)).border_radius(BorderRadius::circular(22)),
                child: Text(value_label, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(c(knob_txt)))
            )
        ])
    };
    card(p, 14, inner)
}

fn section_title(p: Pal, t: &str) -> Widget {
    let t = t.to_string();
    ui! { Text(t, style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(c(p.sub))) }
}

#[component]
pub fn App() -> Widget {
    let base = std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into());
    let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());

    let tab = use_signal(|| "overview".to_string());
    let dark = use_signal(|| false);
    let compact = use_signal(|| false);
    let filter = use_signal(|| "all".to_string());
    let default_region = use_signal(|| "all".to_string());
    let log = use_signal(|| Vec::<String>::new());
    let pings = use_signal(|| 0u32);
    let tick = use_signal(|| 0u32);

    // One-shot storage hydration (runs only on first render).
    let _init = use_signal(move || {
        spawn_then(nilk_storage::get::<String>("theme"), move |res| {
            if let Ok(Some(t)) = res { if t == "dark" { dark.set(true); } }
        });
        spawn_then(nilk_storage::get::<String>("density"), move |res| {
            if let Ok(Some(d)) = res { if d == "compact" { compact.set(true); } }
        });
        spawn_then(nilk_storage::get::<String>("region"), move |res| {
            if let Ok(Some(r)) = res {
                if r != "all" && REGIONS.contains(&r.as_str()) {
                    default_region.set(r.clone());
                    filter.set(r);
                }
            }
        });
        true
    });

    let add_log = move |m: String| {
        log.update(move |v| {
            let n = v.len() + 1;
            v.push(format!("#{n}  {m}"));
        });
    };

    let (rb, rn) = (base.clone(), nonce.clone());
    let status = use_resource(tick(), move |_t| {
        let base = rb.clone();
        let nonce = rn.clone();
        async move {
            let resp = nilk_http::get(&format!("{base}/api/v1/pocket/status"))
                .header("X-AppBench-Run-Nonce", &nonce)
                .send()
                .await
                .map_err(|e| e.to_string())?
                .error_for_status()
                .map_err(|e| e.to_string())?;
            let payload: StatusPayload = resp.json().map_err(|e| e.to_string())?;
            Ok::<Arc<StatusPayload>, String>(Arc::new(payload))
        }
    });

    #[allow(unreachable_patterns)]
    let (data, loading, err): (Option<Arc<StatusPayload>>, bool, Option<String>) = match status.state() {
        ResourceState::Loading => (None, true, None),
        ResourceState::Ready(d) => (Some(d.clone()), false, None),
        ResourceState::Failed(e) => (None, false, Some(e.to_string())),
        _ => (None, true, None),
    };

    let p = if dark() { DARK } else { LIGHT };
    let cur_tab = tab();

    // Only the active tab's widget tree is built each render.
    let content: Widget = match cur_tab.as_str() {
        "activity" => {
            let count = pings().to_string();
            let ping_btn = tid("btn-ping-check", ui! {
                GestureDetector(
                    on_tap: move |_| {
                        pings.update(|n| *n += 1);
                        let n = pings();
                        add_log(format!("Ping check #{n}"));
                    },
                    child: Container(
                        padding: EdgeInsets::symmetric(20, 14),
                        decoration: BoxDecoration::new().color(c(p.accent)).border_radius(BorderRadius::circular(12)),
                        child: Center(child: Text("Ping Check", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(c(p.accent_text))))
                    )
                )
            });
            let count_w = tid("ping-count", ui! { Text(count, style: TextStyle::new().font_size(34).font_weight(FontWeight::BOLD).color(c(p.text))) });
            let items: Vec<Widget> = log.with(|entries| {
                if entries.is_empty() {
                    vec![ui! { Text("No activity yet. Interact with the app to record entries.", style: TextStyle::new().font_size(14).color(c(p.sub))) }]
                } else {
                    entries.iter().rev().map(|e| {
                        let e = e.clone();
                        card(p, 12, ui! { Text(e, style: TextStyle::new().font_size(14).color(c(p.text))) })
                    }).collect()
                }
            });
            let ping_inner = ui! {
                Row(spacing: 12, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                    Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                        Text("Ping checks", style: TextStyle::new().font_size(13).color(c(p.sub))),
                        {count_w}
                    ]),
                    Expanded(child: ping_btn)
                ])
            };
            let ping_card = card(p, 16, ping_inner);
            let log_title = section_title(p, "SESSION LOG");
            ui! {
                Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Text("Activity", style: TextStyle::new().font_size(28).font_weight(FontWeight::BOLD).color(c(p.text))),
                    {ping_card},
                    {log_title},
                    Expanded(child: SingleChildScrollView(child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        for w in items { {w} }
                    ])))
                ])
            }
        }
        "settings" => {
            let is_dark = p.dark;
            let is_compact = compact();
            let theme_row = switch_row(p, "Dark mode", if is_dark { "Dark" } else { "Light" }, is_dark);
            let theme_toggle = tid("toggle-theme", ui! {
                GestureDetector(
                    on_tap: move |_| {
                        let nd = !dark();
                        dark.set(nd);
                        let val = if nd { "dark" } else { "light" }.to_string();
                        add_log(format!("Theme: {val}"));
                        spawn(async move { let _ = nilk_storage::set("theme", &val).await; });
                    },
                    child: theme_row
                )
            });
            let density_row = switch_row(p, "Row density", if is_compact { "Compact" } else { "Comfortable" }, is_compact);
            let density_toggle = tid("toggle-density", ui! {
                GestureDetector(
                    on_tap: move |_| {
                        let nc = !compact();
                        compact.set(nc);
                        let val = if nc { "compact" } else { "comfortable" }.to_string();
                        add_log(format!("Density: {val}"));
                        spawn(async move { let _ = nilk_storage::set("density", &val).await; });
                    },
                    child: density_row
                )
            });
            let cur_def = default_region();
            let region_chips: Vec<Widget> = REGIONS.iter().map(|&r| {
                let ch = chip(p, region_label(r), cur_def == r);
                ui! {
                    GestureDetector(
                        on_tap: move |_| {
                            default_region.set(r.to_string());
                            filter.set(r.to_string());
                            add_log(format!("Default region: {}", region_label(r)));
                            let val = r.to_string();
                            spawn(async move { let _ = nilk_storage::set("region", &val).await; });
                        },
                        child: ch
                    )
                }
            }).collect();
            let picker = tid("select-default-region", ui! {
                Wrap(spacing: 8, run_spacing: 8, children: [
                    for w in region_chips { {w} }
                ])
            });
            let picker_card = card(p, 14, picker);
            let season = match &data {
                Some(d) => d.season_id.clone(),
                None => if loading { "Loading…".to_string() } else { "Unavailable".to_string() },
            };
            let season_w = tid("about-season", ui! { Text(season, style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(c(p.text))) });
            let fixture = base.clone();
            let about_inner = ui! {
                Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                    Text("AppBench Season", style: TextStyle::new().font_size(13).color(c(p.sub))),
                    {season_w},
                    Text("Fixture URL", style: TextStyle::new().font_size(13).color(c(p.sub))),
                    Text(fixture, style: TextStyle::new().font_size(15).color(c(p.text)), max_lines: 2, overflow: TextOverflow::Ellipsis),
                    Text("Version 0.1.0 (1)", style: TextStyle::new().font_size(13).color(c(p.sub)))
                ])
            };
            let about_card = card(p, 14, about_inner);
            let t1 = section_title(p, "APPEARANCE");
            let t2 = section_title(p, "DEFAULT REGION");
            let t3 = section_title(p, "ABOUT / BUILD INFO");
            ui! {
                SingleChildScrollView(child: Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Text("Settings", style: TextStyle::new().font_size(28).font_weight(FontWeight::BOLD).color(c(p.text))),
                    {t1},
                    {theme_toggle},
                    {density_toggle},
                    {t2},
                    {picker_card},
                    {t3},
                    {about_card}
                ]))
            }
        }
        _ => {
            let (op, dg, mt) = match &data {
                Some(d) => (d.summary.operational.to_string(), d.summary.degraded.to_string(), d.summary.maintenance.to_string()),
                None => ("–".to_string(), "–".to_string(), "–".to_string()),
            };
            let generated = match &data {
                Some(d) => format!("Generated {}", d.generated_at),
                None => if loading { "Loading status…".to_string() } else { "Status unavailable".to_string() },
            };
            let refresh_label = if loading { "Refreshing…" } else { "Refresh" }.to_string();
            let refresh_btn = tid("btn-refresh", ui! {
                GestureDetector(
                    on_tap: move |_| {
                        tick.update(|t| *t += 1);
                        add_log("Manual refresh".to_string());
                    },
                    child: Container(
                        padding: EdgeInsets::symmetric(16, 12),
                        decoration: BoxDecoration::new().color(c(p.accent)).border_radius(BorderRadius::circular(12)),
                        child: Text(refresh_label, style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(c(p.accent_text)))
                    )
                )
            });
            let cur_filter = filter();
            let chips: Vec<Widget> = REGIONS.iter().map(|&r| {
                let ch = chip(p, region_label(r), cur_filter == r);
                let w = ui! {
                    GestureDetector(
                        on_tap: move |_| {
                            if filter() != r {
                                filter.set(r.to_string());
                                add_log(format!("Filter: {}", region_label(r)));
                            }
                        },
                        child: ch
                    )
                };
                tid(&format!("filter-region-{r}"), w)
            }).collect();
            let is_compact = compact();
            let sep: i32 = if is_compact { 6 } else { 12 };
            let body: Widget = if let Some(e) = err {
                let inner = ui! {
                    Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                        Text("Couldn't load status", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(c(p.text))),
                        Text(e, style: TextStyle::new().font_size(13).color(c(p.sub)), max_lines: 3, overflow: TextOverflow::Ellipsis)
                    ])
                };
                card(p, 16, inner)
            } else if let Some(d) = data.clone() {
                // Index-only filtering: no item clones; rows built lazily by the virtualized list.
                let idx: Rc<Vec<usize>> = Rc::new(
                    d.items.iter().enumerate()
                        .filter(|(_, i)| cur_filter == "all" || i.region == cur_filter)
                        .map(|(k, _)| k)
                        .collect(),
                );
                if idx.is_empty() {
                    ui! { Center(child: Text("No services in this region", style: TextStyle::new().font_size(15).color(c(p.sub)))) }
                } else {
                    let n = idx.len();
                    ui! {
                        ListView::separated(
                            item_count: n,
                            item_builder: move |i| -> Widget { service_row(&d.items[idx[i]], p, is_compact) },
                            separator_builder: move |_| SizedBox(height: sep)
                        )
                    }
                }
            } else {
                ui! { Center(child: Text("Loading services…", style: TextStyle::new().font_size(15).color(c(p.sub)))) }
            };
            let list = tid("service-list", body);
            let k1 = kpi(p, "kpi-operational", "Operational", op, if p.dark { "#4ADE80" } else { "#15803D" });
            let k2 = kpi(p, "kpi-degraded", "Degraded", dg, if p.dark { "#FBBF24" } else { "#B45309" });
            let k3 = kpi(p, "kpi-maintenance", "Maintenance", mt, if p.dark { "#60A5FA" } else { "#1D4ED8" });
            ui! {
                Column(spacing: 12, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        Expanded(child: Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Start, children: [
                            Text("PocketLaunch", style: TextStyle::new().font_size(28).font_weight(FontWeight::BOLD).color(c(p.text))),
                            Text(generated, style: TextStyle::new().font_size(12).color(c(p.sub)), max_lines: 1, overflow: TextOverflow::Ellipsis)
                        ])),
                        {refresh_btn}
                    ]),
                    Row(spacing: 8, children: [
                        {k1},
                        {k2},
                        {k3}
                    ]),
                    Wrap(spacing: 8, run_spacing: 8, children: [
                        for w in chips { {w} }
                    ]),
                    Expanded(child: list)
                ])
            }
        }
    };

    // ---------- Tab bar ----------
    let tabs: Vec<Widget> = [("overview", "Overview"), ("activity", "Activity"), ("settings", "Settings")]
        .into_iter()
        .map(|(key, label)| {
            let active = cur_tab == key;
            let (bg, fg) = if active { (p.accent, p.accent_text) } else { (p.card, p.sub) };
            let label_s = label.to_string();
            let btn = ui! {
                GestureDetector(
                    on_tap: move |_| {
                        if tab() != key {
                            tab.set(key.to_string());
                            add_log(format!("Tab: {label}"));
                        }
                    },
                    child: Container(
                        padding: EdgeInsets::symmetric(8, 14),
                        decoration: BoxDecoration::new().color(c(bg)).border_radius(BorderRadius::circular(12)),
                        child: Center(child: Text(label_s, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(c(fg)), max_lines: 1, overflow: TextOverflow::Ellipsis))
                    )
                )
            };
            let tagged = tid(&format!("tab-{key}"), btn);
            ui! { Expanded(child: tagged) }
        })
        .collect();

    let root = ui! {
        Container(
            decoration: BoxDecoration::new().color(c(p.bg)),
            child: SafeArea(child: Column(spacing: 0, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                Expanded(child: Padding(padding: EdgeInsets::all(16), child: content)),
                Container(
                    padding: EdgeInsets::symmetric(12, 8),
                    decoration: BoxDecoration::new().color(c(p.card)).border(Border::all(c(p.border), 1)),
                    child: Row(spacing: 8, children: [
                        for w in tabs { {w} }
                    ])
                )
            ]))
        )
    };
    tid("app-root", root)
}

#[cfg(target_os = "android")]
nilk_android::export_app!(App);

#[cfg(target_os = "ios")]
nilk_ios::export_app!(App);
