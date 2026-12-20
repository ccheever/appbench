use nilk::prelude::*;
use serde::{Deserialize, Serialize};

// Polyfill: Nilk 0.0.12 builders have no `test_id` method.
// Inherent methods win over trait methods, so if a future Nilk
// adds a real `test_id`, the native one will be used automatically.
trait TestIdWorkaround {
    fn test_id(self, _id: impl Into<String>) -> Self;
}
impl TestIdWorkaround for nilk::Container {
    fn test_id(self, _id: impl Into<String>) -> Self { self }
}
impl TestIdWorkaround for nilk::GestureDetector {
    fn test_id(self, _id: impl Into<String>) -> Self { self }
}
impl TestIdWorkaround for nilk::Text {
    fn test_id(self, _id: impl Into<String>) -> Self { self }
}
impl TestIdWorkaround for nilk::SingleChildScrollView {
    fn test_id(self, _id: impl Into<String>) -> Self { self }
}
impl TestIdWorkaround for nilk::Button {
    fn test_id(self, _id: impl Into<String>) -> Self { self }
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
struct Summary {
    operational: i32,
    degraded: i32,
    maintenance: i32,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    #[serde(rename = "latencyMs")]
    latency_ms: i32,
    #[serde(rename = "uptimePct")]
    uptime_pct: f64,
    #[serde(rename = "updatedAt")]
    updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize, Serialize)]
struct StatusPayload {
    #[serde(rename = "generatedAt")]
    generated_at: String,
    #[serde(rename = "seasonId")]
    season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

fn pill_color(state: &str) -> Color {
    match state {
        "operational" => Color::hex("#16A34A"),
        "degraded" => Color::hex("#D97706"),
        "maintenance" => Color::hex("#6366F1"),
        _ => Colors::GREY,
    }
}

#[component]
pub fn App() -> Widget {
    let tab = use_signal(|| "overview".to_string());
    let region = use_signal(|| "All".to_string());
    let dark = use_signal(|| false);
    let compact = use_signal(|| false);
    let ping = use_signal(|| 0);
    let log = use_signal(|| Vec::<String>::new());
    let tick = use_signal(|| 0);

    let base = std::env::var("APPBENCH_FIXTURE_BASE_URL")
        .unwrap_or_else(|_| "http://127.0.0.1:4747".into());
    let nonce = std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_| "dev-local".into());
    let base_show = base.clone();

    {
        let d2 = dark.clone();
        spawn_then(nilk_storage::get::<String>("pocket-theme"), move |res| {
            if let Ok(Some(v)) = res { d2.set(v == "dark"); }
        });
        let r2 = region.clone();
        spawn_then(nilk_storage::get::<String>("pocket-region"), move |res| {
            if let Ok(Some(v)) = res { if !v.is_empty() { r2.set(v); } }
        });
        let c2 = compact.clone();
        spawn_then(nilk_storage::get::<String>("pocket-density"), move |res| {
            if let Ok(Some(v)) = res { c2.set(v == "compact"); }
        });
    }

    let b2 = base.clone();
    let n2 = nonce.clone();
    let status = use_resource(tick(), move |_| {
        let b = b2.clone();
        let n = n2.clone();
        async move {
            let resp = nilk_http::get(&format!("{b}/api/v1/pocket/status"))
                .header("X-AppBench-Run-Nonce", &n)
                .send()
                .await
                .map_err(|e| e.to_string())?
                .error_for_status()
                .map_err(|e| e.to_string())?;
            let payload: StatusPayload = resp.json().map_err(|e| e.to_string())?;
            Ok::<StatusPayload, String>(payload)
        }
    });

    let is_dark = dark();
    let bg = if is_dark { Color::hex("#0F172A") } else { Color::hex("#FFFFFF") };
    let card = if is_dark { Color::hex("#1E293B") } else { Color::hex("#F8FAFC") };
    let card_border = if is_dark { Color::hex("#334155") } else { Color::hex("#E2E8F0") };
    let title_c = if is_dark { Colors::WHITE } else { Color::hex("#0F172A") };
    let body_c = if is_dark { Color::hex("#E2E8F0") } else { Color::hex("#334155") };
    let tabbar_bg = if is_dark { Color::hex("#1E293B") } else { Color::hex("#F1F5F9") };
    let active_tab = if is_dark { Color::hex("#38BDF8") } else { Color::hex("#0284C7") };

