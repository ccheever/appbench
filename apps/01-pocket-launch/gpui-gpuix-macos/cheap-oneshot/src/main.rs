use gpui::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tab {
    Overview,
    Activity,
    Settings,
}

#[derive(Debug, Clone, Deserialize)]
struct Summary {
    operational: i64,
    degraded: i64,
    maintenance: i64,
}

#[derive(Debug, Clone, Deserialize)]
struct ServiceItem {
    id: String,
    service: String,
    region: String,
    state: String,
    #[serde(rename = "latencyMs")]
    latency_ms: f64,
    #[serde(rename = "uptimePct")]
    uptime_pct: f64,
    #[serde(rename = "updatedAt")]
    updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
struct StatusPayload {
    #[serde(rename = "generatedAt")]
    generated_at: String,
    #[serde(rename = "seasonId")]
    season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct Persisted {
    theme: Option<String>,
    default_region: Option<String>,
    density: Option<String>,
}

fn eid(s: String) -> &'static str {
    Box::leak(s.into_boxed_str())
}

fn settings_path() -> std::path::PathBuf {
    let base = std::env::var("HOME").unwrap_or_else(|_| "/tmp".into());
    std::path::PathBuf::from(base).join(".pocket_launch_settings.json")
}

fn load_persisted() -> Persisted {
    std::fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_persisted(p: &Persisted) {
    let _ = std::fs::write(settings_path(), serde_json::to_string(p).unwrap_or_default());
}

fn base_url() -> String {
    std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into())
}
fn nonce() -> String {
    std::env::var("APPBENCH_RUN_NONCE").unwrap_or_default()
}

fn fetch_payload() -> Option<StatusPayload> {
    let base = base_url();
    let n = nonce();
    let url = format!("{base}/api/v1/pocket/status");
    let mut req = ureq::get(&url);
    if !n.is_empty() {
        req = req.set("X-AppBench-Run-Nonce", &n);
    } else {
        req = req.set("X-AppBench-Run-Nonce", "");
    }
    let resp = req.call().ok()?;
    let text = resp.into_string().ok()?;
    serde_json::from_str(&text).ok()
}

const REGIONS: [&str; 4] = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

struct PocketLaunchView {
    tab: Tab,
    status: Option<StatusPayload>,
    loading: bool,
    region: String,
    dark: bool,
    compact: bool,
    default_region: String,
    ping_count: u32,
    log: Vec<String>,
}

impl PocketLaunchView {
    fn new(cx: &mut Context<Self>) -> Self {
        let persisted = load_persisted();
        let dark = persisted.theme.as_deref() == Some("dark");
        let default_region = persisted.default_region.unwrap_or_else(|| "All".into());
        let compact = persisted.density.as_deref() == Some("compact");
        let region = if default_region == "All" || default_region.is_empty() {
            "All".to_string()
        } else {
            default_region.clone()
        };
        let view = Self {
            tab: Tab::Overview,
            status: None,
            loading: true,
            region,
            dark,
            compact,
            default_region,
            ping_count: 0,
            log: vec!["App launched".to_string()],
        };
        cx.spawn(|this, mut cx| async move {
            let payload = fetch_payload();
            let _ = this.update(&mut cx, |view: &mut PocketLaunchView, cx| {
                if let Some(p) = payload {
                    view.status = Some(p);
                }
                view.loading = false;
                cx.notify();
            });
        })
        .detach();
        view
    }

    fn persist(&self) {
        save_persisted(&Persisted {
            theme: Some(if self.dark { "dark".into() } else { "light".into() }),
            default_region: Some(self.default_region.clone()),
            density: Some(if self.compact { "compact".into() } else { "comfortable".into() }),
        });
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.loading = true;
        self.log.push("Manual refresh triggered".to_string());
        cx.notify();
        cx.spawn(|this, mut cx| async move {
            let payload = fetch_payload();
            let _ = this.update(&mut cx, |view: &mut PocketLaunchView, cx| {
                if let Some(p) = payload {
                    view.status = Some(p);
                    view.log.push("Refresh completed".to_string());
                } else {
                    view.log.push("Refresh failed".to_string());
                }
                view.loading = false;
                cx.notify();
            });
        })
        .detach();
    }

