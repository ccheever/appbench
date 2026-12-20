import { mount, signal, View, Text } from "nsh";

type Item = { id: string; service: string; region: string; state: string; latencyMs: number; uptimePct: number; updatedAt: string };
type Status = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: Item[] };

const g: any = globalThis as any;
const qs = (k: string): string | null => {
  try { return new URLSearchParams(g.location?.search || "").get(k); } catch { return null; }
};
const env = (k: string): string | undefined => g[k] ?? g.process?.env?.[k] ?? g.nsh?.env?.[k];
const BASE = (qs("fixtureBaseUrl") || env("APPBENCH_FIXTURE_BASE_URL") || "http://127.0.0.1:4747").replace(/\/+$/, "");
const NONCE = qs("runNonce") || env("APPBENCH_RUN_NONCE") || "";

const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const store = {
  get(k: string): string | null { try { return g.localStorage?.getItem("pl." + k) ?? null; } catch { return null; } },
  set(k: string, v: string) { try { g.localStorage?.setItem("pl." + k, v); } catch {} },
};

const initRegion = (() => { const r = store.get("region"); return r && REGIONS.includes(r) ? r : "all"; })();
const theme = signal<"light" | "dark">(store.get("theme") === "dark" ? "dark" : "light");
const defaultRegion = signal(initRegion);
const region = signal(initRegion);
const compact = signal(store.get("density") === "compact");
const tab = signal("overview");
const data = signal<Status | null>(null);
const loading = signal(false);
const error = signal("");
const pings = signal(0);
const log = signal<string[]>([]);
let seq = 0;

const addLog = (msg: string) => log.update((l) => [`#${++seq}  ${msg}`, ...l].slice(0, 100));

async function load() {
  if (loading()) return;
  loading.set(true);
  error.set("");
  try {
    const res = await fetch(BASE + "/api/v1/pocket/status", { headers: { "X-AppBench-Run-Nonce": NONCE, Accept: "application/json" } });
    if (!res.ok) throw new Error("HTTP " + res.status);
    data.set(await res.json());
  } catch (e: any) {
    error.set("Failed to load status: " + (e?.message || String(e)));
  } finally {
    loading.set(false);
  }
}

const DARK = { bg: "bg-zinc-950", card: "bg-zinc-900 border border-zinc-800", fg: "text-zinc-50", muted: "text-zinc-300", chip: "bg-zinc-800", chipOn: "bg-blue-500", chipOnText: "text-white", bar: "bg-zinc-900 border-t border-zinc-800" };
const LIGHT = { bg: "bg-slate-100", card: "bg-white border border-slate-200", fg: "text-slate-900", muted: "text-slate-600", chip: "bg-slate-200", chipOn: "bg-blue-700", chipOnText: "text-white", bar: "bg-white border-t border-slate-200" };
const dark = () => theme() === "dark";
const C = () => (dark() ? DARK : LIGHT);

const PILL: Record<string, string[]> = {
  operational: ["bg-green-100 text-green-900", "bg-green-900 text-green-100"],
  degraded: ["bg-amber-100 text-amber-900", "bg-amber-900 text-amber-100"],
  maintenance: ["bg-blue-100 text-blue-900", "bg-blue-900 text-blue-100"],
};
const pill = (s: string) => (PILL[s] || PILL.maintenance)[dark() ? 1 : 0];

const filtered = () => {
  const items = data()?.items || [];
  const r = region();
  return r === "all" ? items : items.filter((i) => i.region === r);
};

function setTab(t: string) { if (tab() !== t) { tab.set(t); addLog("Switched tab → " + t); } }
function setRegion(r: string) { if (region() !== r) { region.set(r); addLog("Filter region → " + r); } }

function Chip(p: { id: string; label: string; on: () => boolean; press: () => void }) {
  return (
    <View testID={p.id} role="button" onPress={p.press}
      class={`px-4 py-2 rounded-full min-h-[36px] justify-center ${p.on() ? C().chipOn : C().chip}`}>
      <Text class={`text-sm font-medium ${p.on() ? C().chipOnText : C().fg}`}>{p.label}</Text>
    </View>
  );
}