    let cur_tab = tab();
    let cur_region = region();
    let is_compact = compact();
    let ping_n = ping();
    let logs: Vec<String> = log.with(|v| v.clone());

    let payload_opt: Option<StatusPayload> = status.data().map(|v| (*v).clone());
    let err_opt: Option<String> = status.error().map(|e| format!("{e}"));
    let loading = payload_opt.is_none() && err_opt.is_none();

    let (op_n, deg_n, main_n, season, gen_at, items) = if let Some(p) = payload_opt.clone() {
        (p.summary.operational, p.summary.degraded, p.summary.maintenance, p.season_id.clone(), p.generated_at.clone(), p.items.clone())
    } else {
        (0, 0, 0, "—".to_string(), "—".to_string(), Vec::new())
    };

    let filtered: Vec<ServiceItem> = if cur_region == "All" {
        items.clone()
    } else {
        items.iter().filter(|s| s.region == cur_region).cloned().collect()
    };
    let row_pad_v: i32 = if is_compact { 6 } else { 12 };

    let op_s = format!("{}", op_n);
    let deg_s = format!("{}", deg_n);
    let main_s = format!("{}", main_n);
    let ping_s = format!("{}", ping_n);
    let season_s = season.clone();
    let gen_s = format!("Updated: {gen_at}");
    let fixture_s = format!("Fixture: {base_show}");
    let status_line = if loading {
        "Loading status...".to_string()
    } else if let Some(e) = err_opt.clone() {
        e
    } else {
        format!("{} services", filtered.len())
    };
    let theme_label = if is_dark { "Dark mode: On".to_string() } else { "Dark mode: Off".to_string() };
    let theme_btn = if is_dark { "Dark".to_string() } else { "Light".to_string() };
    let density_label = if is_compact { "Density: Compact".to_string() } else { "Density: Comfortable".to_string() };
    let density_btn = if is_compact { "Compact".to_string() } else { "Comfortable".to_string() };
    let empty_msg = if !loading && filtered.is_empty() { "No services in this region".to_string() } else { "".to_string() };

    let tab_o = tab.clone();
    let log_o = log.clone();
    let tab_a = tab.clone();
    let log_a = log.clone();
    let tab_s = tab.clone();
    let log_s = log.clone();
    let tick_c = tick.clone();
    let log_r = log.clone();
    let ping_c = ping.clone();
    let log_p = log.clone();
    let dark_c = dark.clone();
    let log_t = log.clone();
    let comp_c = compact.clone();
    let log_d = log.clone();
    let rg_all = region.clone();
    let lg_all = log.clone();
    let rg_w = region.clone();
    let lg_w = log.clone();
    let rg_e = region.clone();
    let lg_e = log.clone();
    let rg_c = region.clone();
    let lg_c = log.clone();
    let rg_n = region.clone();
    let lg_n = log.clone();
    let rg_all2 = region.clone();
    let rg_w2 = region.clone();
    let rg_e2 = region.clone();
    let rg_c2 = region.clone();
    let rg_n2 = region.clone();

    let sel_all = cur_region == "All";
    let sel_w = cur_region == "us-west-2";
    let sel_e = cur_region == "us-east-1";
    let sel_c = cur_region == "eu-central-1";
    let sel_n = cur_region == "ap-northeast-1";