    fn filtered_items(&self) -> Vec<ServiceItem> {
        match &self.status {
            None => vec![],
            Some(s) => {
                if self.region == "All" {
                    s.items.clone()
                } else {
                    s.items.iter().filter(|i| i.region == self.region).cloned().collect()
                }
            }
        }
    }

    fn bg_main(&self) -> u32 {
        if self.dark { 0x0f172a } else { 0xf8fafc }
    }
    fn bg_card(&self) -> u32 {
        if self.dark { 0x1e293b } else { 0xffffff }
    }
    fn fg(&self) -> u32 {
        if self.dark { 0xf1f5f9 } else { 0x0f172a }
    }
    fn fg_dim(&self) -> u32 {
        if self.dark { 0xcbd5e1 } else { 0x475569 }
    }
    fn border(&self) -> u32 {
        if self.dark { 0x334155 } else { 0xe2e8f0 }
    }
}

impl Render for PocketLaunchView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let tab = self.tab;
        let region = self.region.clone();
        let loading = self.loading;
        let ping = self.ping_count;
        let log = self.log.clone();
        let items = self.filtered_items();
        let (op, deg, maint) = match &self.status {
            Some(s) => (s.summary.operational, s.summary.degraded, s.summary.maintenance),
            None => (0, 0, 0),
        };
        let season = self.status.as_ref().map(|s| s.season_id.clone()).unwrap_or_else(|| "—".into());
        let generated = self.status.as_ref().map(|s| s.generated_at.clone()).unwrap_or_else(|| "loading…".into());
        let default_region = self.default_region.clone();

        div()
            .id("app-root")
            .flex()
            .flex_col()
            .size_full()
            .bg(rgb(self.bg_main()))
            .text_color(rgb(self.fg()))
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .w_full()
                    .px_4()
                    .py_2()
                    .gap_2()
                    .border_1()
                    .border_color(rgb(self.border()))
                    .bg(rgb(self.bg_card()))
                    .child(div().text_xl().font_weight(FontWeight::BOLD).child("PocketLaunch"))
                    .child(
                        div().flex().flex_row().gap_2()
                            .child(
                                div().id("tab-overview").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(if tab == Tab::Overview { 0x2563eb } else { self.bg_main() }))
                                    .text_color(rgb(if tab == Tab::Overview { 0xffffff } else { self.fg() }))
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.tab = Tab::Overview;
                                        this.log.push("Switched to Overview".into());
                                        cx.notify();
                                    }))
                                    .child("Overview"),
                            )
                            .child(
                                div().id("tab-activity").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(if tab == Tab::Activity { 0x2563eb } else { self.bg_main() }))
                                    .text_color(rgb(if tab == Tab::Activity { 0xffffff } else { self.fg() }))
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.tab = Tab::Activity;
                                        this.log.push("Switched to Activity".into());
                                        cx.notify();
                                    }))
                                    .child("Activity"),
                            )
                            .child(
                                div().id("tab-settings").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(if tab == Tab::Settings { 0x2563eb } else { self.bg_main() }))
                                    .text_color(rgb(if tab == Tab::Settings { 0xffffff } else { self.fg() }))
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.tab = Tab::Settings;
                                        this.log.push("Switched to Settings".into());
                                        cx.notify();
                                    }))
                                    .child("Settings"),
                            ),
                    ),
            )
            .child(match tab {
                Tab::Overview => self.render_overview(cx, op, deg, maint, &region, loading, items, &generated),
                Tab::Activity => self.render_activity(cx, ping, log),
                Tab::Settings => self.render_settings(cx, &default_region, &season),
            })
    }
}