function Kpi(p: { id: string; label: string; value: () => number | string; tone: () => string }) {
  return (
    <View class={`flex-1 p-4 rounded-xl gap-1 ${C().card}`}>
      <Text class={`text-xs font-semibold uppercase ${C().muted}`}>{p.label}</Text>
      <Text testID={p.id} class={`text-3xl font-bold ${p.tone()}`}>{String(p.value())}</Text>
    </View>
  );
}

function Row(p: { item: Item }) {
  const i = p.item;
  return (
    <View testID={`service-row-${i.id}`} class={`rounded-xl gap-2 ${compact() ? "px-3 py-2" : "px-4 py-4"} ${C().card}`}>
      <View class="flex-row items-center justify-between gap-2">
        <Text class={`text-base font-semibold flex-1 ${C().fg}`}>{i.service}</Text>
        <View class={`px-3 py-1 rounded-full ${pill(i.state)}`}>
          <Text class={`text-xs font-semibold ${pill(i.state)}`}>{i.state}</Text>
        </View>
      </View>
      <View class="flex-row items-center gap-3 flex-wrap">
        <View class={`px-2 py-1 rounded-md ${C().chip}`}><Text class={`text-xs ${C().fg}`}>{i.region}</Text></View>
        <Text class={`text-sm ${C().muted}`}>{`${i.latencyMs} ms`}</Text>
        <Text class={`text-sm ${C().muted}`}>{`${i.uptimePct}%`}</Text>
        <Text class={`text-xs ${C().muted}`}>{`Updated ${i.updatedAt}`}</Text>
      </View>
    </View>
  );
}

function Overview() {
  const s = () => data()?.summary;
  return (
    <View class="flex-1 gap-4 p-4">
      <View class="flex-row items-center justify-between">
        <View class="gap-1">
          <Text class={`text-2xl font-bold ${C().fg}`}>PocketLaunch</Text>
          <Text class={`text-xs ${C().muted}`}>{data() ? `Generated ${data()!.generatedAt}` : loading() ? "Loading status…" : ""}</Text>
        </View>
        <View testID="btn-refresh" role="button" onPress={() => { addLog("Manual refresh"); load(); }}
          class={`px-4 py-2 rounded-lg min-h-[40px] justify-center ${C().chipOn}`}>
          <Text class="text-sm font-semibold text-white">{loading() ? "Refreshing…" : "Refresh"}</Text>
        </View>
      </View>
      {error() ? <Text class="text-sm text-red-600">{error()}</Text> : null}
      <View class="flex-row gap-3">
        <Kpi id="kpi-operational" label="Operational" value={() => s()?.operational ?? "–"} tone={() => (dark() ? "text-green-300" : "text-green-800")} />
        <Kpi id="kpi-degraded" label="Degraded" value={() => s()?.degraded ?? "–"} tone={() => (dark() ? "text-amber-300" : "text-amber-800")} />
        <Kpi id="kpi-maintenance" label="Maintenance" value={() => s()?.maintenance ?? "–"} tone={() => (dark() ? "text-blue-300" : "text-blue-800")} />
      </View>
      <View class="flex-row gap-2 flex-wrap">
        {REGIONS.map((r) => (
          <Chip id={`filter-region-${r}`} label={r === "all" ? "All" : r} on={() => region() === r} press={() => setRegion(r)} />
        ))}
      </View>
      <View testID="service-list" role="list" class="flex-1 overflow-y-auto">
        <View class={compact() ? "gap-2 pb-4" : "gap-3 pb-4"}>
          {filtered().length ? filtered().map((i) => <Row item={i} />)
            : <Text class={`text-sm ${C().muted}`}>{loading() ? "Loading services…" : "No services match this region."}</Text>}
        </View>
      </View>
    </View>
  );
}

