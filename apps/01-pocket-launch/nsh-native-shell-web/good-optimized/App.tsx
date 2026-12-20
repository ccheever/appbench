import { mount, signal, View, Text } from "nsh";

type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type Status = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const g: any = globalThis as any;
const qs = (() => { try { return new URLSearchParams(g.location?.search || ""); } catch { return null; } })();
const BASE = (qs?.get("fixtureBaseUrl") || g.APPBENCH_FIXTURE_BASE_URL || "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = qs?.get("runNonce") || g.APPBENCH_RUN_NONCE || "";

const store = {
  get(k: string) { try { return g.localStorage?.getItem("pl." + k) ?? null; } catch { return null; } },
  set(k: string, v: string) { try { g.localStorage?.setItem("pl." + k, v); } catch {} },
};

const savedRegion = store.get("region");
const initRegion = savedRegion && REGIONS.includes(savedRegion) ? savedRegion : "All";

const tab = signal("overview");
const dark = signal(store.get("theme") === "dark");
const compact = signal(store.get("density") === "compact");
const defaultRegion = signal(initRegion);
const region = signal(initRegion);
const data = signal<Status | null>(null);
const loading = signal(false);
const error = signal("");
const pings = signal(0);
const log = signal<string[]>([]);

let seq = 0;
const addLog = (msg: string) => log.update((l) => [`#${++seq} ${msg}`, ...l].slice(0, 200));

async function load() {
  if (loading()) return;
  loading.set(true);
  error.set("");
  try {
    const r = await fetch(BASE + "/api/v1/pocket/status", { headers: { "X-AppBench-Run-Nonce": NONCE }, cache: "no-store" } as any);
    if (!r.ok) throw new Error("HTTP " + r.status);
    data.set(await r.json());
  } catch (e: any) {
    error.set("Failed to load status: " + (e?.message || "network error"));
  } finally {
    loading.set(false);
  }
}

const filtered = (): Item[] => {
  const d = data();
  if (!d) return [];
  const r = region();
  return r === "All" ? d.items : d.items.filter((i) => i.region === r);
};

// theme tokens
const bg = () => (dark() ? "bg-slate-950" : "bg-slate-50");
const card = () => (dark() ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200");
const fg = () => (dark() ? "text-slate-100" : "text-slate-900");
const muted = () => (dark() ? "text-slate-300" : "text-slate-600");
const chipOff = () => (dark() ? "bg-slate-800 border-slate-600" : "bg-white border-slate-300");

const PILL: Record<string, [string, string]> = {
  operational: ["bg-green-100", "text-green-900"],
  degraded: ["bg-amber-100", "text-amber-900"],
  maintenance: ["bg-blue-100", "text-blue-900"],
};

function go(t: string) {
  if (tab() === t) return;
  tab.set(t);
  addLog("Switched to " + t + " tab");
}

function pickRegion(r: string) {
  if (region() === r) return;
  region.set(r);
  addLog("Filter changed to " + r);
}

function Chip(p: { label: string; active: () => boolean; onPress: () => void; testID: string }) {
  return (
    <View testID={p.testID} role="button" onPress={p.onPress}
      class={`min-h-11 px-4 justify-center rounded-full border ${p.active() ? "bg-indigo-600 border-indigo-600" : chipOff()}`}>
      <Text class={`text-sm font-medium ${p.active() ? "text-white" : fg()}`}>{p.label}</Text>
    </View>
  );
}

function Kpi(p: { label: string; id: string; value: () => number | string; color: string }) {
  return (
    <View class={`flex-1 p-3 rounded-xl border gap-1 ${card()}`}>
      <Text class={`text-xs font-medium ${muted()}`}>{p.label}</Text>
      <Text testID={p.id} class={`text-2xl font-bold ${p.color}`}>{String(p.value())}</Text>
    </View>
  );
}

function Row(p: { item: Item }) {
  const it = p.item;
  const pill = PILL[it.state] || ["bg-slate-200", "text-slate-900"];
  return (
    <View testID={`service-row-${it.id}`} class={`rounded-xl border gap-2 ${card()} ${compact() ? "p-2" : "p-4"}`}>
      <View class="flex-row items-center justify-between gap-2 flex-wrap">
        <Text class={`text-base font-semibold flex-1 ${fg()}`}>{it.service}</Text>
        <View class={`px-2 py-1 rounded-full ${pill[0]}`}>
          <Text class={`text-xs font-semibold ${pill[1]}`}>{it.state}</Text>
        </View>
      </View>
      <View class="flex-row items-center gap-3 flex-wrap">
        <View class={`px-2 py-1 rounded-md ${dark() ? "bg-slate-800" : "bg-slate-100"}`}>
          <Text class={`text-xs ${fg()}`}>{it.region}</Text>
        </View>
        <Text class={`text-sm ${muted()}`}>{`${it.latencyMs} ms`}</Text>
        <Text class={`text-sm ${muted()}`}>{`${it.uptimePct}%`}</Text>
      </View>
      <Text class={`text-xs ${muted()}`}>{"Updated " + it.updatedAt}</Text>
    </View>
  );
}

function Overview() {
  const s = () => data()?.summary;
  return (
    <View class="flex-1 gap-3 p-4">
      <View class="flex-row items-center justify-between">
        <View>
          <Text class={`text-2xl font-bold ${fg()}`}>PocketLaunch</Text>
          <Text class={`text-xs ${muted()}`}>{data() ? "Generated " + data()!.generatedAt : loading() ? "Loading…" : ""}</Text>
        </View>
        <View testID="btn-refresh" role="button" onPress={() => { addLog("Manual refresh"); load(); }}
          class="min-h-11 px-4 justify-center rounded-lg bg-indigo-600">
          <Text class="text-white font-semibold">{loading() ? "Refreshing…" : "Refresh"}</Text>
        </View>
      </View>
      <View class="flex-row gap-2">
        <Kpi label="Operational" id="kpi-operational" value={() => s()?.operational ?? "–"} color={dark() ? "text-green-400" : "text-green-700"} />
        <Kpi label="Degraded" id="kpi-degraded" value={() => s()?.degraded ?? "–"} color={dark() ? "text-amber-400" : "text-amber-700"} />
        <Kpi label="Maintenance" id="kpi-maintenance" value={() => s()?.maintenance ?? "–"} color={dark() ? "text-blue-400" : "text-blue-700"} />
      </View>
      <View class="flex-row flex-wrap gap-2">
        {REGIONS.map((r) => (
          <Chip label={r} testID={`filter-region-${r === "All" ? "all" : r}`} active={() => region() === r} onPress={() => pickRegion(r)} />
        ))}
      </View>
      {error() ? <Text class={dark() ? "text-red-300" : "text-red-700"}>{error()}</Text> : null}
      <View testID="service-list" role="list" class="flex-1 min-h-0 overflow-y-auto">
        <View class={compact() ? "gap-1 pb-4" : "gap-3 pb-4"}>
          {filtered().map((it) => <Row item={it} />)}
          {data() && filtered().length === 0 ? <Text class={muted()}>No services in this region.</Text> : null}
        </View>
      </View>
    </View>
  );
}

function Activity() {
  return (
    <View class="flex-1 gap-3 p-4">
      <Text class={`text-2xl font-bold ${fg()}`}>Activity</Text>
      <View class={`flex-row items-center justify-between p-4 rounded-xl border ${card()}`}>
        <View class="gap-1">
          <Text class={`text-sm ${muted()}`}>Ping checks</Text>
          <Text testID="ping-count" class={`text-3xl font-bold ${fg()}`}>{String(pings())}</Text>
        </View>
        <View testID="btn-ping-check" role="button"
          onPress={() => { pings.update((n) => n + 1); addLog("Ping check #" + pings()); }}
          class="min-h-11 px-5 justify-center rounded-lg bg-indigo-600">
          <Text class="text-white font-semibold">Ping Check</Text>
        </View>
      </View>
      <View class="flex-1 min-h-0 overflow-y-auto">
        <View class="gap-2 pb-4">
          {log().length === 0 ? <Text class={muted()}>No activity yet.</Text> : null}
          {log().map((e) => (
            <View class={`p-3 rounded-lg border ${card()}`}><Text class={`text-sm ${fg()}`}>{e}</Text></View>
          ))}
        </View>
      </View>
    </View>
  );
}

function SettingRow(p: { label: string; value: () => string; testID: string; role: string; onPress: () => void }) {
  return (
    <View class={`flex-row items-center justify-between p-4 rounded-xl border ${card()}`}>
      <Text class={`text-base ${fg()}`}>{p.label}</Text>
      <View testID={p.testID} role={p.role} onPress={p.onPress}
        class={`min-h-11 min-w-24 px-4 justify-center items-center rounded-lg border ${chipOff()}`}>
        <Text class={`font-semibold ${fg()}`}>{p.value()}</Text>
      </View>
    </View>
  );
}

function Settings() {
  return (
    <View class="flex-1 min-h-0 overflow-y-auto">
      <View class="gap-3 p-4">
        <Text class={`text-2xl font-bold ${fg()}`}>Settings</Text>
        <SettingRow label="Theme" testID="toggle-theme" role="switch" value={() => (dark() ? "Dark" : "Light")}
          onPress={() => { const d = !dark(); dark.set(d); store.set("theme", d ? "dark" : "light"); addLog("Theme set to " + (d ? "dark" : "light")); }} />
        <SettingRow label="Density" testID="toggle-density" role="switch" value={() => (compact() ? "Compact" : "Comfortable")}
          onPress={() => { const c = !compact(); compact.set(c); store.set("density", c ? "compact" : "comfortable"); addLog("Density set to " + (c ? "compact" : "comfortable")); }} />
        <View testID="select-default-region" class={`p-4 rounded-xl border gap-3 ${card()}`}>
          <Text class={`text-base ${fg()}`}>Default region</Text>
          <View class="flex-row flex-wrap gap-2">
            {REGIONS.map((r) => (
              <Chip label={r} testID={`default-region-${r === "All" ? "all" : r}`} active={() => defaultRegion() === r}
                onPress={() => { defaultRegion.set(r); store.set("region", r); region.set(r); addLog("Default region set to " + r); }} />
            ))}
          </View>
        </View>
        <View class={`p-4 rounded-xl border gap-2 ${card()}`}>
          <Text class={`text-base font-semibold ${fg()}`}>About / Build Info</Text>
          <View class="flex-row justify-between gap-2 flex-wrap">
            <Text class={`text-sm ${muted()}`}>AppBench Season</Text>
            <Text testID="about-season" class={`text-sm font-semibold ${fg()}`}>{data()?.seasonId ?? (loading() ? "Loading…" : "Unavailable")}</Text>
          </View>
          <View class="flex-row justify-between gap-2 flex-wrap">
            <Text class={`text-sm ${muted()}`}>Fixture URL</Text>
            <Text class={`text-sm ${fg()}`}>{BASE}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const TABS: [string, string][] = [["overview", "Overview"], ["activity", "Activity"], ["settings", "Settings"]];

function App() {
  return (
    <View testID="app-root" class={`flex-1 ${bg()}`}>
      <View class="flex-1 min-h-0">
        {tab() === "overview" ? <Overview /> : tab() === "activity" ? <Activity /> : <Settings />}
      </View>
      <View role="tablist" class={`flex-row border-t ${card()}`}>
        {TABS.map(([id, label]) => (
          <View testID={`tab-${id}`} role="tab" onPress={() => go(id)} class="flex-1 min-h-12 items-center justify-center">
            <Text class={`text-sm font-semibold ${tab() === id ? (dark() ? "text-indigo-300" : "text-indigo-700") : muted()}`}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

load();
mount(App);
