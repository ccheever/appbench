use gpui::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{mpsc, Mutex, OnceLock};

actions!(pocket_launch, [NewWindow, Quit]);

const REGIONS: [&str; 5] = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const MAX_WINDOWS: usize = 3;

// ---------- Data ----------

#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct Summary {
    operational: u32,
    degraded: u32,
    maintenance: u32,
}

#[derive(Deserialize, Clone, Default)]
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

#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase", default)]
struct StatusPayload {
    generated_at: String,
    season_id: String,
    summary: Summary,
    items: Vec<ServiceItem>,
}

type FetchResult = Result<StatusPayload, String>;

static PREFETCH: Mutex<Option<mpsc::Receiver<FetchResult>>> = Mutex::new(None);
static AGENT: OnceLock<ureq::Agent> = OnceLock::new();

fn base_url() -> String {
    std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:4747".into())
}

fn run_nonce() -> String {
    std::env::var("APPBENCH_RUN_NONCE").unwrap_or_default()
}

fn fetch_status(base: &str, nonce: &str) -> FetchResult {
    let agent = AGENT.get_or_init(ureq::Agent::new);
    let resp = agent
        .get(&format!("{base}/api/v1/pocket/status"))
        .set("X-AppBench-Run-Nonce", nonce)
        .call()
        .map_err(|e| e.to_string())?;
    serde_json::from_reader(std::io::BufReader::new(resp.into_reader())).map_err(|e| e.to_string())
}

// ---------- Persistence ----------

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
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

fn settings_path() -> PathBuf {
    let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
    PathBuf::from(home).join("Library/Application Support/PocketLaunch/settings.json")
}

