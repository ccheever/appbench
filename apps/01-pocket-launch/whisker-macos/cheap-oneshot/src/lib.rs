use whisker::css::{AlignItems, Color, Display, FlexDirection, FontWeight, JustifyContent};
use whisker::prelude::*;
use whisker::runtime::view::Element;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct Summary { operational: i32, degraded: i32, maintenance: i32 }
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct ServiceItem {
    id: String, service: String, region: String, state: String,
    #[serde(rename="latencyMs")] latency_ms: f64,
    #[serde(rename="uptimePct")] uptime_pct: f64,
    #[serde(rename="updatedAt")] updated_at: String,
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
struct StatusResponse {
    #[serde(rename="generatedAt")] generated_at: String,
    #[serde(rename="seasonId")] season_id: String,
    summary: Summary, items: Vec<ServiceItem>,
}

#[whisker::main]
fn app() -> Element { render! { Root } }

fn default_base() -> String { "http://127.0.0.1:4747".to_string() }

#[cfg(target_arch="wasm32")]
fn query_param(search: &str, key: &str) -> Option<String> {
    for part in search.trim_start_matches('?').split('&') {
        let mut kv = part.splitn(2,'=');
        if kv.next().unwrap_or("")==key {
            let v = kv.next().unwrap_or("");
            if v.is_empty() { return None; }
            return Some(js_sys::decode_uri_component(v).ok()?.as_string()?);
        }
    }
    None
}
#[cfg(target_arch="wasm32")]
fn current_base_nonce() -> (String,String) {
    let mut base = default_base(); let mut nonce = "dev-local".to_string();
    if let Some(w)=web_sys::window() {
        if let Ok(s)=w.location().search() {
            if let Some(b)=query_param(&s,"fixtureBaseUrl") { base=b; }
            if let Some(n)=query_param(&s,"runNonce") { nonce=n; }
        }
    }
    (base,nonce)
}
#[cfg(target_arch="wasm32")]
fn load_persisted()->(bool,String,bool){
    let mut dark=false; let mut region="All".to_string(); let mut compact=false;
    if let Some(w)=web_sys::window(){ if let Ok(Some(ls))=w.local_storage(){
        if let Ok(Some(t))=ls.get_item("pl-theme"){ dark=t=="dark"; }
        if let Ok(Some(r))=ls.get_item("pl-region"){ if !r.is_empty(){region=r;} }
        if let Ok(Some(d))=ls.get_item("pl-density"){ compact=d=="compact"; }
    }}
    (dark,region,compact)
}
#[cfg(target_arch="wasm32")]
fn save_persisted(dark:bool,region:&str,compact:bool){
    if let Some(w)=web_sys::window(){ if let Ok(Some(ls))=w.local_storage(){
        let _=ls.set_item("pl-theme",if dark{"dark"}else{"light"});
        let _=ls.set_item("pl-region",region);
        let _=ls.set_item("pl-density",if compact{"compact"}else{"comfortable"});
    }}
}
#[cfg(not(target_arch="wasm32"))]
fn settings_path()->std::path::PathBuf{
    if let Ok(h)=std::env::var("HOME"){ std::path::PathBuf::from(h).join(".pocketlaunch_settings.json") }
    else{ std::path::PathBuf::from(".pocketlaunch_settings.json") }
}
#[cfg(not(target_arch="wasm32"))]
fn load_persisted()->(bool,String,bool){
    if let Ok(s)=std::fs::read_to_string(settings_path()){
        if let Ok(v)=serde_json::from_str::<serde_json::Value>(&s){
            let dark=v.get("theme").and_then(|x|x.as_str()).map(|x|x=="dark").unwrap_or(false);
            let region=v.get("region").and_then(|x|x.as_str()).unwrap_or("All").to_string();
            let compact=v.get("density").and_then(|x|x.as_str()).map(|x|x=="compact").unwrap_or(false);
            return (dark,region,compact);
        }
    }
    (false,"All".to_string(),false)
}
#[cfg(not(target_arch="wasm32"))]
fn save_persisted(dark:bool,region:&str,compact:bool){
    let v=serde_json::json!({"theme":if dark{"dark"}else{"light"},"region":region,"density":if compact{"compact"}else{"comfortable"}});
    let _=std::fs::write(settings_path(),v.to_string());
}

fn pill_color(state:&str)->Color{
    match state{ "operational"=>Color::hex(0x16a34a), "degraded"=>Color::hex(0xd97706), _=>Color::hex(0x6b7280) }
}

fn push_log(logs: RwSignal<Vec<String>>, logn: RwSignal<i32>, msg: String) {
    let n = logn.get();
    logn.set(n+1);
    let mut l = logs.get();
    l.push(format!("{} {}", n+1, msg));
    logs.set(l);
}

fn fetch_status(st: RwSignal<Option<StatusResponse>>, ld: RwSignal<bool>, er: RwSignal<String>, bu: RwSignal<String>) {
    ld.set(true);
    #[cfg(target_arch="wasm32")]
    {
        let (b,n)=current_base_nonce();
        bu.set(b.clone());
        wasm_bindgen_futures::spawn_local(async move{
            let url=format!("{}/api/v1/pocket/status",b);
            let mut ok=false;
            if let Ok(headers)=web_sys::Headers::new(){
                if headers.set("X-AppBench-Run-Nonce",&n).is_ok(){
                    let mut init=web_sys::RequestInit::new();
                    init.method("GET"); init.mode(web_sys::RequestMode::Cors); init.headers(&headers);
                    if let Ok(req)=web_sys::Request::new_with_str_and_init(&url,&init){
                        if let Some(win)=web_sys::window(){
                            if let Ok(p)=wasm_bindgen_futures::JsFuture::from(win.fetch_with_request(&req)).await{
                                let resp:web_sys::Response=p.into();
                                if let Ok(t)=resp.text(){ if let Ok(j)=wasm_bindgen_futures::JsFuture::from(t).await{
                                    let s=j.as_string().unwrap_or_default();
                                    if let Ok(parsed)=serde_json::from_str::<StatusResponse>(&s){ st.set(Some(parsed)); er.set(String::new()); ok=true; }
                                }}
                            }
                        }
                    }
                }
            }
            if !ok{ er.set("fetch error".to_string()); }
            ld.set(false);
        });
    }
    #[cfg(not(target_arch="wasm32"))]
    {
        let ub=std::env::var("APPBENCH_FIXTURE_BASE_URL").unwrap_or_else(|_|default_base());
        let nonce=std::env::var("APPBENCH_RUN_NONCE").unwrap_or_else(|_|"dev-local".into());
        bu.set(ub.clone());
        std::thread::spawn(move||{
            let url=format!("{}/api/v1/pocket/status",ub);
            let body=ureq::get(&url).set("X-AppBench-Run-Nonce",&nonce).call().ok().and_then(|r|r.into_string().ok()).unwrap_or_default();
            if let Ok(p)=serde_json::from_str::<StatusResponse>(&body){ st.set(Some(p)); er.set(String::new()); }
            else if body.is_empty(){ er.set("fetch error".to_string()); }
            ld.set(false);
        });
    }
}

#[component]
fn root()->Element{
    let (id,ir,ic)=load_persisted();
    let dark=signal(id); let compact=signal(ic); let region=signal(ir);
    let tab=signal("overview".to_string());
    let status:RwSignal<Option<StatusResponse>>=signal(None);
    let loading=signal(true);
    let ping=signal(0);
    let logs:RwSignal<Vec<String>>=signal(vec!["app launched".to_string()]);
    let logn=signal(0);
    let base_url=signal(default_base());
    let err: RwSignal<String>=signal(String::new());
    {
        let st=status; let ld=loading; let er=err; let bu=base_url;
        on_mount(move||{ fetch_status(st,ld,er,bu); });
    }
    let is_dark=dark.get(); let is_compact=compact.get();
    let bgc=if is_dark{Color::hex(0x0f172a)}else{Color::hex(0xf8fafc)};
    let fgc=if is_dark{Color::hex(0xf1f5f9)}else{Color::hex(0x0f172a)};
    let cardc=if is_dark{Color::hex(0x1e293b)}else{Color::hex(0xffffff)};
    let subc=if is_dark{Color::hex(0xcbd5e1)}else{Color::hex(0x475569)};
    let op_c=status.get().map(|s|s.summary.operational).unwrap_or(0);
    let dg_c=status.get().map(|s|s.summary.degraded).unwrap_or(0);
    let mt_c=status.get().map(|s|s.summary.maintenance).unwrap_or(0);
    let season=status.get().map(|s|s.season_id).unwrap_or_else(||"—".to_string());
    let gen_at=status.get().map(|s|s.generated_at).unwrap_or_default();
    let ping_v=ping.get(); let base_v=base_url.get();
    let is_loading=loading.get();
    let theme_label=if is_dark{"Theme: Dark"}else{"Theme: Light"}.to_string();
    let dens_label=if is_compact{"Density: Compact"}else{"Density: Comfortable"}.to_string();
    let refresh_label=if is_loading{"Loading..."}else{"Refresh"}.to_string();
    render!{
        View(style: css!(flex_grow: 1.0, display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(16), gap: px(10), background_color: bgc), accessibility: Accessibility::new().identifier("app-root")) {
            Text(value: "PocketLaunch", style: css!(color: fgc, font_size: px(24), font_weight: FontWeight::Bold))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: cardc), accessibility: Accessibility::new().identifier("tab-overview"), on_tap: move|_|{ tab.set("overview".to_string()); push_log(logs,logn,"tab -> overview".to_string()); }) {
                    Text(value: "Overview", style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: cardc), accessibility: Accessibility::new().identifier("tab-activity"), on_tap: move|_|{ tab.set("activity".to_string()); push_log(logs,logn,"tab -> activity".to_string()); }) {
                    Text(value: "Activity", style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: cardc), accessibility: Accessibility::new().identifier("tab-settings"), on_tap: move|_|{ tab.set("settings".to_string()); push_log(logs,logn,"tab -> settings".to_string()); }) {
                    Text(value: "Settings", style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                }
            }
            Show(when: move||tab.get()=="overview") {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: cardc)) {
                        Text(value: "Operational", style: css!(color: subc, font_size: px(12)))
                        Text(value: format!("{}",op_c), accessibility: Accessibility::new().identifier("kpi-operational"), style: css!(color: fgc, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: cardc)) {
                        Text(value: "Degraded", style: css!(color: subc, font_size: px(12)))
                        Text(value: format!("{}",dg_c), accessibility: Accessibility::new().identifier("kpi-degraded"), style: css!(color: fgc, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), background_color: cardc)) {
                        Text(value: "Maintenance", style: css!(color: subc, font_size: px(12)))
                        Text(value: format!("{}",mt_c), accessibility: Accessibility::new().identifier("kpi-maintenance"), style: css!(color: fgc, font_size: px(22), font_weight: FontWeight::Bold))
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(8))) {
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(16), background_color: cardc), accessibility: Accessibility::new().identifier("filter-region-all"), on_tap: move|_|{ region.set("All".to_string()); save_persisted(dark.get(),"All",compact.get()); push_log(logs,logn,"filter -> All".to_string()); }) {
                        Text(value: "All", style: css!(color: fgc, font_size: px(14)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(16), background_color: cardc), accessibility: Accessibility::new().identifier("filter-region-us-west-2"), on_tap: move|_|{ region.set("us-west-2".to_string()); save_persisted(dark.get(),"us-west-2",compact.get()); push_log(logs,logn,"filter -> us-west-2".to_string()); }) {
                        Text(value: "us-west-2", style: css!(color: fgc, font_size: px(14)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(16), background_color: cardc), accessibility: Accessibility::new().identifier("filter-region-us-east-1"), on_tap: move|_|{ region.set("us-east-1".to_string()); save_persisted(dark.get(),"us-east-1",compact.get()); push_log(logs,logn,"filter -> us-east-1".to_string()); }) {
                        Text(value: "us-east-1", style: css!(color: fgc, font_size: px(14)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(16), background_color: cardc), accessibility: Accessibility::new().identifier("filter-region-eu-central-1"), on_tap: move|_|{ region.set("eu-central-1".to_string()); save_persisted(dark.get(),"eu-central-1",compact.get()); push_log(logs,logn,"filter -> eu-central-1".to_string()); }) {
                        Text(value: "eu-central-1", style: css!(color: fgc, font_size: px(14)))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(16), background_color: cardc), accessibility: Accessibility::new().identifier("filter-region-ap-northeast-1"), on_tap: move|_|{ region.set("ap-northeast-1".to_string()); save_persisted(dark.get(),"ap-northeast-1",compact.get()); push_log(logs,logn,"filter -> ap-northeast-1".to_string()); }) {
                        Text(value: "ap-northeast-1", style: css!(color: fgc, font_size: px(14)))
                    }
                }
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: cardc, align_items: AlignItems::Center, justify_content: JustifyContent::SpaceBetween), accessibility: Accessibility::new().identifier("btn-refresh"), on_tap: move|_|{ push_log(logs,logn,"manual refresh".to_string()); fetch_status(status,loading,err,base_url); }) {
                    Text(value: refresh_label, style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                }
                SvcList(status: status, region: region, bgc: bgc, cardc: cardc, fgc: fgc, subc: subc)
                Text(value: format!("Updated: {}",gen_at), style: css!(color: subc, font_size: px(12)))
            }
            Show(when: move||tab.get()=="activity") {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(8), background_color: cardc)) {
                    Text(value: "Activity Log", style: css!(color: fgc, font_size: px(18), font_weight: FontWeight::Bold))
                    Text(value: format!("{}",ping_v), accessibility: Accessibility::new().identifier("ping-count"), style: css!(color: fgc, font_size: px(28), font_weight: FontWeight::Bold))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(18)), border_radius: px(10), background_color: bgc), accessibility: Accessibility::new().identifier("btn-ping-check"), on_tap: move|_|{ ping.set(ping.get()+1); push_log(logs,logn,format!("ping check {}",ping.get()+1)); }) {
                        Text(value: "Ping Check", style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    LogList(logs: logs, subc: subc)
                }
            }
            Show(when: move||tab.get()=="settings") {
                View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(14), border_radius: px(12), gap: px(10), background_color: cardc)) {
                    Text(value: "Settings", style: css!(color: fgc, font_size: px(18), font_weight: FontWeight::Bold))
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: bgc), accessibility: Accessibility::new().identifier("toggle-theme"), on_tap: move|_|{ dark.set(!dark.get()); save_persisted(dark.get(),&region.get(),compact.get()); push_log(logs,logn,format!("theme -> {}",if dark.get(){"dark"}else{"light"})); }) {
                        Text(value: theme_label, style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(16)), border_radius: px(10), background_color: bgc), accessibility: Accessibility::new().identifier("toggle-density"), on_tap: move|_|{ compact.set(!compact.get()); save_persisted(dark.get(),&region.get(),compact.get()); push_log(logs,logn,"density toggled".to_string()); }) {
                        Text(value: dens_label, style: css!(color: fgc, font_size: px(15), font_weight: FontWeight::Bold))
                    }
                    View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(6)), accessibility: Accessibility::new().identifier("select-default-region")) {
                        Text(value: "Default region", style: css!(color: fgc, font_size: px(14), font_weight: FontWeight::Bold))
                        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, gap: px(6))) {
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(8), background_color: bgc), on_tap: move|_|{ region.set("All".to_string()); save_persisted(dark.get(),"All",compact.get()); }) {
                                Text(value: "All", style: css!(color: fgc, font_size: px(13)))
                            }
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(8), background_color: bgc), on_tap: move|_|{ region.set("us-west-2".to_string()); save_persisted(dark.get(),"us-west-2",compact.get()); }) {
                                Text(value: "us-west-2", style: css!(color: fgc, font_size: px(13)))
                            }
                            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(12), px(14)), border_radius: px(8), background_color: bgc), on_tap: move|_|{ region.set("us-east-1".to_string()); save_persisted(dark.get(),"us-east-1",compact.get()); }) {
                                Text(value: "us-east-1", style: css!(color: fgc, font_size: px(13)))
                            }
                        }
                    }
                    Text(value: format!("Season: {}",season), accessibility: Accessibility::new().identifier("about-season"), style: css!(color: fgc, font_size: px(14)))
                    Text(value: format!("Fixture: {}",base_v), style: css!(color: subc, font_size: px(12)))
                    Text(value: format!("Generated: {}",gen_at), style: css!(color: subc, font_size: px(12)))
                }
            }
        }
    }
}

