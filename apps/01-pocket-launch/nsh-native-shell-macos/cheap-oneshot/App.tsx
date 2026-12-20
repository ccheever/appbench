import { mount, signal, effect, View, Text } from "nsh";

function getBase(): string {
  try {
    const s = (globalThis as any).location?.search as string | undefined;
    if (s) {
      const p = new URLSearchParams(s);
      const v = p.get("fixtureBaseUrl") || p.get("fixtureBaseURL");
      if (v) return v;
    }
  } catch {}
  try {
    const e = (globalThis as any).process?.env?.APPBENCH_FIXTURE_BASE_URL;
    if (e) return e;
  } catch {}
  try {
    const g = (globalThis as any).APPBENCH_FIXTURE_BASE_URL;
    if (g) return g;
  } catch {}
  return "http://127.0.0.1:4747";
}
function getNonce(): string {
  try {
    const s = (globalThis as any).location?.search as string | undefined;
    if (s) {
      const p = new URLSearchParams(s);
      const v = p.get("runNonce") || p.get("nonce");
      if (v) return v;
    }
  } catch {}
  try {
    const e = (globalThis as any).process?.env?.APPBENCH_RUN_NONCE;
    if (e) return e;
  } catch {}
  return "local-nonce";
}
function load(k: string, fb: string): string {
  try {
    const v = (globalThis as any).localStorage?.getItem(k);
    if (v) return v;
  } catch {}
  return fb;
}
function save(k: string, v: string) {
  try { (globalThis as any).localStorage?.setItem(k, v); } catch {}
}

type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

const BASE = getBase();
const NONCE = getNonce();
const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

const tab = signal("overview");
const theme = signal(load("pl-theme", "light"));
const density = signal(load("pl-density", "comfortable"));
const defRegion = signal(load("pl-default-region", "All"));
const region = signal(load("pl-default-region", "All"));
const data = signal<Payload | null>(null);
const loading = signal(false);
const err = signal("");
const ping = signal(0);
const log = signal<string[]>([]);
let seq = 0;

