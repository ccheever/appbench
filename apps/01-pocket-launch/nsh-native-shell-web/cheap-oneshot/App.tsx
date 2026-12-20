import { mount, signal, View, Text } from "nsh";

function getBaseUrl(): string {
  try {
    const s: string = (globalThis as any).location?.search ?? "";
    if (s) {
      const p = new URLSearchParams(s);
      const v = p.get("fixtureBaseUrl") || p.get("fixture_base_url") || p.get("baseUrl");
      if (v) return v.replace(/\/$/, "");
    }
  } catch {}
  try {
    const v = (globalThis as any).APPBENCH_FIXTURE_BASE_URL;
    if (v) return String(v).replace(/\/$/, "");
  } catch {}
  return "http://127.0.0.1:4747";
}

function getNonce(): string {
  try {
    const s: string = (globalThis as any).location?.search ?? "";
    if (s) {
      const p = new URLSearchParams(s);
      const v = p.get("runNonce") || p.get("nonce");
      if (v) return v;
    }
  } catch {}
  try {
    const v = (globalThis as any).APPBENCH_RUN_NONCE;
    if (v) return String(v);
  } catch {}
  return "test-nonce";
}

function storeGet(k: string, fb: string): string {
  try {
    const v = (globalThis as any).localStorage?.getItem(k);
    if (v) return v;
  } catch {}
  return fb;
}
function storeSet(k: string, v: string) {
  try { (globalThis as any).localStorage?.setItem(k, v); } catch {}
}

type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type Status = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

const tab = signal("overview");
const theme = signal(storeGet("pl-theme", "light"));
const density = signal(storeGet("pl-density", "comfortable"));
const region = signal(storeGet("pl-region", "all"));
const status = signal<Status | null>(null);
const loading = signal(true);
const err = signal("");
const ping = signal(0);
const log = signal<string[]>([]);
let fetching = false;
let started = false;

function addLog(action: string) {
  const s = status();
  const ts = s ? s.generatedAt : "boot";
  const n = log().length + 1;
  log.set([...log(), `#${n} [${ts}] ${action}`]);
}