    ui! {
        SafeArea(child: Container(test_id: "app-root", color: bg, child: Padding(padding: EdgeInsets::all(12), child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
            Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Text("PocketLaunch", style: TextStyle::new().font_size(22).font_weight(FontWeight::BOLD).color(title_c)),
                GestureDetector(test_id: "btn-refresh", on_tap: move |_| { tick_c.update(|v| *v += 1); log_r.update(|v| v.push("Manual refresh".to_string())); status.refetch(); }, child: Container(padding: EdgeInsets::symmetric(14, 10), decoration: BoxDecoration::new().color(active_tab).border_radius(BorderRadius::circular(10)), child: Text("Refresh", style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(Colors::WHITE))))
            ]),
            if cur_tab == "overview" {
                Expanded(child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                        Expanded(child: Container(padding: EdgeInsets::all(10), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                            Text("Operational", style: TextStyle::new().font_size(12).color(body_c)),
                            Text(op_s, test_id: "kpi-operational", style: TextStyle::new().font_size(22).font_weight(FontWeight::BOLD).color(title_c))
                        ]))),
                        Expanded(child: Container(padding: EdgeInsets::all(10), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                            Text("Degraded", style: TextStyle::new().font_size(12).color(body_c)),
                            Text(deg_s, test_id: "kpi-degraded", style: TextStyle::new().font_size(22).font_weight(FontWeight::BOLD).color(title_c))
                        ]))),
                        Expanded(child: Container(padding: EdgeInsets::all(10), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 2, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                            Text("Maintenance", style: TextStyle::new().font_size(12).color(body_c)),
                            Text(main_s, test_id: "kpi-maintenance", style: TextStyle::new().font_size(22).font_weight(FontWeight::BOLD).color(title_c))
                        ])))
                    ]),
                    Text(gen_s, style: TextStyle::new().font_size(12).color(body_c)),
                    Text(status_line, style: TextStyle::new().font_size(12).color(body_c)),
                    Wrap(spacing: 8, run_spacing: 8, children: [
                        GestureDetector(test_id: "filter-region-all", on_tap: move |_| { rg_all.set("All".to_string()); lg_all.update(|v| v.push("Filter changed to All".to_string())); spawn(async move { let _ = nilk_storage::set("pocket-region", &"All".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_all { active_tab } else { card }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("All", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_all { Colors::WHITE } else { body_c })))),
                        GestureDetector(test_id: "filter-region-us-west-2", on_tap: move |_| { rg_w.set("us-west-2".to_string()); lg_w.update(|v| v.push("Filter changed to us-west-2".to_string())); spawn(async move { let _ = nilk_storage::set("pocket-region", &"us-west-2".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_w { active_tab } else { card }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("us-west-2", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_w { Colors::WHITE } else { body_c })))),
                        GestureDetector(test_id: "filter-region-us-east-1", on_tap: move |_| { rg_e.set("us-east-1".to_string()); lg_e.update(|v| v.push("Filter changed".to_string())); spawn(async move { let _ = nilk_storage::set("pocket-region", &"us-east-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_e { active_tab } else { card }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("us-east-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_e { Colors::WHITE } else { body_c })))),
                        GestureDetector(test_id: "filter-region-eu-central-1", on_tap: move |_| { rg_c.set("eu-central-1".to_string()); lg_c.update(|v| v.push("Filter changed".to_string())); spawn(async move { let _ = nilk_storage::set("pocket-region", &"eu-central-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_c { active_tab } else { card }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("eu-central-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_c { Colors::WHITE } else { body_c })))),
                        GestureDetector(test_id: "filter-region-ap-northeast-1", on_tap: move |_| { rg_n.set("ap-northeast-1".to_string()); lg_n.update(|v| v.push("Filter changed".to_string())); spawn(async move { let _ = nilk_storage::set("pocket-region", &"ap-northeast-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_n { active_tab } else { card }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("ap-northeast-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_n { Colors::WHITE } else { body_c }))))
                    ]),
                    Text(empty_msg, style: TextStyle::new().font_size(13).color(body_c)),
                    Expanded(child: SingleChildScrollView(test_id: "service-list", child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        for s in filtered.clone() {
                            Container(test_id: format!("service-row-{}", s.id), padding: EdgeInsets::symmetric(12, row_pad_v), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                                Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                                    Expanded(child: Text(s.service.clone(), style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(title_c), max_lines: 2, overflow: TextOverflow::Ellipsis)),
                                    Container(padding: EdgeInsets::symmetric(8, 4), decoration: BoxDecoration::new().color(pill_color(&s.state)).border_radius(BorderRadius::circular(8)), child: Text(s.state.clone(), style: TextStyle::new().font_size(12).font_weight(FontWeight::BOLD).color(Colors::WHITE)))
                                ]),
                                Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                                    Text(s.region.clone(), style: TextStyle::new().font_size(12).color(body_c)),
                                    Text(s.updated_at.clone(), style: TextStyle::new().font_size(11).color(body_c), max_lines: 1, overflow: TextOverflow::Ellipsis)
                                ]),
                                Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                                    Text(format!("{} ms", s.latency_ms), style: TextStyle::new().font_size(13).color(body_c)),
                                    Text(format!("{:.2}%", s.uptime_pct), style: TextStyle::new().font_size(13).color(body_c))
                                ])
                            ]))
                        }
                    ])))
                ]))
            } else if cur_tab == "activity" {
                Expanded(child: SingleChildScrollView(child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Container(padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        Text("Interaction Probe", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(title_c)),
                        Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Text("Checks:", style: TextStyle::new().font_size(14).color(body_c)),
                            Text(ping_s, test_id: "ping-count", style: TextStyle::new().font_size(20).font_weight(FontWeight::BOLD).color(title_c))
                        ]),
                        GestureDetector(test_id: "btn-ping-check", on_tap: move |_| { ping_c.update(|v| *v += 1); let n = ping_c(); log_p.update(|v| v.push(format!("Ping check #{n}"))); }, child: Container(padding: EdgeInsets::symmetric(14, 12), decoration: BoxDecoration::new().color(active_tab).border_radius(BorderRadius::circular(10)), child: Center(child: Text("Ping Check", style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(Colors::WHITE)))))
                    ])),
                    Text("Activity Log", style: TextStyle::new().font_size(15).font_weight(FontWeight::BOLD).color(title_c)),
                    Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        for entry in logs.clone() {
                            Container(padding: EdgeInsets::all(10), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(10)).border(Border::all(card_border, 1)), child: Text(entry.clone(), style: TextStyle::new().font_size(13).color(body_c), max_lines: 3, overflow: TextOverflow::Ellipsis))
                        }
                    ])
                ])))
            } else {
                Expanded(child: SingleChildScrollView(child: Column(spacing: 10, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                    Container(padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        Text("Appearance", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(title_c)),
                        Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Text(theme_label, style: TextStyle::new().font_size(14).color(body_c)),
                            GestureDetector(test_id: "toggle-theme", on_tap: move |_| { let nv = !dark_c(); dark_c.set(nv); log_t.update(|v| v.push("Theme toggled".to_string())); let val = if nv { "dark".to_string() } else { "light".to_string() }; spawn(async move { let _ = nilk_storage::set("pocket-theme", &val).await; }); }, child: Container(padding: EdgeInsets::symmetric(14, 8), decoration: BoxDecoration::new().color(active_tab).border_radius(BorderRadius::circular(10)), child: Text(theme_btn, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(Colors::WHITE))))
                        ]),
                        Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                            Text(density_label, style: TextStyle::new().font_size(14).color(body_c)),
                            GestureDetector(test_id: "toggle-density", on_tap: move |_| { let nv = !comp_c(); comp_c.set(nv); log_d.update(|v| v.push("Density toggled".to_string())); let val = if nv { "compact".to_string() } else { "comfortable".to_string() }; spawn(async move { let _ = nilk_storage::set("pocket-density", &val).await; }); }, child: Container(padding: EdgeInsets::symmetric(14, 8), decoration: BoxDecoration::new().color(card_border).border_radius(BorderRadius::circular(10)), child: Text(density_btn, style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(title_c))))
                        ])
                    ])),
                    Container(test_id: "select-default-region", padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 8, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        Text("Default Region", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(title_c)),
                        Wrap(spacing: 8, run_spacing: 8, children: [
                            GestureDetector(on_tap: move |_| { rg_all2.set("All".to_string()); spawn(async move { let _ = nilk_storage::set("pocket-region", &"All".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_all { active_tab } else { bg }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("All", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_all { Colors::WHITE } else { body_c })))),
                            GestureDetector(on_tap: move |_| { rg_w2.set("us-west-2".to_string()); spawn(async move { let _ = nilk_storage::set("pocket-region", &"us-west-2".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_w { active_tab } else { bg }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("us-west-2", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_w { Colors::WHITE } else { body_c })))),
                            GestureDetector(on_tap: move |_| { rg_e2.set("us-east-1".to_string()); spawn(async move { let _ = nilk_storage::set("pocket-region", &"us-east-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_e { active_tab } else { bg }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("us-east-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_e { Colors::WHITE } else { body_c })))),
                            GestureDetector(on_tap: move |_| { rg_c2.set("eu-central-1".to_string()); spawn(async move { let _ = nilk_storage::set("pocket-region", &"eu-central-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_c { active_tab } else { bg }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("eu-central-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_c { Colors::WHITE } else { body_c })))),
                            GestureDetector(on_tap: move |_| { rg_n2.set("ap-northeast-1".to_string()); spawn(async move { let _ = nilk_storage::set("pocket-region", &"ap-northeast-1".to_string()).await; }); }, child: Container(padding: EdgeInsets::symmetric(12, 8), decoration: BoxDecoration::new().color(if sel_n { active_tab } else { bg }).border_radius(BorderRadius::circular(20)).border(Border::all(card_border, 1)), child: Text("ap-northeast-1", style: TextStyle::new().font_size(13).font_weight(FontWeight::BOLD).color(if sel_n { Colors::WHITE } else { body_c }))))
                        ])
                    ])),
                    Container(padding: EdgeInsets::all(12), decoration: BoxDecoration::new().color(card).border_radius(BorderRadius::circular(12)).border(Border::all(card_border, 1)), child: Column(spacing: 6, cross_axis_alignment: CrossAxisAlignment::Stretch, children: [
                        Text("About / Build Info", style: TextStyle::new().font_size(16).font_weight(FontWeight::BOLD).color(title_c)),
                        Text(season_s, test_id: "about-season", style: TextStyle::new().font_size(14).color(title_c)),
                        Text(fixture_s, style: TextStyle::new().font_size(12).color(body_c), max_lines: 2, overflow: TextOverflow::Ellipsis)
                    ]))
                ])))
            },
            Container(color: tabbar_bg, child: Padding(padding: EdgeInsets::symmetric(8, 8), child: Row(spacing: 8, main_axis_alignment: MainAxisAlignment::SpaceBetween, cross_axis_alignment: CrossAxisAlignment::Center, children: [
                Expanded(child: GestureDetector(test_id: "tab-overview", on_tap: move |_| { tab_o.set("overview".to_string()); log_o.update(|v| v.push("Switched to overview tab".to_string())); }, child: Container(padding: EdgeInsets::symmetric(8, 12), decoration: BoxDecoration::new().color(if cur_tab == "overview" { active_tab } else { tabbar_bg }).border_radius(BorderRadius::circular(10)), child: Center(child: Text("Overview", style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(if cur_tab == "overview" { Colors::WHITE } else { body_c })))))),
                Expanded(child: GestureDetector(test_id: "tab-activity", on_tap: move |_| { tab_a.set("activity".to_string()); log_a.update(|v| v.push("Switched to activity tab".to_string())); }, child: Container(padding: EdgeInsets::symmetric(8, 12), decoration: BoxDecoration::new().color(if cur_tab == "activity" { active_tab } else { tabbar_bg }).border_radius(BorderRadius::circular(10)), child: Center(child: Text("Activity", style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(if cur_tab == "activity" { Colors::WHITE } else { body_c })))))),
                Expanded(child: GestureDetector(test_id: "tab-settings", on_tap: move |_| { tab_s.set("settings".to_string()); log_s.update(|v| v.push("Switched to settings tab".to_string())); }, child: Container(padding: EdgeInsets::symmetric(8, 12), decoration: BoxDecoration::new().color(if cur_tab == "settings" { active_tab } else { tabbar_bg }).border_radius(BorderRadius::circular(10)), child: Center(child: Text("Settings", style: TextStyle::new().font_size(14).font_weight(FontWeight::BOLD).color(if cur_tab == "settings" { Colors::WHITE } else { body_c }))))))
            ])))
        ]))))
    }
}

#[cfg(target_os = "android")]
nilk_android::export_app!(App);

#[cfg(target_os = "ios")]
nilk_ios::export_app!(App);
