import { mount, signal, effect, View, Text } from "nsh";

function fixtureBase(): string {
  try {
    const s: string = (globalThis as any).location?.search ?? "";
    if (s) {
      const q = new URLSearchParams(s.replace(/^\?/, ""));
      const f = q.get("fixtureBaseUrl") || q.get("fixture_base_url");
      if (f) return f;
    }
  } catch {}
  const env = (globalThis as any).APPBENCH_FIXTURE_BASE_URL ?? (globalThis as any).process?.env?.APPBENCH_FIXTURE_BASE_URL;
  if (env) return env;
  return "http://127.0.0.1:4747";
}
function runNonce(): string {
  try {
    const s: string = (globalThis as any).location?.search ?? "";
    if (s) {
      const q = new URLSearchParams(s.replace(/^\?/, ""));
      const n = q.get("runNonce") || q.get("run_nonce");
      if (n) return n;
    }
  } catch {}
  return (globalThis as any).APPBENCH_RUN_NONCE ?? (globalThis as any).process?.env?.APPBENCH_RUN_NONCE ?? "test-nonce";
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

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };

const tab = signal<string>(load("pl.tab", "overview"));
const theme = signal<string>(load("pl.theme", "light"));
const region = signal<string>(load("pl.region", "all"));
const density = signal<string>(load("pl.density", "comfortable"));
const summary = signal<any>({ operational: 0, degraded: 0, maintenance: 0 });
const items = signal<Item[]>([]);
const seasonId = signal<string>("—");
const generatedAt = signal<string>("");
const loading = signal<boolean>(true);
const err = signal<string>("");
const ping = signal<number>(0);
const log = signal<string[]>([]);

function addLog(m: string) {
  log.set([...log(), m]);
}

async function fetchStatus(tag: string) {
  loading.set(true);
  err.set("");
  try {
    const r = await fetch(`${fixtureBase()}/api/v1/pocket/status`, {
      headers: { "X-AppBench-Run-Nonce": runNonce() },
    });
    if (!r.ok) throw new Error("http " + r.status);
    const j: any = await r.json();
    summary.set(j.summary ?? { operational: 0, degraded: 0, maintenance: 0 });
    items.set(j.items ?? []);
    seasonId.set(j.seasonId ?? "—");
    generatedAt.set(j.generatedAt ?? "");
    if (tag) addLog(tag);
  } catch (e: any) {
    err.set("Failed to load status. Check fixture URL.");
  } finally {
    loading.set(false);
  }
}

function setTab(t: string) {
  if (tab() !== t) { tab.set(t); save("pl.tab", t); addLog(`Switched to ${t} tab`); }
}
function setRegion(r: string) {
  region.set(r); save("pl.region", r);
  addLog(r === "all" ? "Filter changed to All regions" : `Filter changed to ${r}`);
}
function toggleTheme() {
  const n = theme() === "light" ? "dark" : "light";
  theme.set(n); save("pl.theme", n);
  addLog(`Theme toggled to ${n}`);
}
function toggleDensity() {
  const n = density() === "compact" ? "comfortable" : "compact";
  density.set(n); save("pl.density", n);
  addLog(`Density toggled to ${n}`);
}
function doPing() {
  ping.update((n) => n + 1);
  addLog(`Ping check #${ping()} recorded`);
}

function pillBg(s: string, dark: boolean) {
  if (s === "operational") return dark ? "bg-green-900" : "bg-green-100";
  if (s === "degraded") return dark ? "bg-yellow-900" : "bg-yellow-100";
  return dark ? "bg-red-900" : "bg-red-100";
}
function pillTx(s: string, dark: boolean) {
  if (s === "operational") return dark ? "text-green-200" : "text-green-800";
  if (s === "degraded") return dark ? "text-yellow-200" : "text-yellow-800";
  return dark ? "text-red-200" : "text-red-800";
}