function Activity() {
  return (
    <View class="flex-1 gap-4 p-4">
      <Text class={`text-2xl font-bold ${C().fg}`}>Activity</Text>
      <View class={`flex-row items-center justify-between p-4 rounded-xl ${C().card}`}>
        <View class="gap-1">
          <Text class={`text-sm ${C().muted}`}>Ping checks</Text>
          <Text testID="ping-count" class={`text-3xl font-bold ${C().fg}`}>{String(pings())}</Text>
        </View>
        <View testID="btn-ping-check" role="button"
          onPress={() => { pings.update((n) => n + 1); addLog("Ping check " + pings()); }}
          class={`px-5 py-3 rounded-lg min-h-[44px] justify-center ${C().chipOn}`}>
          <Text class="text-base font-semibold text-white">Ping Check</Text>
        </View>
      </View>
      <View class="flex-1 overflow-y-auto">
        <View class="gap-2 pb-4">
          {log().length ? log().map((e) => (
            <View class={`px-3 py-2 rounded-lg ${C().card}`}><Text class={`text-sm ${C().fg}`}>{e}</Text></View>
          )) : <Text class={`text-sm ${C().muted}`}>No activity yet.</Text>}
        </View>
      </View>
    </View>
  );
}

function SRow(p: { label: string; children: any }) {
  return (
    <View class={`p-4 rounded-xl gap-3 ${C().card}`}>
      <Text class={`text-sm font-semibold ${C().muted}`}>{p.label}</Text>
      {p.children}
    </View>
  );
}

function Settings() {
  return (
    <View class="flex-1 overflow-y-auto">
      <View class="gap-4 p-4">
        <Text class={`text-2xl font-bold ${C().fg}`}>Settings</Text>
        <SRow label="Theme">
          <View testID="toggle-theme" role="switch" aria-checked={dark()}
            onPress={() => { const t = dark() ? "light" : "dark"; theme.set(t); store.set("theme", t); addLog("Theme → " + t); }}
            class={`px-4 py-2 rounded-lg min-h-[40px] justify-center self-start ${C().chipOn}`}>
            <Text class="text-sm font-semibold text-white">{dark() ? "Dark (tap for Light)" : "Light (tap for Dark)"}</Text>
          </View>
        </SRow>
        <SRow label="Row density">
          <View testID="toggle-density" role="switch" aria-checked={compact()}
            onPress={() => { const c = !compact(); compact.set(c); store.set("density", c ? "compact" : "comfortable"); addLog("Density → " + (c ? "compact" : "comfortable")); }}
            class={`px-4 py-2 rounded-lg min-h-[40px] justify-center self-start ${C().chipOn}`}>
            <Text class="text-sm font-semibold text-white">{compact() ? "Compact" : "Comfortable"}</Text>
          </View>
        </SRow>
        <SRow label="Default region">
          <View testID="select-default-region" class="flex-row gap-2 flex-wrap">
            {REGIONS.map((r) => (
              <Chip id={`default-region-${r}`} label={r === "all" ? "All" : r} on={() => defaultRegion() === r}
                press={() => { defaultRegion.set(r); store.set("region", r); addLog("Default region → " + r); setRegion(r); }} />
            ))}
          </View>
        </SRow>
        <SRow label="About / Build Info">
          <View class="flex-row justify-between gap-2">
            <Text class={`text-sm ${C().fg}`}>AppBench Season</Text>
            <Text testID="about-season" class={`text-sm font-semibold ${C().fg}`}>{data()?.seasonId || (loading() ? "Loading…" : "Unavailable")}</Text>
          </View>
          <View class="flex-row justify-between gap-2">
            <Text class={`text-sm ${C().fg}`}>Fixture URL</Text>
            <Text class={`text-sm flex-1 text-right ${C().muted}`}>{BASE}</Text>
          </View>
        </SRow>
      </View>
    </View>
  );
}

const TABS = [["overview", "Overview"], ["activity", "Activity"], ["settings", "Settings"]];

function App() {
  return (
    <View testID="app-root" class={`flex-1 ${C().bg}`}>
      <View class="flex-1">
        {tab() === "overview" ? <Overview /> : tab() === "activity" ? <Activity /> : <Settings />}
      </View>
      <View role="tablist" class={`flex-row ${C().bar}`}>
        {TABS.map(([id, label]) => (
          <View testID={`tab-${id}`} role="tab" aria-selected={tab() === id} onPress={() => setTab(id)}
            class="flex-1 items-center justify-center py-3 min-h-[48px]">
            <Text class={`text-sm font-semibold ${tab() === id ? (dark() ? "text-blue-300" : "text-blue-700") : C().muted}`}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

load();
mount(App);