impl PocketLaunchView {
    fn chip(
        &self,
        cx: &mut Context<Self>,
        static_id: Option<&'static str>,
        tuple_id: (&'static str, usize),
        label: String,
        value: String,
        active: bool,
    ) -> AnyElement {
        let border = self.border();
        let dark = self.dark;
        let fg = self.fg();
        let bgv = if active { 0x2563eb } else if dark { 0x1e293b } else { 0xe2e8f0 };
        let fgv = if active { 0xffffff } else { fg };
        let base = div()
            .cursor_pointer()
            .px_4()
            .py_2()
            .rounded_md()
            .border_1()
            .border_color(rgb(border))
            .bg(rgb(bgv))
            .text_color(rgb(fgv))
            .text_sm()
            .on_click(cx.listener(move |this, _ev, _w, cx| {
                this.region = value.clone();
                this.log.push(format!("Filter changed to {}", this.region));
                cx.notify();
            }))
            .child(label);
        if let Some(sid) = static_id {
            base.id(sid).into_any_element()
        } else {
            base.id(tuple_id).into_any_element()
        }
    }

    fn render_overview(
        &self, cx: &mut Context<Self>, op: i64, deg: i64, maint: i64,
        region: &str, loading: bool, items: Vec<ServiceItem>, generated: &str,
    ) -> AnyElement {
        let card = self.bg_card();
        let border = self.border();
        let dim = self.fg_dim();
        let compact = self.compact;

        let c_all = self.chip(cx, Some("filter-region-all"), ("filter-region", 0usize), "All".into(), "All".into(), region == "All");
        let c_w2 = self.chip(cx, Some("filter-region-us-west-2"), ("filter-region", 1usize), "us-west-2".into(), "us-west-2".into(), region == "us-west-2");
        let c_e1 = self.chip(cx, None, ("filter-region", 2usize), "us-east-1".into(), "us-east-1".into(), region == "us-east-1");
        let c_eu = self.chip(cx, None, ("filter-region", 3usize), "eu-central-1".into(), "eu-central-1".into(), region == "eu-central-1");
        let c_ap = self.chip(cx, None, ("filter-region", 4usize), "ap-northeast-1".into(), "ap-northeast-1".into(), region == "ap-northeast-1");

        div()
            .flex()
            .flex_col()
            .flex_1()
            .w_full()
            .p_4()
            .gap_3()
            .child(
                div().flex().flex_row().items_center().justify_between().w_full().gap_2()
                    .child(div().text_sm().text_color(rgb(dim)).child(format!("Updated: {}", generated)))
                    .child(
                        div().flex().flex_row().gap_2().items_center()
                            .child(if loading {
                                div().text_sm().child("Loading…")
                            } else {
                                div().text_sm().child("")
                            })
                            .child(
                                div().id("btn-refresh").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(0x2563eb)).text_color(rgb(0xffffff))
                                    .on_click(cx.listener(|this, _ev, _w, cx| { this.refresh(cx); }))
                                    .child(if loading { "Refreshing…" } else { "Refresh" }),
                            )
                            .child(
                                div().id("btn-new-window").cursor_pointer().px_4().py_2().rounded_md()
                                    .border_1().border_color(rgb(border))
                                    .on_click(cx.listener(|_this, _ev, _w, cx| {
                                        cx.open_window(WindowOptions::default(), |_w, cx| cx.new(|cx| PocketLaunchView::new(cx))).ok();
                                    }))
                                    .child("New Window"),
                            ),
                    ),
            )
            .child(
                div().flex().flex_row().w_full().gap_3()
                    .child(div().id("kpi-operational").flex_1().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card)).text_base().child(format!("Operational: {}", op)))
                    .child(div().id("kpi-degraded").flex_1().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card)).text_base().child(format!("Degraded: {}", deg)))
                    .child(div().id("kpi-maintenance").flex_1().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card)).text_base().child(format!("Maintenance: {}", maint))),
            )
            .child(
                div().flex().flex_row().w_full().gap_2()
                    .child(c_all)
                    .child(c_w2)
                    .child(c_e1)
                    .child(c_eu)
                    .child(c_ap),
            )
            .child(
                div().id("service-list").flex().flex_col().flex_1().w_full().gap_2()
                    .children(items.into_iter().map(|it| {
                        let pill = match it.state.as_str() {
                            "operational" => 0x16a34a,
                            "degraded" => 0xd97706,
                            _ => 0x6b7280,
                        };
                        let rid: &'static str = eid(format!("service-row-{}", it.id));
                        let mut row = div().id(rid).flex().flex_col().w_full().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card)).text_sm().gap_2();
                        row = if compact { row.px_4().py_2() } else { row.p_4() };
                        row.child(
                            div().flex().flex_row().items_center().justify_between().w_full().gap_2()
                                .child(div().text_base().child(it.service.clone()))
                                .child(div().text_sm().text_color(rgb(dim)).child(it.region.clone())),
                        )
                        .child(
                            div().flex().flex_row().items_center().w_full().gap_2()
                                .child(div().px_4().py_2().rounded_md().bg(rgb(pill)).text_color(rgb(0xffffff)).child(it.state.clone()))
                                .child(div().text_color(rgb(dim)).child(format!("{} ms", it.latency_ms as i64)))
                                .child(div().text_color(rgb(dim)).child(format!("{}%", it.uptime_pct))),
                        )
                    })),
            )
            .into_any_element()
    }

    fn render_activity(&self, cx: &mut Context<Self>, ping: u32, log: Vec<String>) -> AnyElement {
        let card = self.bg_card();
        let border = self.border();
        let dim = self.fg_dim();
        div()
            .flex().flex_col().flex_1().w_full().p_4().gap_3()
            .child(
                div().flex().flex_row().items_center().w_full().gap_3()
                    .child(
                        div().id("btn-ping-check").cursor_pointer().px_4().py_2().rounded_md()
                            .bg(rgb(0x2563eb)).text_color(rgb(0xffffff))
                            .on_click(cx.listener(|this, _ev, _w, cx| {
                                this.ping_count += 1;
                                this.log.push(format!("Ping check #{}", this.ping_count));
                                cx.notify();
                            }))
                            .child("Ping Check"),
                    )
                    .child(div().id("ping-count").text_xl().font_weight(FontWeight::BOLD).child(format!("{}", ping))),
            )
            .child(
                div().flex().flex_col().w_full().gap_2().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card))
                    .child(div().text_base().child("Interaction Log"))
                    .children(log.into_iter().enumerate().map(|(i, e)| div().id(("activity-log", i)).text_sm().text_color(rgb(dim)).child(e))),
            )
            .into_any_element()
    }

    fn render_settings(&self, cx: &mut Context<Self>, default_region: &str, season: &str) -> AnyElement {
        let card = self.bg_card();
        let border = self.border();
        let dim = self.fg_dim();
        let dark = self.dark;
        let compact = self.compact;
        let dr = default_region.to_string();
        let fg = self.fg();
        div()
            .flex().flex_col().flex_1().w_full().p_4().gap_3()
            .child(
                div().flex().flex_col().w_full().gap_2().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card))
                    .child(div().text_base().font_weight(FontWeight::BOLD).child("Appearance"))
                    .child(
                        div().flex().flex_row().items_center().justify_between().w_full().gap_2()
                            .child(div().text_sm().child(format!("Theme: {}", if dark { "Dark" } else { "Light" })))
                            .child(
                                div().id("toggle-theme").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(0x2563eb)).text_color(rgb(0xffffff))
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.dark = !this.dark;
                                        this.log.push(format!("Theme toggled to {}", if this.dark { "dark" } else { "light" }));
                                        this.persist();
                                        cx.notify();
                                    }))
                                    .child(if dark { "Switch to Light" } else { "Switch to Dark" }),
                            ),
                    )
                    .child(
                        div().flex().flex_row().items_center().justify_between().w_full().gap_2()
                            .child(div().text_sm().child(format!("Density: {}", if compact { "Compact" } else { "Comfortable" })))
                            .child(
                                div().id("toggle-density").cursor_pointer().px_4().py_2().rounded_md()
                                    .bg(rgb(0x059669)).text_color(rgb(0xffffff))
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.compact = !this.compact;
                                        this.log.push(format!("Density toggled to {}", if this.compact { "compact" } else { "comfortable" }));
                                        this.persist();
                                        cx.notify();
                                    }))
                                    .child(if compact { "Comfortable" } else { "Compact" }),
                            ),
                    ),
            )
            .child(
                div().id("select-default-region").flex().flex_col().w_full().gap_2().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card))
                    .child(div().text_base().font_weight(FontWeight::BOLD).child(format!("Default region: {}", dr)))
                    .child(
                        div().flex().flex_row().w_full().gap_2()
                            .child(
                                div().id(("default-region", 0usize)).cursor_pointer().px_4().py_2().rounded_md()
                                    .border_1().border_color(rgb(border))
                                    .bg(rgb(if dr == "All" { 0x2563eb } else { card }))
                                    .text_color(rgb(if dr == "All" { 0xffffff } else { fg }))
                                    .text_sm()
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.default_region = "All".into();
                                        this.region = "All".into();
                                        this.log.push("Default region set to All".into());
                                        this.persist();
                                        cx.notify();
                                    }))
                                    .child("All")
                            )
                            .child(
                                div().id(("default-region", 1usize)).cursor_pointer().px_4().py_2().rounded_md()
                                    .border_1().border_color(rgb(border))
                                    .bg(rgb(if dr == "us-west-2" { 0x2563eb } else { card }))
                                    .text_color(rgb(if dr == "us-west-2" { 0xffffff } else { fg }))
                                    .text_sm()
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.default_region = "us-west-2".into();
                                        this.region = "us-west-2".into();
                                        this.log.push("Default region set to us-west-2".into());
                                        this.persist();
                                        cx.notify();
                                    }))
                                    .child("us-west-2")
                            )
                            .child(
                                div().id(("default-region", 2usize)).cursor_pointer().px_4().py_2().rounded_md()
                                    .border_1().border_color(rgb(border))
                                    .bg(rgb(if dr == "us-east-1" { 0x2563eb } else { card }))
                                    .text_color(rgb(if dr == "us-east-1" { 0xffffff } else { fg }))
                                    .text_sm()
                                    .on_click(cx.listener(|this, _ev, _w, cx| {
                                        this.default_region = "us-east-1".into();
                                        this.region = "us-east-1".into();
                                        this.log.push("Default region set to us-east-1".into());
                                        this.persist();
                                        cx.notify();
                                    }))
                                    .child("us-east-1")
                            ),
                    ),
            )
            .child(
                div().flex().flex_col().w_full().gap_2().p_4().rounded_lg().border_1().border_color(rgb(border)).bg(rgb(card))
                    .child(div().text_base().font_weight(FontWeight::BOLD).child("About / Build Info"))
                    .child(div().id("about-season").text_sm().child(format!("AppBench Season: {}", season)))
                    .child(div().text_sm().text_color(rgb(dim)).child(format!("Fixture: {}", base_url())))
                    .child(div().text_sm().text_color(rgb(dim)).child(format!("Regions: {}", REGIONS.join(", "))))
                    .child(div().text_sm().text_color(rgb(dim)).child(format!("Cache entries: {}", HashMap::<String, i32>::new().len()))),
            )
            .into_any_element()
    }
}

fn main() {
    Application::new().run(|cx: &mut App| {
        cx.open_window(WindowOptions::default(), |_window, cx| cx.new(|cx| PocketLaunchView::new(cx))).unwrap();
    });
}