async function loadStatus(reason: string) {
  if (fetching) return;
  fetching = true;
  loading.set(true);
  err.set("");
  try {
    const base = getBaseUrl();
    const nonce = getNonce();
    const res = await fetch(`${base}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": nonce } });
    const json = (await res.json()) as Status;
    status.set(json);
    addLog(reason);
  } catch (e: any) {
    err.set("Failed to load status");
  } finally {
    loading.set(false);
    fetching = false;
  }
}

function setTab(t: string) {
  if (tab() === t) return;
  tab.set(t);
  addLog(`Switched to ${t} tab`);
}
function setRegion(r: string) {
  region.set(r);
  storeSet("pl-region", r);
  storeSet("pl-default-region", r);
  addLog(`Filter changed to ${r}`);
}
function toggleTheme() {
  const n = theme() === "dark" ? "light" : "dark";
  theme.set(n);
  storeSet("pl-theme", n);
  addLog(`Theme toggled to ${n}`);
}
function toggleDensity() {
  const n = density() === "compact" ? "comfortable" : "compact";
  density.set(n);
  storeSet("pl-density", n);
  addLog(`Density toggled to ${n}`);
}
function doPing() {
  ping.set(ping() + 1);
  addLog(`Ping check #${ping()}`);
}
function doRefresh() { loadStatus("Manual refresh"); }

function pillColor(st: string, dark: boolean): string {
  if (st === "operational") return dark ? "bg-[#052e16] text-[#86efac]" : "bg-[#dcfce7] text-[#14532d]";
  if (st === "degraded") return dark ? "bg-[#451a03] text-[#fdba74]" : "bg-[#ffedd5] text-[#7c2d12]";
  return dark ? "bg-[#1e1b4b] text-[#c7d2fe]" : "bg-[#e0e7ff] text-[#1e1b4b]";
}

function App() {
  const dark = () => theme() === "dark";
  const compact = () => density() === "compact";
  const s = () => status();
  const items = () => {
    const all = s()?.items ?? [];
    const r = region();
    if (r === "all") return all;
    return all.filter((i) => i.region === r);
  };
  const rootCls = () => dark() ? "flex-1 bg-[#0f172a]" : "flex-1 bg-[#f1f5f9]";
  const txt = () => dark() ? "text-[#f8fafc]" : "text-[#0f172a]";
  const sub = () => dark() ? "text-[#cbd5e1]" : "text-[#334155]";
  const card = () => dark() ? "bg-[#1e293b] rounded-lg" : "bg-white rounded-lg";
  const tabBtn = (active: boolean) => active
    ? "flex-1 items-center justify-center py-3 rounded-lg bg-[#0284c7]"
    : (dark() ? "flex-1 items-center justify-center py-3 rounded-lg bg-[#1e293b]" : "flex-1 items-center justify-center py-3 rounded-lg bg-white");
  const tabTxt = (active: boolean) => active ? "text-white font-bold" : txt();

  if (!started) { started = true; loadStatus("App launched"); }

  return (
    <View testID="app-root" class={rootCls()}>
      <View class={dark() ? "px-4 pt-4 pb-3 bg-[#020617]" : "px-4 pt-4 pb-3 bg-white"}>
        <Text class={dark() ? "text-xl font-bold text-white" : "text-xl font-bold text-[#0f172a]"}>PocketLaunch</Text>
        <Text class={dark() ? "text-xs text-[#94a3b8]" : "text-xs text-[#475569]"}>{s() ? `Updated ${s()!.generatedAt}` : "Loading status…"}</Text>
        <View class="flex-row gap-2 mt-3">
          <View onPress={() => setTab("overview")} role="button" testID="tab-overview" class={tabBtn(tab() === "overview")}>
            <Text class={tabTxt(tab() === "overview")}>Overview</Text>
          </View>
          <View onPress={() => setTab("activity")} role="button" testID="tab-activity" class={tabBtn(tab() === "activity")}>
            <Text class={tabTxt(tab() === "activity")}>Activity</Text>
          </View>
          <View onPress={() => setTab("settings")} role="button" testID="tab-settings" class={tabBtn(tab() === "settings")}>
            <Text class={tabTxt(tab() === "settings")}>Settings</Text>
          </View>
        </View>
      </View>

      {tab() === "overview" && (
        <View class="flex-1 px-4 py-3">
          <View class="flex-row gap-2">
            <View class={card() + " flex-1 p-3 items-center"}>
              <Text class={sub() + " text-xs"}>Operational</Text>
              <Text testID="kpi-operational" class={txt() + " text-2xl font-bold"}>{String(s()?.summary.operational ?? 0)}</Text>
            </View>
            <View class={card() + " flex-1 p-3 items-center"}>
              <Text class={sub() + " text-xs"}>Degraded</Text>
              <Text testID="kpi-degraded" class={txt() + " text-2xl font-bold"}>{String(s()?.summary.degraded ?? 0)}</Text>
            </View>
            <View class={card() + " flex-1 p-3 items-center"}>
              <Text class={sub() + " text-xs"}>Maintenance</Text>
              <Text testID="kpi-maintenance" class={txt() + " text-2xl font-bold"}>{String(s()?.summary.maintenance ?? 0)}</Text>
            </View>
          </View>

          <View class="flex-row gap-2 mt-3 flex-wrap">
            <View onPress={() => setRegion("all")} role="button" testID="filter-region-all" class={region() === "all" ? "px-4 py-3 rounded-full bg-[#0284c7]" : dark() ? "px-4 py-3 rounded-full bg-[#1e293b]" : "px-4 py-3 rounded-full bg-white"}>
              <Text class={region() === "all" ? "text-white font-bold" : txt()}>All</Text>
            </View>
            {REGIONS.map((r) => (
              <View onPress={() => setRegion(r)} role="button" testID={`filter-region-${r}`} class={region() === r ? "px-4 py-3 rounded-full bg-[#0284c7]" : dark() ? "px-4 py-3 rounded-full bg-[#1e293b]" : "px-4 py-3 rounded-full bg-white"}>
                <Text class={region() === r ? "text-white font-bold" : txt()}>{r}</Text>
              </View>
            ))}
          </View>

          <View class="flex-row items-center gap-2 mt-3">
            <View onPress={doRefresh} role="button" testID="btn-refresh" class="px-5 py-3 rounded-lg bg-[#0284c7] items-center justify-center">
              <Text class="text-white font-bold">Refresh</Text>
            </View>
            {loading() && <Text class={sub()}>Loading…</Text>}
            {err() !== "" && <Text class="text-[#ef4444]">{err()}</Text>}
          </View>

          <View testID="service-list" class="mt-3 gap-2">
            {items().map((it) => (
              <View testID={`service-row-${it.id}`} class={card() + (compact() ? " p-2" : " p-4")}>
                <View class="flex-row items-center justify-between">
                  <Text class={txt() + " font-bold"}>{it.service}</Text>
                  <Text class={pillColor(it.state, dark()) + " px-2 py-1 rounded-full text-xs font-bold"}>{it.state}</Text>
                </View>
                <View class="flex-row gap-2 mt-1">
                  <Text class={sub() + " text-xs"}>{it.region}</Text>
                  <Text class={sub() + " text-xs"}>{`${it.latencyMs} ms`}</Text>
                  <Text class={sub() + " text-xs"}>{`${it.uptimePct}%`}</Text>
                </View>
                <Text class={sub() + " text-xs mt-1"}>{it.updatedAt}</Text>
              </View>
            ))}
            {items().length === 0 && !loading() && <Text class={sub()}>No services in this region.</Text>}
          </View>
        </View>
      )}

      {tab() === "activity" && (
        <View class="flex-1 px-4 py-3 gap-3">
          <View class={card() + " p-4 items-center"}>
            <Text class={sub() + " text-xs"}>Ping checks</Text>
            <Text testID="ping-count" class={txt() + " text-3xl font-bold"}>{String(ping())}</Text>
            <View onPress={doPing} role="button" testID="btn-ping-check" class="mt-2 px-5 py-3 rounded-lg bg-[#0284c7]">
              <Text class="text-white font-bold">Ping Check</Text>
            </View>
          </View>
          <View class={card() + " p-4"}>
            <Text class={txt() + " font-bold mb-2"}>Interaction log</Text>
            {log().map((e) => (
              <Text class={sub() + " text-xs mb-1"}>{e}</Text>
            ))}
            {log().length === 0 && <Text class={sub() + " text-xs"}>No activity yet.</Text>}
          </View>
        </View>
      )}

      {tab() === "settings" && (
        <View class="flex-1 px-4 py-3 gap-3">
          <View class={card() + " p-4"}>
            <Text class={txt() + " font-bold"}>Theme: {theme()}</Text>
            <View onPress={toggleTheme} role="button" testID="toggle-theme" class="mt-2 px-5 py-3 rounded-lg bg-[#0284c7] items-center">
              <Text class="text-white font-bold">{dark() ? "Switch to Light" : "Switch to Dark"}</Text>
            </View>
          </View>
          <View testID="select-default-region" class={card() + " p-4"}>
            <Text class={txt() + " font-bold"}>Default region: {region()}</Text>
            <View class="flex-row flex-wrap gap-2 mt-2">
              {["all", ...REGIONS].map((r) => (
                <View onPress={() => setRegion(r)} role="button" testID={`option-region-${r}`} class={region() === r ? "px-4 py-3 rounded-lg bg-[#0284c7]" : dark() ? "px-4 py-3 rounded-lg bg-[#334155]" : "px-4 py-3 rounded-lg bg-[#e2e8f0]"}>
                  <Text class={region() === r ? "text-white font-bold" : txt()}>{r}</Text>
                </View>
              ))}
            </View>
          </View>
          <View class={card() + " p-4"}>
            <Text class={txt() + " font-bold"}>Density: {density()}</Text>
            <View onPress={toggleDensity} role="button" testID="toggle-density" class="mt-2 px-5 py-3 rounded-lg bg-[#0284c7] items-center">
              <Text class="text-white font-bold">{compact() ? "Switch to Comfortable" : "Switch to Compact"}</Text>
            </View>
          </View>
          <View class={card() + " p-4"}>
            <Text class={txt() + " font-bold"}>About / Build Info</Text>
            <Text class={sub() + " text-xs mt-1"}>AppBench Season</Text>
            <Text testID="about-season" class={txt()}>{s()?.seasonId ?? "unknown"}</Text>
            <Text class={sub() + " text-xs mt-2"}>{getBaseUrl()}</Text>
          </View>
        </View>
      )}
    </View>
  );
}

mount(App);