fn load_settings() -> Settings {
    std::fs::read_to_string(settings_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(s: &Settings) {
    let path = settings_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(json) = serde_json::to_string_pretty(s) {
        let _ = std::fs::write(path, json);
    }
}

// ---------- Theme ----------

#[derive(Clone, Copy)]
struct Palette {
    bg: Rgba,
    surface: Rgba,
    sidebar: Rgba,
    border: Rgba,
    border_strong: Rgba,
    text: Rgba,
    muted: Rgba,
    accent: Rgba,
    accent_text: Rgba,
    accent_soft: Rgba,
    accent_soft_text: Rgba,
    chip: Rgba,
}

fn palette(dark: bool) -> Palette {
    if dark {
        Palette {
            bg: rgb(0x0b1120), surface: rgb(0x111827), sidebar: rgb(0x0f172a),
            border: rgb(0x1f2937), border_strong: rgb(0x334155), text: rgb(0xf1f5f9),
            muted: rgb(0x94a3b8), accent: rgb(0x2563eb), accent_text: rgb(0xffffff),
            accent_soft: rgb(0x1e3a8a), accent_soft_text: rgb(0xdbeafe), chip: rgb(0x1e293b),
        }
    } else {
        Palette {
            bg: rgb(0xf1f5f9), surface: rgb(0xffffff), sidebar: rgb(0xffffff),
            border: rgb(0xe2e8f0), border_strong: rgb(0xcbd5e1), text: rgb(0x0f172a),
            muted: rgb(0x475569), accent: rgb(0x2563eb), accent_text: rgb(0xffffff),
            accent_soft: rgb(0xdbeafe), accent_soft_text: rgb(0x1e40af), chip: rgb(0xf1f5f9),
        }
    }
}

fn state_colors(state: &str, dark: bool) -> (Rgba, Rgba) {
    match (state, dark) {
        ("operational", false) => (rgb(0xdcfce7), rgb(0x166534)),
        ("operational", true) => (rgb(0x14532d), rgb(0xbbf7d0)),
        ("degraded", false) => (rgb(0xfef3c7), rgb(0x92400e)),
        ("degraded", true) => (rgb(0x78350f), rgb(0xfde68a)),
        ("maintenance", false) => (rgb(0xdbeafe), rgb(0x1e40af)),
        ("maintenance", true) => (rgb(0x1e3a8a), rgb(0xbfdbfe)),
        (_, false) => (rgb(0xe2e8f0), rgb(0x334155)),
        (_, true) => (rgb(0x334155), rgb(0xe2e8f0)),
    }
}

fn switch(on: bool, p: Palette) -> Div {
    let track = div()
        .w(px(42.))
        .h(px(24.))
        .rounded_full()
        .p_0p5()
        .flex()
        .items_center()
        .flex_shrink_0()
        .bg(if on { p.accent } else { p.border_strong });
    let track = if on { track.justify_end() } else { track.justify_start() };
    track.child(div().size(px(20.)).rounded_full().bg(rgb(0xffffff)))
}

// ---------- View ----------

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
}

struct PocketLaunchView {
    tab: Tab,
    status: Option<StatusPayload>,
    loading: bool,
    error: Option<String>,
    filter: String,
    settings: Settings,
    ping_count: u32,
    log: Vec<String>,
    base_url: String,
    nonce: String,
}

impl PocketLaunchView {
    fn new(cx: &mut Context<Self>) -> Self {
        let settings = load_settings();
        let mut view = Self {
            tab: Tab::Overview,
            status: None,
            loading: false,
            error: None,
            filter: settings.default_region.clone(),
            settings,
            ping_count: 0,
            log: Vec::new(),
            base_url: base_url(),
            nonce: run_nonce(),
        };
        view.refresh(cx);
        view
    }

    fn dark(&self) -> bool {
        self.settings.theme == "dark"
    }

    fn compact(&self) -> bool {
        self.settings.density == "compact"
    }

    fn record(&mut self, msg: impl Into<String>) {
        let n = self.log.len() + 1;
        self.log.push(format!("#{n}  {}", msg.into()));
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        if self.loading {
            return;
        }
        self.loading = true;
        self.error = None;
        let base = self.base_url.clone();
        let nonce = self.nonce.clone();
        // First window consumes the request already in flight since process start.
        let pre = PREFETCH.lock().ok().and_then(|mut g| g.take());
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async move {
                    match pre {
                        Some(rx) => rx.recv().unwrap_or_else(|_| fetch_status(&base, &nonce)),
                        None => fetch_status(&base, &nonce),
                    }
                })
                .await;
            let _ = this.update(cx, |view, cx| {
                view.loading = false;
                match result {
                    Ok(payload) => view.status = Some(payload),
                    Err(e) => view.error = Some(e),
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    fn set_tab(&mut self, tab: Tab, cx: &mut Context<Self>) {
        if self.tab != tab {
            self.tab = tab;
            self.record(format!("Switched to {} tab", tab.label()));
            cx.notify();
        }
    }

    // ----- Sidebar -----
    fn render_sidebar(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let p = palette(self.dark());
        let mut tabs = div().flex().flex_col().gap_1();
        for (tab, id) in [
            (Tab::Overview, "tab-overview"),
            (Tab::Activity, "tab-activity"),
            (Tab::Settings, "tab-settings"),
        ] {
            let active = self.tab == tab;
            tabs = tabs.child(
                div()
                    .id(id)
                    .cursor_pointer()
                    .px_3()
                    .py_2()
                    .rounded_md()
                    .text_sm()
                    .font_weight(if active { FontWeight::SEMIBOLD } else { FontWeight::NORMAL })
                    .bg(if active { p.accent_soft } else { p.sidebar })
                    .text_color(if active { p.accent_soft_text } else { p.muted })
                    .hover(move |s| if active { s } else { s.bg(p.chip) })
                    .on_click(cx.listener(move |this, _ev, _w, cx| this.set_tab(tab, cx)))
                    .child(tab.label()),
            );
        }
        div()
            .flex()
            .flex_col()
            .justify_between()
            .w(px(200.))
            .flex_shrink_0()
            .h_full()
            .p_4()
            .bg(p.sidebar)
            .border_r_1()
            .border_color(p.border)
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap_4()
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(div().text_lg().font_weight(FontWeight::BOLD).text_color(p.text).child("PocketLaunch"))
                            .child(div().text_xs().text_color(p.muted).child("Service status")),
                    )
                    .child(tabs),
            )
            .child(
                div()
                    .id("btn-new-window")
                    .cursor_pointer()
                    .px_3()
                    .py_2()
                    .rounded_md()
                    .border_1()
                    .border_color(p.border_strong)
                    .text_sm()
                    .text_color(p.text)
                    .hover(move |s| s.bg(p.chip))
                    .on_click(cx.listener(|_this, _ev, _w, cx| open_main_window(cx)))
                    .child("New Window  ⌘N"),
            )
    }

    // ----- Overview -----
    fn render_overview(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let dark = self.dark();
        let p = palette(dark);
        let summary = self.status.as_ref().map(|s| &s.summary);
        let kpi = |id: &'static str, label: &'static str, value: Option<u32>, state: &str| {
            let (bg, fg) = state_colors(state, dark);
            div()
                .flex_1()
                .flex()
                .flex_col()
                .gap_2()
                .p_4()
                .rounded_lg()
                .bg(p.surface)
                .border_1()
                .border_color(p.border)
                .child(
                    div().flex().flex_row().items_center().gap_2()
                        .child(div().size(px(10.)).rounded_full().bg(fg))
                        .child(div().text_sm().text_color(p.muted).child(label)),
                )
                .child(
                    div()
                        .id(id)
                        .text_2xl()
                        .font_weight(FontWeight::BOLD)
                        .text_color(p.text)
                        .child(value.map(|v| v.to_string()).unwrap_or_else(|| "–".into())),
                )
                .child(div().h(px(4.)).w_full().rounded_full().bg(bg))
        };

        let header = div()
            .flex()
            .flex_row()
            .items_center()
            .justify_between()
            .gap_4()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .child(div().text_2xl().font_weight(FontWeight::BOLD).text_color(p.text).child("PocketLaunch"))
                    .child(div().text_sm().text_color(p.muted).child(match &self.status {
                        Some(s) => format!("Generated {}", s.generated_at),
                        None if self.loading => "Loading status…".to_string(),
                        None => "No data loaded".to_string(),
                    })),
            )
            .child(
                div()
                    .id("btn-refresh")
                    .cursor_pointer()
                    .flex_shrink_0()
                    .px_4()
                    .py_2()
                    .rounded_md()
                    .bg(p.accent)
                    .text_color(p.accent_text)
                    .text_sm()
                    .font_weight(FontWeight::SEMIBOLD)
                    .hover(|s| s.bg(rgb(0x1d4ed8)))
                    .on_click(cx.listener(|this, _ev, _w, cx| {
                        this.record("Manual refresh");
                        this.refresh(cx);
                    }))
                    .child(if self.loading { "⟳ Refreshing…" } else { "⟳ Refresh" }),
            );

        let kpis = div()
            .flex()
            .flex_row()
            .gap_3()
            .child(kpi("kpi-operational", "Operational", summary.map(|s| s.operational), "operational"))
            .child(kpi("kpi-degraded", "Degraded", summary.map(|s| s.degraded), "degraded"))
            .child(kpi("kpi-maintenance", "Maintenance", summary.map(|s| s.maintenance), "maintenance"));

        let mut chips = div().flex().flex_row().flex_wrap().gap_2();
        for region in REGIONS {
            let active = self.filter == region;
            let id = format!("filter-region-{}", region.to_lowercase());
            chips = chips.child(
                div()
                    .id(ElementId::Name(id.into()))
                    .cursor_pointer()
                    .px_3()
                    .py_1()
                    .rounded_full()
                    .text_sm()
                    .border_1()
                    .border_color(if active { p.accent } else { p.border_strong })
                    .bg(if active { p.accent } else { p.surface })
                    .text_color(if active { p.accent_text } else { p.text })
                    .on_click(cx.listener(move |this, _ev, _w, cx| {
                        if this.filter != region {
                            this.filter = region.to_string();
                            this.record(format!("Filter set to {region}"));
                            cx.notify();
                        }
                    }))
                    .child(region),
            );
        }

        let all: &[ServiceItem] = self.status.as_ref().map(|s| s.items.as_slice()).unwrap_or(&[]);
        let items: Vec<&ServiceItem> =
            all.iter().filter(|i| self.filter == "All" || i.region == self.filter).collect();
        let shown = items.len();
        let compact = self.compact();

        let rows = items.into_iter().map(|item| {
            let (pill_bg, pill_fg) = state_colors(&item.state, dark);
            let row = div()
                .id(ElementId::Name(format!("service-row-{}", item.id).into()))
                .flex()
                .flex_row()
                .items_center()
                .justify_between()
                .gap_3()
                .px_4()
                .rounded_lg()
                .bg(p.surface)
                .border_1()
                .border_color(p.border);
            let row = if compact { row.py_1() } else { row.py_4() };
            row.child(
                div()
                    .flex()
                    .flex_col()
                    .gap_1()
                    .flex_1()
                    .min_w(px(0.))
                    .child(
                        div().flex().flex_row().flex_wrap().items_center().gap_2()
                            .child(div().text_base().font_weight(FontWeight::SEMIBOLD).text_color(p.text).child(item.service.clone()))
                            .child(
                                div().px_2().rounded_md().text_xs().bg(p.chip).border_1().border_color(p.border)
                                    .text_color(p.muted).child(item.region.clone()),
                            ),
                    )
                    .child(div().text_xs().text_color(p.muted).child(format!("Updated {}", item.updated_at))),
            )
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .gap_4()
                    .flex_shrink_0()
                    .child(div().text_sm().text_color(p.text).child(format!("{} ms", item.latency_ms)))
                    .child(div().text_sm().text_color(p.text).child(format!("{:.2}%", item.uptime_pct)))
                    .child(
                        div().px_2().py_0p5().rounded_full().text_xs().font_weight(FontWeight::SEMIBOLD)
                            .bg(pill_bg).text_color(pill_fg).child(item.state.clone()),
                    ),
            )
        });

        let mut list = div()
            .id("service-list")
            .flex()
            .flex_col()
            .flex_1()
            .gap_2()
            .overflow_y_scroll()
            .children(rows);
        if shown == 0 {
            list = list.child(
                div().p_4().text_sm().text_color(p.muted).child(if self.loading {
                    "Loading services…"
                } else {
                    "No services match this filter."
                }),
            );
        }

        let mut col = div().flex().flex_col().size_full().gap_4().child(header);
        if let Some(err) = &self.error {
            col = col.child(
                div().p_3().rounded_md().text_sm().bg(rgb(0xfee2e2)).text_color(rgb(0x991b1b))
                    .child(format!("Failed to load status: {err}")),
            );
        }
        col.child(kpis)
            .child(chips)
            .child(div().text_xs().text_color(p.muted).child(format!("Showing {} of {} services", shown, all.len())))
            .child(list)
    }

    // ----- Activity -----
    fn render_activity(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let p = palette(self.dark());
        let entries = self.log.iter().rev().map(|e| {
            div().px_3().py_2().border_b_1().border_color(p.border).text_sm().text_color(p.text).child(e.clone())
        });
        let mut log = div()
            .id("activity-log")
            .flex()
            .flex_col()
            .flex_1()
            .overflow_y_scroll()
            .rounded_lg()
            .bg(p.surface)
            .border_1()
            .border_color(p.border)
            .children(entries);
        if self.log.is_empty() {
            log = log.child(div().p_3().text_sm().text_color(p.muted).child("No actions recorded yet."));
        }
        div()
            .flex()
            .flex_col()
            .size_full()
            .gap_4()
            .child(div().text_2xl().font_weight(FontWeight::BOLD).text_color(p.text).child("Activity"))
            .child(
                div()
                    .flex()
                    .flex_row()
                    .items_center()
                    .justify_between()
                    .gap_4()
                    .p_4()
                    .rounded_lg()
                    .bg(p.surface)
                    .border_1()
                    .border_color(p.border)
                    .child(
                        div().flex().flex_col().gap_1()
                            .child(div().text_sm().text_color(p.muted).child("Ping checks"))
                            .child(div().id("ping-count").text_2xl().font_weight(FontWeight::BOLD).text_color(p.text)
                                .child(self.ping_count.to_string())),
                    )
                    .child(
                        div()
                            .id("btn-ping-check")
                            .cursor_pointer()
                            .px_4()
                            .py_2()
                            .rounded_md()
                            .bg(p.accent)
                            .text_color(p.accent_text)
                            .text_sm()
                            .font_weight(FontWeight::SEMIBOLD)
                            .hover(|s| s.bg(rgb(0x1d4ed8)))
                            .on_click(cx.listener(|this, _ev, _w, cx| {
                                this.ping_count += 1;
                                let n = this.ping_count;
                                this.record(format!("Ping check #{n}"));
                                cx.notify();
                            }))
                            .child("Ping Check"),
                    ),
            )
            .child(div().text_sm().font_weight(FontWeight::SEMIBOLD).text_color(p.muted).child("Session log"))
            .child(log)
    }

    // ----- Settings -----
    fn render_settings(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let p = palette(self.dark());
        let card = || div().flex().flex_col().rounded_lg().bg(p.surface).border_1().border_color(p.border);
        let row = |title: &'static str, desc: String| {
            div().flex().flex_row().items_center().justify_between().gap_4().p_4().border_b_1().border_color(p.border)
                .child(
                    div().flex().flex_col().gap_1().flex_1()
                        .child(div().text_base().font_weight(FontWeight::SEMIBOLD).text_color(p.text).child(title))
                        .child(div().text_sm().text_color(p.muted).child(desc)),
                )
        };
        let info = |label: &'static str, id: &'static str, value: String| {
            div().flex().flex_row().items_center().justify_between().gap_4().p_4().border_b_1().border_color(p.border)
                .child(div().text_sm().text_color(p.muted).child(label))
                .child(div().id(id).text_sm().font_weight(FontWeight::SEMIBOLD).text_color(p.text).child(value))
        };
        let dark = self.dark();
        let compact = self.compact();
        let season = self
            .status
            .as_ref()
            .map(|s| s.season_id.clone())
            .unwrap_or_else(|| if self.loading { "Loading…".into() } else { "Unavailable".into() });
        let generated = self.status.as_ref().map(|s| s.generated_at.clone()).unwrap_or_else(|| "—".into());

        div()
            .id("settings-scroll")
            .flex()
            .flex_col()
            .size_full()
            .gap_4()
            .overflow_y_scroll()
            .child(div().text_2xl().font_weight(FontWeight::BOLD).text_color(p.text).child("Settings"))
            .child(
                card()
                    .child(row("Dark mode", format!("Current theme: {}", if dark { "Dark" } else { "Light" })).child(
                        div().id("toggle-theme").cursor_pointer()
                            .on_click(cx.listener(|this, _ev, _w, cx| {
                                this.settings.theme = if this.dark() { "light".into() } else { "dark".into() };
                                save_settings(&this.settings);
                                let t = this.settings.theme.clone();
                                this.record(format!("Theme set to {t}"));
                                cx.notify();
                            }))
                            .child(switch(dark, p)),
                    ))
                    .child(row("Compact density", format!("Rows: {}", if compact { "Compact" } else { "Comfortable" })).child(
                        div().id("toggle-density").cursor_pointer()
                            .on_click(cx.listener(|this, _ev, _w, cx| {
                                this.settings.density = if this.compact() { "comfortable".into() } else { "compact".into() };
                                save_settings(&this.settings);
                                let d = this.settings.density.clone();
                                this.record(format!("Density set to {d}"));
                                cx.notify();
                            }))
                            .child(switch(compact, p)),
                    ))
                    .child(row("Default region", "Applied on launch; click to cycle".into()).child(
                        div()
                            .id("select-default-region")
                            .cursor_pointer()
                            .flex_shrink_0()
                            .px_3()
                            .py_1()
                            .rounded_md()
                            .border_1()
                            .border_color(p.border_strong)
                            .bg(p.chip)
                            .text_sm()
                            .text_color(p.text)
                            .on_click(cx.listener(|this, _ev, _w, cx| {
                                let idx = REGIONS.iter().position(|r| *r == this.settings.default_region).unwrap_or(0);
                                let next = REGIONS[(idx + 1) % REGIONS.len()];
                                this.settings.default_region = next.into();
                                this.filter = next.into();
                                save_settings(&this.settings);
                                this.record(format!("Default region set to {next}"));
                                cx.notify();
                            }))
                            .child(format!("{}  ▾", self.settings.default_region)),
                    )),
            )
            .child(div().text_sm().font_weight(FontWeight::SEMIBOLD).text_color(p.muted).child("About / Build Info"))
            .child(
                card()
                    .child(info("AppBench Season", "about-season", season))
                    .child(info("Fixture URL", "about-fixture", self.base_url.clone()))
                    .child(info("Data generated", "about-generated", generated))
                    .child(info("App version", "about-version", env!("CARGO_PKG_VERSION").into())),
            )
    }
}