function addLog(msg: string) {
  seq += 1;
  const ts = data()?.generatedAt ?? "";
  log.update((a) => [`#${seq} ${msg}${ts ? " @ " + ts : ""}`, ...a]);
}
async function fetchStatus(isRefresh = false) {
  loading.set(true);
  err.set("");
  try {
    const r = await fetch(`${BASE}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": NONCE } });
    const j = (await r.json()) as Payload;
    data.set(j);
    if (isRefresh) addLog("Manual refresh");
  } catch (e: any) {
    err.set("Failed to load status");
  }
  loading.set(false);
}
function setTab(t: string) {
  if (tab() !== t) { tab.set(t); addLog(`Tab -> ${t}`); }
}
function setRegion(r: string) {
  region.set(r);
  addLog(`Filter -> ${r}`);
}
function toggleTheme() {
  const n = theme() === "dark" ? "light" : "dark";
  theme.set(n); save("pl-theme", n);
  addLog(`Theme -> ${n}`);
}
function toggleDensity() {
  const n = density() === "compact" ? "comfortable" : "compact";
  density.set(n); save("pl-density", n);
  addLog(`Density -> ${n}`);
}
function pickDefault(r: string) {
  defRegion.set(r); save("pl-default-region", r);
  region.set(r);
  addLog(`Default region -> ${r}`);
}
function doPing() {
  ping.update((n) => n + 1);
  addLog(`Ping check #${ping() + 1}`);
}

function pillBg(s: string, dark: boolean): string {
  if (s === "operational") return dark ? "bg-green-900" : "bg-green-100";
  if (s === "degraded") return dark ? "bg-yellow-900" : "bg-yellow-100";
  return dark ? "bg-red-900" : "bg-red-100";
}
function pillTx(s: string, dark: boolean): string {
  if (s === "operational") return dark ? "text-green-100" : "text-green-900";
  if (s === "degraded") return dark ? "text-yellow-100" : "text-yellow-900";
  return dark ? "text-red-100" : "text-red-900";
}

function App() {
  effect(() => { fetchStatus(false); });
  const dark = () => theme() === "dark";
  const compact = () => density() === "compact";
  const items = (): Item[] => {
    const d = data();
    if (!d) return [];
    if (region() === "All") return d.items;
    return d.items.filter((i) => i.region === region());
  };
  const rootBg = () => (dark() ? "bg-black" : "bg-white");
  const fg = () => (dark() ? "text-white" : "text-black");
  const card = () => (dark() ? "bg-neutral-900" : "bg-neutral-100");
  const border = () => (dark() ? "border-neutral-700" : "border-neutral-300");
  const chipOn = () => (dark() ? "bg-white text-black" : "bg-black text-white");
  const chipOff = () => (dark() ? "bg-neutral-800 text-white" : "bg-neutral-200 text-black");

  return (
    <View testID="app-root" class={`flex-1 ${rootBg()} ${fg()} p-4 gap-3`}>
      <View class="flex-row items-center justify-between">
        <Text class={`text-xl font-bold ${fg()}`}>PocketLaunch</Text>
        <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>{data()?.generatedAt ?? ""}</Text>
      </View>
      <View class={`flex-row gap-2 p-1 rounded-lg ${card()}`}>
        <View onPress={() => setTab("overview")} role="button" testID="tab-overview" class={`flex-1 items-center p-3 rounded-md ${tab() === "overview" ? chipOn() : chipOff()}`}>
          <Text class={tab() === "overview" ? (dark() ? "text-black font-bold" : "text-white font-bold") : fg()}>Overview</Text>
        </View>
        <View onPress={() => setTab("activity")} role="button" testID="tab-activity" class={`flex-1 items-center p-3 rounded-md ${tab() === "activity" ? chipOn() : chipOff()}`}>
          <Text class={tab() === "activity" ? (dark() ? "text-black font-bold" : "text-white font-bold") : fg()}>Activity</Text>
        </View>
        <View onPress={() => setTab("settings")} role="button" testID="tab-settings" class={`flex-1 items-center p-3 rounded-md ${tab() === "settings" ? chipOn() : chipOff()}`}>
          <Text class={tab() === "settings" ? (dark() ? "text-black font-bold" : "text-white font-bold") : fg()}>Settings</Text>
        </View>
      </View>

      {tab() === "overview" && (
        <View class="flex-1 gap-3">
          <View class="flex-row gap-2">
            <View class={`flex-1 p-3 rounded-lg ${card()} border ${border()}`}>
              <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>Operational</Text>
              <Text testID="kpi-operational" class={`text-2xl font-bold ${fg()}`}>{String(data()?.summary.operational ?? 0)}</Text>
            </View>
            <View class={`flex-1 p-3 rounded-lg ${card()} border ${border()}`}>
              <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>Degraded</Text>
              <Text testID="kpi-degraded" class={`text-2xl font-bold ${fg()}`}>{String(data()?.summary.degraded ?? 0)}</Text>
            </View>
            <View class={`flex-1 p-3 rounded-lg ${card()} border ${border()}`}>
              <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>Maintenance</Text>
              <Text testID="kpi-maintenance" class={`text-2xl font-bold ${fg()}`}>{String(data()?.summary.maintenance ?? 0)}</Text>
            </View>
          </View>
          <View class="flex-row gap-2 flex-wrap">
            {REGIONS.map((r) => {
              const id = r === "All" ? "filter-region-all" : `filter-region-${r}`;
              const on = region() === r;
              return (
                <View key={r} onPress={() => setRegion(r)} role="button" testID={id} class={`p-3 rounded-full ${on ? chipOn() : chipOff()}`}>
                  <Text class={on ? (dark() ? "text-black" : "text-white") : fg()}>{r}</Text>
                </View>
              );
            })}
          </View>
          <View onPress={() => fetchStatus(true)} role="button" testID="btn-refresh" class={`items-center p-3 rounded-lg ${dark() ? "bg-white" : "bg-black"}`}>
            <Text class={dark() ? "text-black font-bold" : "text-white font-bold"}>{loading() ? "Loading..." : "Refresh"}</Text>
          </View>
          {err() !== "" && <Text class="text-red-500">{err()}</Text>}
          <View testID="service-list" class="flex-1 gap-2">
            {items().map((it) => (
              <View key={it.id} testID={`service-row-${it.id}`} class={`${compact() ? "p-2" : "p-4"} rounded-lg gap-1 ${card()} border ${border()}`}>
                <View class="flex-row items-center justify-between">
                  <Text class={`font-bold ${fg()}`}>{it.service}</Text>
                  <Text class={`text-xs px-2 p-1 rounded ${pillBg(it.state, dark())} ${pillTx(it.state, dark())}`}>{it.state}</Text>
                </View>
                <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>{it.region} · {it.updatedAt}</Text>
                <Text class={`text-sm ${fg()}`}>{`${it.latencyMs} ms · ${it.uptimePct}%`}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {tab() === "activity" && (
        <View class="flex-1 gap-3">
          <View class={`p-4 rounded-lg items-center ${card()} border ${border()}`}>
            <Text class={`text-sm ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>Ping checks</Text>
            <Text testID="ping-count" class={`text-3xl font-bold ${fg()}`}>{String(ping())}</Text>
            <View onPress={doPing} role="button" testID="btn-ping-check" class={`mt-2 p-3 rounded-lg ${dark() ? "bg-white" : "bg-black"}`}>
              <Text class={dark() ? "text-black font-bold" : "text-white font-bold"}>Ping Check</Text>
            </View>
          </View>
          <View testID="activity-log" class="flex-1 gap-2">
            {log().length === 0 && <Text class={dark() ? "text-neutral-300" : "text-neutral-600"}>No activity yet</Text>}
            {log().map((l, i) => (
              <View key={String(i)} testID={`activity-row-${i}`} class={`p-3 rounded-lg ${card()}`}>
                <Text class={fg()}>{l}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {tab() === "settings" && (
        <View class="flex-1 gap-3">
          <View class={`p-4 rounded-lg gap-2 ${card()} border ${border()}`}>
            <Text class={`font-bold ${fg()}`}>Theme: {theme()}</Text>
            <View onPress={toggleTheme} role="button" testID="toggle-theme" class={`items-center p-3 rounded-lg ${dark() ? "bg-white" : "bg-black"}`}>
              <Text class={dark() ? "text-black font-bold" : "text-white font-bold"}>Toggle {dark() ? "Light" : "Dark"}</Text>
            </View>
          </View>
          <View testID="select-default-region" class={`p-4 rounded-lg gap-2 ${card()} border ${border()}`}>
            <Text class={`font-bold ${fg()}`}>Default region: {defRegion()}</Text>
            <View class="flex-row gap-2 flex-wrap">
              {REGIONS.map((r) => (
                <View key={r} onPress={() => pickDefault(r)} role="button" testID={`select-region-${r}`} class={`p-3 rounded-full ${defRegion() === r ? chipOn() : chipOff()}`}>
                  <Text class={defRegion() === r ? (dark() ? "text-black" : "text-white") : fg()}>{r}</Text>
                </View>
              ))}
            </View>
          </View>
          <View class={`p-4 rounded-lg gap-2 ${card()} border ${border()}`}>
            <Text class={`font-bold ${fg()}`}>Density: {density()}</Text>
            <View onPress={toggleDensity} role="button" testID="toggle-density" class={`items-center p-3 rounded-lg ${dark() ? "bg-white" : "bg-black"}`}>
              <Text class={dark() ? "text-black font-bold" : "text-white font-bold"}>Toggle Density</Text>
            </View>
          </View>
          <View class={`p-4 rounded-lg gap-1 ${card()} border ${border()}`}>
            <Text class={`font-bold ${fg()}`}>About / Build Info</Text>
            <Text class={fg()}>Season: </Text>
            <Text testID="about-season" class={fg()}>{data()?.seasonId ?? "—"}</Text>
            <Text testID="about-fixture" class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>{BASE}</Text>
            <Text class={`text-xs ${dark() ? "text-neutral-300" : "text-neutral-600"}`}>PocketLaunch 1.0.0 (build 1)</Text>
          </View>
        </View>
      )}
    </View>
  );
}

mount(App);