#[component]
fn svc_list(status: RwSignal<Option<StatusResponse>>, region: RwSignal<String>, bgc: Color, cardc: Color, fgc: Color, subc: Color)->Element{
    render!{
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(12), gap: px(8), background_color: cardc), accessibility: Accessibility::new().identifier("service-list")) {
            ForEach(each: move||{
                let r=region.get();
                status.get().map(|s|s.items).unwrap_or_default().into_iter().filter(|i|r=="All"||i.region==r).collect::<Vec<ServiceItem>>()
            }, key: |it:&ServiceItem| it.id.clone(), children: move|it: ReadSignal<ServiceItem>| {
                let s=it.get();
                render!{ SvcRow(svc: s, bgc: bgc, fgc: fgc, subc: subc) }
            })
        }
    }
}

#[component]
fn svc_row(svc: ServiceItem, bgc: Color, fgc: Color, subc: Color)->Element{
    let rid=format!("service-row-{}",svc.id);
    let nm=svc.service.clone(); let rg=svc.region.clone(); let stt=svc.state.clone();
    let lat=format!("{} ms",svc.latency_ms); let up=format!("{}%",svc.uptime_pct);
    let pc=pill_color(&stt);
    render!{
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, padding: px(12), border_radius: px(10), gap: px(4), background_color: bgc), accessibility: Accessibility::new().identifier(rid.clone())) {
            Text(value: nm.clone(), style: css!(color: fgc, font_size: px(16), font_weight: FontWeight::Bold))
            Text(value: rg.clone(), style: css!(color: subc, font_size: px(13)))
            View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Row, padding: (px(8), px(12)), border_radius: px(8), background_color: pc)) {
                Text(value: stt.clone(), style: css!(color: Color::hex(0xffffff), font_size: px(13), font_weight: FontWeight::Bold))
            }
            Text(value: lat.clone(), style: css!(color: fgc, font_size: px(13)))
            Text(value: up.clone(), style: css!(color: fgc, font_size: px(13)))
        }
    }
}

#[component]
fn log_list(logs: RwSignal<Vec<String>>, subc: Color)->Element{
    render!{
        View(style: css!(display: Display::Flex, flex_direction: FlexDirection::Column, gap: px(4))) {
            ForEach(each: move||logs.get(), key: |s:&String| s.clone(), children: move|e: ReadSignal<String>| {
                let t=e.get();
                render!{ Text(value: t.clone(), style: css!(color: subc, font_size: px(13))) }
            })
        }
    }
}
