import { mount, signal, View, Text } from "nsh";

type State = "operational" | "degraded" | "maintenance";
type Item = { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string };
type Payload = { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[] };

const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const LOG_LIMIT = 50;

// ---------- Config (fixture URL + nonce) ----------
function readParam(name: string): string | null {
  const search: string = (globalThis as any).location?.search || "";
  for (const part of search.replace(/^\?/, "").split("&")) {
    const [k, v] = part.split("=");
    if (k === name && v !== undefined) return decodeURIComponent(v);
  }
  return null;
}
const env: any = (globalThis as any).process?.env || {};
const BASE_URL = (readParam("fixtureBaseUrl") || env.APPBENCH_FIXTURE_BASE_URL || "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = readParam("runNonce") || env.APPBENCH_RUN_NONCE || "";

// ---------- Persistence ----------
const store: any = (globalThis as any).localStorage;
const load = (k: string, d: string) => { try { return store?.getItem(k) ?? d; } catch { return d; } };
const save = (k: string, v: string) => { try { store?.setItem(k, v); } catch {} };

// ---------- State ----------
const tab = signal("overview");
const theme = signal(load("pl.theme", "light") === "dark" ? "dark" : "light");
const density = signal(load("pl.density", "comfortable") === "compact" ? "compact" : "comfortable");
const storedRegion = load("pl.region", "all");
const defaultRegion = signal(REGIONS.includes(storedRegion) ? storedRegion : "all");
const filter = signal(defaultRegion());
const data = signal<Payload | null>(null);
const loading = signal(false);
const error = signal("");
const ping = signal(0);
const log = signal<{ n: number; text: string }[]>([]);
let seq = 0;

function setPersisted(sig: any, key: string, value: string) {
  sig.set(value);
  save(key, value);
}

function addLog(text: string) {
  seq += 1;
  const entry = { n: seq, text };
  log.update((l) => [entry, ...l].slice(0, LOG_LIMIT));
}

async function refresh(manual = false) {
  if (manual) addLog("Manual refresh requested");
  loading.set(true);
  error.set("");
  try {
    const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, { headers: { "X-AppBench-Run-Nonce": NONCE } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data.set((await res.json()) as Payload);
  } catch (e: any) {
    error.set(`Could not load status: ${e?.message || e}`);
  } finally {
    loading.set(false);
  }
}

const visible = () => {
  const items = data()?.items || [];
  return filter() === "all" ? items : items.filter((i) => i.region === filter());
};

// ---------- Theme palette ----------
const dark = () => theme() === "dark";
const c = {
  bg: () => (dark() ? "bg-slate-950" : "bg-slate-100"),
  card: () => (dark() ? "bg-slate-900 border border-slate-700" : "bg-white border border-slate-200"),
  fg: () => (dark() ? "text-slate-50" : "text-slate-900"),
  muted: () => (dark() ? "text-slate-300" : "text-slate-600"),
  chip: (on: boolean) => on ? "bg-indigo-600 border border-indigo-600" : dark() ? "bg-slate-800 border border-slate-600" : "bg-white border border-slate-300",
  chipText: (on: boolean) => (on ? "text-white" : dark() ? "text-slate-100" : "text-slate-800"),
};
const pill = (s: State) => {
  if (s === "operational") return dark() ? "bg-emerald-900 text-emerald-100" : "bg-emerald-100 text-emerald-900";
  if (s === "degraded") return dark() ? "bg-amber-900 text-amber-100" : "bg-amber-100 text-amber-900";
  return dark() ? "bg-sky-900 text-sky-100" : "bg-sky-100 text-sky-900";
};
const label = (r: string) => (r === "all" ? "All" : r);

// ---------- Components ----------
function Chip(props: { id: string; text: string; on: () => boolean; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" onPress={props.onPress}
      class={`min-h-11 px-4 justify-center items-center rounded-full ${c.chip(props.on())}`}>
      <Text class={`text-sm font-medium ${c.chipText(props.on())}`}>{props.text}</Text>
    </View>
  );
}

function Kpi(props: { id: string; title: string; value: () => string; accent: string }) {
  return (
    <View class={`flex-1 min-w-24 p-4 rounded-xl gap-1 ${c.card()}`}>
      <View class={`h-1 w-8 rounded-full ${props.accent}`} />
      <Text testID={props.id} class={`text-3xl font-bold ${c.fg()}`}>{props.value()}</Text>
      <Text class={`text-sm ${c.muted()}`}>{props.title}</Text>
    </View>
  );
}

function ServiceRow(props: { item: Item }) {
  const i = props.item;
  return (
    <View testID={`service-row-${i.id}`} role="listitem"
      class={`rounded-xl gap-2 ${density() === "compact" ? "px-3 py-2" : "px-4 py-5"} ${c.card()}`}>
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <Text class={`text-base font-semibold ${c.fg()}`}>{i.service}</Text>
        <View class={`px-3 py-1 rounded-full ${pill(i.state)}`}>
          <Text class={`text-xs font-bold ${pill(i.state)}`}>{i.state}</Text>
        </View>
      </View>
      <View class="flex-row flex-wrap items-center gap-3">
        <View class={`px-2 py-1 rounded-md ${dark() ? "bg-slate-800" : "bg-slate-100"}`}>
          <Text class={`text-xs font-medium ${c.fg()}`}>{i.region}</Text>
        </View>
        <Text class={`text-sm ${c.muted()}`}>{`${i.latencyMs} ms`}</Text>
        <Text class={`text-sm ${c.muted()}`}>{`${i.uptimePct}%`}</Text>
      </View>
      <Text class={`text-xs ${c.muted()}`}>{`Updated ${i.updatedAt}`}</Text>
    </View>
  );
}

function Overview() {
  return (
    <View class="flex-1 gap-4">
      <View class="flex-row flex-wrap items-center justify-between gap-3">
        <View class="gap-1">
          <Text class={`text-3xl font-bold ${c.fg()}`}>PocketLaunch</Text>
          <Text class={`text-sm ${c.muted()}`}>{data() ? `Generated ${data()!.generatedAt}` : loading() ? "Loading status…" : "No data yet"}</Text>
        </View>
        <View testID="btn-refresh" role="button" onPress={() => { if (!loading()) refresh(true); }}
          class="min-h-11 px-5 rounded-lg bg-indigo-600 justify-center items-center">
          <Text class="text-white font-semibold">{loading() ? "Refreshing…" : "Refresh"}</Text>
        </View>
      </View>
      {error() ? (
        <View class={`p-3 rounded-lg ${dark() ? "bg-red-950" : "bg-red-50"}`}>
          <Text class={dark() ? "text-red-100" : "text-red-800"}>{error()}</Text>
        </View>
      ) : null}
      <View class="flex-row flex-wrap gap-3">
        <Kpi id="kpi-operational" title="Operational" accent="bg-emerald-500" value={() => String(data()?.summary.operational ?? "–")} />
        <Kpi id="kpi-degraded" title="Degraded" accent="bg-amber-500" value={() => String(data()?.summary.degraded ?? "–")} />
        <Kpi id="kpi-maintenance" title="Maintenance" accent="bg-sky-500" value={() => String(data()?.summary.maintenance ?? "–")} />
      </View>
      <View class="flex-row flex-wrap gap-2">
        {REGIONS.map((r) => (
          <Chip id={`filter-region-${r}`} text={label(r)} on={() => filter() === r}
            onPress={() => { if (filter() !== r) { filter.set(r); addLog(`Filter changed to ${label(r)}`); } }} />
        ))}
      </View>
      <View testID="service-list" role="list" class="flex-1 gap-3 pb-6">
        {visible().map((i) => <ServiceRow item={i} />)}
        {!loading() && data() && visible().length === 0 ? (
          <Text class={`text-center p-6 ${c.muted()}`}>No services in this region.</Text>
        ) : null}
      </View>
    </View>
  );
}

function Activity() {
  return (
    <View class="flex-1 gap-4">
      <Text class={`text-3xl font-bold ${c.fg()}`}>Activity</Text>
      <View class={`p-4 rounded-xl flex-row flex-wrap items-center justify-between gap-3 ${c.card()}`}>
        <View class="gap-1">
          <Text class={`text-sm ${c.muted()}`}>Ping checks</Text>
          <Text testID="ping-count" class={`text-4xl font-bold ${c.fg()}`}>{String(ping())}</Text>
        </View>
        <View testID="btn-ping-check" role="button"
          onPress={() => { ping.update((n) => n + 1); addLog(`Ping check #${ping()}`); }}
          class="min-h-11 px-6 rounded-lg bg-indigo-600 justify-center items-center">
          <Text class="text-white font-semibold">Ping Check</Text>
        </View>
      </View>
      <Text class={`text-sm font-semibold ${c.muted()}`}>{`Session log (latest ${LOG_LIMIT})`}</Text>
      <View testID="activity-log" role="list" class="flex-1 gap-2 pb-6">
        {log().length === 0 ? <Text class={`p-4 ${c.muted()}`}>No activity yet. Interact with the app to record events.</Text> : null}
        {log().map((e) => (
          <View class={`px-4 py-3 rounded-lg flex-row gap-3 ${c.card()}`}>
            <Text class={`text-sm font-mono ${c.muted()}`}>{`#${e.n}`}</Text>
            <Text class={`text-sm flex-1 ${c.fg()}`}>{e.text}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function SettingRow(props: { title: string; sub: () => string; children: any }) {
  return (
    <View class={`p-4 rounded-xl gap-3 ${c.card()}`}>
      <View class="gap-1">
        <Text class={`text-base font-semibold ${c.fg()}`}>{props.title}</Text>
        <Text class={`text-sm ${c.muted()}`}>{props.sub()}</Text>
      </View>
      {props.children}
    </View>
  );
}

function Toggle(props: { id: string; on: () => boolean; text: () => string; onPress: () => void }) {
  return (
    <View testID={props.id} role="switch" aria-checked={props.on()} onPress={props.onPress}
      class={`min-h-11 px-4 rounded-lg flex-row items-center gap-3 self-start ${c.chip(props.on())}`}>
      <View class={`w-10 h-6 rounded-full p-1 ${props.on() ? "bg-white items-end" : dark() ? "bg-slate-600 items-start" : "bg-slate-300 items-start"}`}>
        <View class={`w-4 h-4 rounded-full ${props.on() ? "bg-indigo-600" : "bg-white"}`} />
      </View>
      <Text class={`font-medium ${c.chipText(props.on())}`}>{props.text()}</Text>
    </View>
  );
}

function Settings() {
  return (
    <View class="flex-1 gap-4 pb-6">
      <Text class={`text-3xl font-bold ${c.fg()}`}>Settings</Text>
      <SettingRow title="Theme" sub={() => `Currently ${dark() ? "Dark" : "Light"}`}>
        <Toggle id="toggle-theme" on={dark} text={() => (dark() ? "Dark mode" : "Light mode")}
          onPress={() => { setPersisted(theme, "pl.theme", dark() ? "light" : "dark"); addLog(`Theme set to ${theme()}`); }} />
      </SettingRow>
      <SettingRow title="Density" sub={() => `Rows are ${density()}`}>
        <Toggle id="toggle-density" on={() => density() === "compact"} text={() => (density() === "compact" ? "Compact" : "Comfortable")}
          onPress={() => { setPersisted(density, "pl.density", density() === "compact" ? "comfortable" : "compact"); addLog(`Density set to ${density()}`); }} />
      </SettingRow>
      <SettingRow title="Default region" sub={() => `Applied on launch: ${label(defaultRegion())}`}>
        <View testID="select-default-region" role="radiogroup" class="flex-row flex-wrap gap-2">
          {REGIONS.map((r) => (
            <Chip id={`default-region-${r}`} text={label(r)} on={() => defaultRegion() === r}
              onPress={() => { setPersisted(defaultRegion, "pl.region", r); filter.set(r); addLog(`Default region set to ${label(r)}`); }} />
          ))}
        </View>
      </SettingRow>
      <View class={`p-4 rounded-xl gap-2 ${c.card()}`}>
        <Text class={`text-base font-semibold ${c.fg()}`}>About / Build Info</Text>
        <View class="flex-row flex-wrap gap-2">
          <Text class={`text-sm ${c.muted()}`}>AppBench Season</Text>
          <Text testID="about-season" class={`text-sm font-semibold ${c.fg()}`}>{data()?.seasonId || (loading() ? "Loading…" : "Unavailable")}</Text>
        </View>
        <View class="flex-row flex-wrap gap-2">
          <Text class={`text-sm ${c.muted()}`}>Fixture URL</Text>
          <Text testID="about-fixture-url" class={`text-sm font-semibold ${c.fg()}`}>{BASE_URL}</Text>
        </View>
        <Text class={`text-sm ${c.muted()}`}>PocketLaunch 1.0.0 · Spec 1.0.0</Text>
      </View>
    </View>
  );
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Activity" },
  { id: "settings", label: "Settings" },
];

function App() {
  return (
    <View testID="app-root" class={`flex-1 ${c.bg()}`}>
      <View role="tablist" class={`flex-row gap-2 px-4 py-3 border-b ${dark() ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"}`}>
        {TABS.map((t) => (
          <View testID={`tab-${t.id}`} role="tab" aria-selected={tab() === t.id}
            onPress={() => { if (tab() !== t.id) { tab.set(t.id); addLog(`Switched to ${t.label} tab`); } }}
            class={`flex-1 min-h-11 rounded-lg justify-center items-center ${tab() === t.id ? "bg-indigo-600" : dark() ? "bg-slate-800" : "bg-slate-100"}`}>
            <Text class={`font-semibold ${tab() === t.id ? "text-white" : c.fg()}`}>{t.label}</Text>
          </View>
        ))}
      </View>
      <View class="flex-1 p-4 w-full max-w-3xl self-center">
        {tab() === "overview" ? <Overview /> : tab() === "activity" ? <Activity /> : <Settings />}
      </View>
    </View>
  );
}

refresh();
mount(App);