function App() {
  const dark = () => theme() === "dark";
  const compact = () => density() === "compact";
  const filtered = (): Item[] => region() === "all" ? items() : items().filter((i) => i.region === region());
  effect(() => { fetchStatus(""); });

  const bg = () => dark() ? "bg-black" : "bg-slate-100";
  const card = () => dark() ? "bg-neutral-900" : "bg-white";
  const tx = () => dark() ? "text-white" : "text-slate-900";
  const sub = () => dark() ? "text-neutral-300" : "text-slate-500";
  const bar = () => dark() ? "bg-neutral-900" : "bg-white";

  return (
    <View testID="app-root" class={`flex-1 ${bg()}`}>
      <View class={`px-4 pt-6 pb-3 ${bar()}`}>
        <Text class={`text-xl font-bold ${tx()}`}>PocketLaunch</Text>
        {generatedAt() ? <Text class={`text-xs ${sub()}`}>Updated {generatedAt()}</Text> : null}
      </View>

      {tab() === "overview" ? (
        <View testID="service-list" class="flex-1 px-4">
          <View class="flex-row gap-2 py-3">
            <View class={`px-4 py-2 rounded-lg ${card()}`}>
              <Text class={`text-xs ${sub()}`}>Operational</Text>
              <Text testID="kpi-operational" class={`text-lg font-bold ${tx()}`}>{String(summary().operational)}</Text>
            </View>
            <View class={`px-4 py-2 rounded-lg ${card()}`}>
              <Text class={`text-xs ${sub()}`}>Degraded</Text>
              <Text testID="kpi-degraded" class={`text-lg font-bold ${tx()}`}>{String(summary().degraded)}</Text>
            </View>
            <View class={`px-4 py-2 rounded-lg ${card()}`}>
              <Text class={`text-xs ${sub()}`}>Maintenance</Text>
              <Text testID="kpi-maintenance" class={`text-lg font-bold ${tx()}`}>{String(summary().maintenance)}</Text>
            </View>
          </View>

          <View class="flex-row flex-wrap gap-2 pb-2">
            <View onPress={() => setRegion("all")} role="button" testID="filter-region-all" class={`px-3 py-2 rounded-full ${region() === "all" ? "bg-blue-600" : card()}`}>
              <Text class={region() === "all" ? "text-white" : sub()}>All</Text>
            </View>
            {REGIONS.map((r) => (
              <View key={r} onPress={() => setRegion(r)} role="button" testID={r === "us-west-2" ? "filter-region-us-west-2" : `filter-region-${r}`} class={`px-3 py-2 rounded-full ${region() === r ? "bg-blue-600" : card()}`}>
                <Text class={region() === r ? "text-white" : sub()}>{r}</Text>
              </View>
            ))}
          </View>

          <View onPress={() => fetchStatus("Manual refresh triggered")} role="button" testID="btn-refresh" class="bg-blue-600 px-4 py-3 rounded-lg items-center my-2">
            <Text class="text-white font-semibold">{loading() ? "Loading…" : "Refresh"}</Text>
          </View>
          {err() ? <Text class="text-red-500 py-1">{err()}</Text> : null}

          <View class="gap-2 pb-24">
            {filtered().map((it) => (
              <View key={it.id} testID={`service-row-${it.id}`} class={`${card()} rounded-lg ${compact() ? "p-2" : "p-4"}`}>
                <View class="flex-row justify-between items-center">
                  <Text class={`font-semibold ${tx()}`}>{it.service}</Text>
                  <View class={`px-2 py-1 rounded-full ${pillBg(it.state, dark())}`}>
                    <Text class={`text-xs ${pillTx(it.state, dark())}`}>{it.state}</Text>
                  </View>
                </View>
                <View class="flex-row gap-2 pt-1">
                  <Text class={`text-xs ${sub()}`}>{it.region}</Text>
                  <Text class={`text-xs ${sub()}`}>{it.latencyMs} ms</Text>
                  <Text class={`text-xs ${sub()}`}>{it.uptimePct}%</Text>
                </View>
                <Text class={`text-xs ${sub()}`}>{it.updatedAt}</Text>
              </View>
            ))}
            {filtered().length === 0 && !loading() ? <Text class={sub()}>No services in this region.</Text> : null}
          </View>
        </View>
      ) : null}

      {tab() === "activity" ? (
        <View class="flex-1 px-4 py-3">
          <View onPress={doPing} role="button" testID="btn-ping-check" class="bg-blue-600 px-4 py-3 rounded-lg items-center">
            <Text class="text-white font-semibold">Ping Check</Text>
          </View>
          <View class={`mt-3 p-4 rounded-lg ${card()}`}>
            <Text class={sub()}>Checks</Text>
            <Text testID="ping-count" class={`text-2xl font-bold ${tx()}`}>{String(ping())}</Text>
          </View>
          <Text class={`mt-3 font-semibold ${tx()}`}>Activity Log</Text>
          <View class="gap-2 mt-2 pb-24">
            {log().length === 0 ? <Text class={sub()}>No activity yet.</Text> : null}
            {log().map((m, i) => (
              <View key={String(i)} class={`${card()} p-3 rounded-lg`}>
                <Text class={tx()}>{m}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {tab() === "settings" ? (
        <View class="flex-1 px-4 py-3">
          <View class={`${card()} p-4 rounded-lg`}>
            <Text class={`font-semibold ${tx()}`}>Theme: {theme()}</Text>
            <View onPress={toggleTheme} role="button" testID="toggle-theme" class="bg-blue-600 px-4 py-3 rounded-lg items-center mt-2">
              <Text class="text-white">Toggle Theme ({theme() === "light" ? "Dark" : "Light"})</Text>
            </View>
          </View>
          <View class={`${card()} p-4 rounded-lg mt-3`}>
            <Text class={`font-semibold ${tx()}`}>Default Region: {region()}</Text>
            <View testID="select-default-region" class="flex-row flex-wrap gap-2 mt-2">
              {(["all", ...REGIONS]).map((r) => (
                <View key={r} onPress={() => setRegion(r)} role="button" testID={`default-region-${r}`} class={`px-3 py-2 rounded-full ${region() === r ? "bg-blue-600" : (dark() ? "bg-neutral-800" : "bg-slate-200")}`}>
                  <Text class={region() === r ? "text-white" : sub()}>{r}</Text>
                </View>
              ))}
            </View>
          </View>
          <View class={`${card()} p-4 rounded-lg mt-3`}>
            <Text class={`font-semibold ${tx()}`}>Density: {density()}</Text>
            <View onPress={toggleDensity} role="button" testID="toggle-density" class="bg-blue-600 px-4 py-3 rounded-lg items-center mt-2">
              <Text class="text-white">Toggle Density</Text>
            </View>
          </View>
          <View class={`${card()} p-4 rounded-lg mt-3 mb-24`}>
            <Text class={`font-semibold ${tx()}`}>About / Build Info</Text>
            <Text class={sub()}>AppBench Season</Text>
            <Text testID="about-season" class={tx()}>{seasonId()}</Text>
            <Text class={sub()}>Fixture URL</Text>
            <Text class={tx()}>{fixtureBase()}</Text>
          </View>
        </View>
      ) : null}

      <View class={`flex-row justify-around py-3 px-2 ${bar()}`}>
        <View onPress={() => setTab("overview")} role="button" testID="tab-overview" class={`px-4 py-2 rounded-lg ${tab() === "overview" ? "bg-blue-600" : ""}`}>
          <Text class={tab() === "overview" ? "text-white font-semibold" : sub()}>Overview</Text>
        </View>
        <View onPress={() => setTab("activity")} role="button" testID="tab-activity" class={`px-4 py-2 rounded-lg ${tab() === "activity" ? "bg-blue-600" : ""}`}>
          <Text class={tab() === "activity" ? "text-white font-semibold" : sub()}>Activity</Text>
        </View>
        <View onPress={() => setTab("settings")} role="button" testID="tab-settings" class={`px-4 py-2 rounded-lg ${tab() === "settings" ? "bg-blue-600" : ""}`}>
          <Text class={tab() === "settings" ? "text-white font-semibold" : sub()}>Settings</Text>
        </View>
      </View>
    </View>
  );
}

mount(App);