impl Render for PocketLaunchView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = palette(self.dark());
        let content = match self.tab {
            Tab::Overview => self.render_overview(cx).into_any_element(),
            Tab::Activity => self.render_activity(cx).into_any_element(),
            Tab::Settings => self.render_settings(cx).into_any_element(),
        };
        div()
            .id("app-root")
            .flex()
            .flex_row()
            .size_full()
            .bg(p.bg)
            .text_color(p.text)
            .child(self.render_sidebar(cx))
            .child(div().flex().flex_col().flex_1().h_full().p_6().child(content))
    }
}

fn open_main_window(cx: &mut App) {
    if cx.windows().len() >= MAX_WINDOWS {
        return;
    }
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(Bounds::centered(None, size(px(1000.), px(700.)), cx))),
        titlebar: Some(TitlebarOptions { title: Some("PocketLaunch".into()), ..Default::default() }),
        ..Default::default()
    };
    cx.open_window(options, |_window, cx| cx.new(|cx| PocketLaunchView::new(cx))).ok();
}

fn main() {
    // Kick off the status request before GPUI/Metal init so network overlaps window setup.
    let (tx, rx) = mpsc::channel();
    if let Ok(mut g) = PREFETCH.lock() {
        *g = Some(rx);
    }
    std::thread::spawn(move || {
        let _ = tx.send(fetch_status(&base_url(), &run_nonce()));
    });

    Application::new().run(|cx: &mut App| {
        cx.on_action(|_: &NewWindow, cx: &mut App| open_main_window(cx));
        cx.on_action(|_: &Quit, cx: &mut App| cx.quit());
        cx.bind_keys([KeyBinding::new("cmd-n", NewWindow, None), KeyBinding::new("cmd-q", Quit, None)]);
        cx.set_menus(vec![
            Menu { name: "PocketLaunch".into(), items: vec![MenuItem::action("Quit PocketLaunch", Quit)] },
            Menu { name: "File".into(), items: vec![MenuItem::action("New Window", NewWindow)] },
        ]);
        open_main_window(cx);
        cx.activate(true);
    });
}
