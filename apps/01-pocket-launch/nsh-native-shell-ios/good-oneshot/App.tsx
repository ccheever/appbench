import { mount, signal, View, Text } from "nsh";

type State = "operational" | "degraded" | "maintenance";
type Item = { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string };
type Status = { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[] };
type TabKey = "overview" | "activity" | "settings";

const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const g: any = globalThis as any;

// ---------- Environment ----------
function readEnv(key: string): string | undefined {
  try {
    const qs = g.location?.search;
    if (qs) {
      const p = new URLSearchParams(qs);
      const v = key === "APPBENCH_FIXTURE_BASE_URL" ? p.get("fixtureBaseUrl") : p.get("runNonce");
      if (v) return v;
    }
  } catch {}
  try {
    return g[key] ?? g.process?.env?.[key] ?? g.nsh?.env?.[key] ?? g.__NSH_ENV__?.[key];
  } catch {
    return undefined;
  }
}
const BASE_URL = (readEnv("APPBENCH_FIXTURE_BASE_URL") || "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = readEnv("APPBENCH_RUN_NONCE") || "";

// ---------- Persistence ----------
const store = {
  get(k: string): string | null {
    try { return g.localStorage?.getItem(k) ?? g.nsh?.storage?.getItem?.(k) ?? null; } catch { return null; }
  },
  set(k: string, v: string) {
    try { g.localStorage?.setItem(k, v); } catch {}
    try { g.nsh?.storage?.setItem?.(k, v); } catch {}
  },
};

// ---------- State ----------
const tab = signal<TabKey>("overview");
const dark = signal(store.get("pl.theme") === "dark");
const compact = signal(store.get("pl.density") === "compact");
const storedRegion = store.get("pl.region");
const defaultRegion = signal(storedRegion && REGIONS.includes(storedRegion) ? storedRegion : "all");
const filter = signal(defaultRegion());
const data = signal<Status | null>(null);
const loading = signal(false);
const error = signal<string | null>(null);
const pings = signal(0);
const log = signal<{ n: number; text: string }[]>([]);
let seq = 0;

function record(text: string) {
  seq += 1;
  const n = seq;
  log.update((l) => [{ n, text }, ...l].slice(0, 200));
}

async function load(manual = false) {
  if (loading()) return;
  loading.set(true);
  error.set(null);
  if (manual) record("Manual refresh requested");
  try {
    const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, {
      headers: { "X-AppBench-Run-Nonce": NONCE, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as Status;
    data.set(json);
  } catch (e: any) {
    error.set(`Could not load status (${e?.message ?? "network error"})`);
  } finally {
    loading.set(false);
  }
}

const visible = () => {
  const items = data()?.items ?? [];
  const f = filter();
  return f === "all" ? items : items.filter((i) => i.region === f);
};

// ---------- Theme ----------
const DARK = {
  bg: "bg-slate-950", card: "bg-slate-900 border border-slate-700", text: "text-slate-50", muted: "text-slate-300",
  chip: "bg-slate-800 border border-slate-600", chipOn: "bg-indigo-400 border border-indigo-300", chipOnText: "text-slate-950",
  bar: "bg-slate-900 border-t border-slate-700", accent: "bg-indigo-400", accentText: "text-slate-950", tabOn: "text-indigo-300",
};
const LIGHT = {
  bg: "bg-slate-100", card: "bg-white border border-slate-200", text: "text-slate-900", muted: "text-slate-600",
  chip: "bg-white border border-slate-300", chipOn: "bg-indigo-600 border border-indigo-600", chipOnText: "text-white",
  bar: "bg-white border-t border-slate-200", accent: "bg-indigo-600", accentText: "text-white", tabOn: "text-indigo-700",
};
const t = () => (dark() ? DARK : LIGHT);

function pill(s: State) {
  const d = dark();
  if (s === "operational") return d ? "bg-green-900 text-green-100" : "bg-green-100 text-green-800";
  if (s === "degraded") return d ? "bg-amber-900 text-amber-100" : "bg-amber-100 text-amber-900";
  return d ? "bg-sky-900 text-sky-100" : "bg-sky-100 text-sky-900";
}

function fmtTime(iso?: string) {
  if (!iso) return "—";
  return iso.replace("T", " ").replace(/\.\d+/, "").replace("Z", " UTC");
}

// ---------- Actions ----------
function goTab(next: TabKey) {
  if (tab() === next) return;
  tab.set(next);
  record(`Switched to ${next[0].toUpperCase() + next.slice(1)} tab`);
}
function setFilter(r: string) {
  if (filter() === r) return;
  filter.set(r);
  record(`Region filter → ${r === "all" ? "All" : r}`);
}
function toggleTheme() {
  dark.update((v) => !v);
  store.set("pl.theme", dark() ? "dark" : "light");
  record(`Theme → ${dark() ? "Dark" : "Light"}`);
}
function toggleDensity() {
  compact.update((v) => !v);
  store.set("pl.density", compact() ? "compact" : "comfortable");
  record(`Density → ${compact() ? "Compact" : "Comfortable"}`);
}
function setDefaultRegion(r: string) {
  defaultRegion.set(r);
  store.set("pl.region", r);
  filter.set(r);
  record(`Default region → ${r === "all" ? "All" : r}`);
}
function ping() {
  pings.update((n) => n + 1);
  record(`Ping Check #${pings()}`);
}

// ---------- Components ----------
function Screen(props: { testID?: string; role?: string; children?: any }) {
  return (
    <View testID={props.testID} role={props.role} class="flex-1">
      <View class="p-4 gap-3">{props.children}</View>
    </View>
  );
}

function Kpi(props: { id: string; label: string; value: () => number | string; dot: string }) {
  return (
    <View class={`flex-1 p-3 rounded-xl gap-1 ${t().card}`}>
      <View class="flex-row items-center gap-2">
        <View class={`w-2 h-2 rounded-full ${props.dot}`} />
        <Text class={`text-xs font-medium ${t().muted}`}>{props.label}</Text>
      </View>
      <Text testID={props.id} class={`text-2xl font-bold ${t().text}`}>{String(props.value())}</Text>
    </View>
  );
}

function Chip(props: { id: string; label: string; on: () => boolean; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.label} onPress={props.onPress}
      class={`h-11 px-4 rounded-full items-center justify-center ${props.on() ? t().chipOn : t().chip}`}>
      <Text class={`text-sm font-semibold ${props.on() ? t().chipOnText : t().text}`}>{props.label}</Text>
    </View>
  );
}

function ServiceRow(props: { item: Item }) {
  const i = props.item;
  return (
    <View testID={`service-row-${i.id}`} class={`rounded-xl ${compact() ? "p-2 gap-1" : "p-4 gap-3"} ${t().card}`}>
      <View class="flex-row items-center justify-between gap-2">
        <Text class={`flex-1 text-base font-semibold ${t().text}`}>{i.service}</Text>
        <View class={`px-3 py-1 rounded-full ${pill(i.state)}`}>
          <Text class={`text-xs font-bold ${pill(i.state)}`}>{i.state}</Text>
        </View>
      </View>
      <View class="flex-row flex-wrap items-center gap-3">
        <View class={`px-2 py-1 rounded-md ${t().chip}`}>
          <Text class={`text-xs font-medium ${t().text}`}>{i.region}</Text>
        </View>
        <Text class={`text-sm ${t().muted}`}>{`${i.latencyMs} ms`}</Text>
        <Text class={`text-sm ${t().muted}`}>{`${i.uptimePct}%`}</Text>
      </View>
      {compact() ? null : <Text class={`text-xs ${t().muted}`}>{`Updated ${fmtTime(i.updatedAt)}`}</Text>}
    </View>
  );
}

function Overview() {
  return (
    <Screen testID="service-list" role="list">
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-1">
          <Text class={`text-3xl font-bold ${t().text}`}>PocketLaunch</Text>
          <Text class={`text-xs ${t().muted}`}>{`Generated ${fmtTime(data()?.generatedAt)}`}</Text>
        </View>
        <View testID="btn-refresh" role="button" accessibilityLabel="Refresh status" onPress={() => load(true)}
          class={`h-11 px-4 rounded-lg items-center justify-center ${t().accent}`}>
          <Text class={`text-sm font-semibold ${t().accentText}`}>{loading() ? "Loading…" : "Refresh"}</Text>
        </View>
      </View>
      <View class="flex-row gap-2">
        <Kpi id="kpi-operational" label="Operational" value={() => data()?.summary.operational ?? "—"} dot="bg-green-500" />
        <Kpi id="kpi-degraded" label="Degraded" value={() => data()?.summary.degraded ?? "—"} dot="bg-amber-500" />
        <Kpi id="kpi-maintenance" label="Maintenance" value={() => data()?.summary.maintenance ?? "—"} dot="bg-sky-500" />
      </View>
      <View class="flex-row flex-wrap gap-2">
        {REGIONS.map((r) => (
          <Chip id={`filter-region-${r}`} label={r === "all" ? "All" : r} on={() => filter() === r} onPress={() => setFilter(r)} />
        ))}
      </View>
      {loading() ? <Text testID="loading-indicator" class={`text-sm ${t().muted}`}>Fetching latest status…</Text> : null}
      {error() ? (
        <View class="p-3 rounded-lg bg-red-100"><Text class="text-sm text-red-800">{error()}</Text></View>
      ) : null}
      {!loading() && data() && visible().length === 0 ? (
        <Text class={`text-sm ${t().muted}`}>No services in this region.</Text>
      ) : null}
      {visible().map((i) => <ServiceRow item={i} />)}
    </Screen>
  );
}

function Activity() {
  return (
    <Screen>
      <Text class={`text-3xl font-bold ${t().text}`}>Activity</Text>
      <View class={`p-4 rounded-xl gap-3 ${t().card}`}>
        <View class="flex-row items-center justify-between">
          <Text class={`text-base font-medium ${t().muted}`}>Ping checks</Text>
          <Text testID="ping-count" class={`text-3xl font-bold ${t().text}`}>{String(pings())}</Text>
        </View>
        <View testID="btn-ping-check" role="button" accessibilityLabel="Ping Check" onPress={ping}
          class={`h-12 rounded-lg items-center justify-center ${t().accent}`}>
          <Text class={`text-base font-semibold ${t().accentText}`}>Ping Check</Text>
        </View>
      </View>
      <Text class={`text-sm font-semibold ${t().muted}`}>SESSION LOG</Text>
      <View testID="activity-log" class={`rounded-xl ${t().card}`}>
        {log().length === 0 ? (
          <Text class={`p-4 text-sm ${t().muted}`}>No actions recorded yet this session.</Text>
        ) : (
          log().map((e) => (
            <View class="flex-row gap-3 px-4 py-3">
              <Text class={`text-sm font-mono ${t().muted}`}>{`#${e.n}`}</Text>
              <Text class={`flex-1 text-sm ${t().text}`}>{e.text}</Text>
            </View>
          ))
        )}
      </View>
    </Screen>
  );
}

function SettingRow(props: { id: string; title: string; value: () => string; on: () => boolean; onPress: () => void }) {
  return (
    <View testID={props.id} role="switch" accessibilityLabel={props.title} accessibilityState={{ checked: props.on() }}
      onPress={props.onPress} class="flex-row items-center justify-between px-4 min-h-14 py-3 gap-3">
      <View class="flex-1">
        <Text class={`text-base font-medium ${t().text}`}>{props.title}</Text>
        <Text class={`text-sm ${t().muted}`}>{props.value()}</Text>
      </View>
      <View class={`w-12 h-7 rounded-full p-1 ${props.on() ? t().accent : "bg-slate-400"} ${props.on() ? "items-end" : "items-start"}`}>
        <View class="w-5 h-5 rounded-full bg-white" />
      </View>
    </View>
  );
}

function Settings() {
  return (
    <Screen>
      <Text class={`text-3xl font-bold ${t().text}`}>Settings</Text>
      <View class={`rounded-xl ${t().card}`}>
        <SettingRow id="toggle-theme" title="Dark Mode" value={() => (dark() ? "Dark" : "Light")} on={dark} onPress={toggleTheme} />
        <SettingRow id="toggle-density" title="Compact Rows" value={() => (compact() ? "Compact" : "Comfortable")} on={compact} onPress={toggleDensity} />
      </View>
      <Text class={`text-sm font-semibold ${t().muted}`}>DEFAULT REGION</Text>
      <View testID="select-default-region" role="radiogroup" class="flex-row flex-wrap gap-2">
        {REGIONS.map((r) => (
          <Chip id={`default-region-${r}`} label={r === "all" ? "All" : r} on={() => defaultRegion() === r} onPress={() => setDefaultRegion(r)} />
        ))}
      </View>
      <Text class={`text-sm font-semibold ${t().muted}`}>ABOUT / BUILD INFO</Text>
      <View class={`rounded-xl p-4 gap-3 ${t().card}`}>
        <View class="gap-1">
          <Text class={`text-sm ${t().muted}`}>AppBench Season</Text>
          <Text testID="about-season" class={`text-base font-semibold ${t().text}`}>{data()?.seasonId ?? (loading() ? "Loading…" : "Unavailable")}</Text>
        </View>
        <View class="gap-1">
          <Text class={`text-sm ${t().muted}`}>Fixture URL</Text>
          <Text testID="about-fixture-url" class={`text-base font-mono ${t().text}`}>{BASE_URL}</Text>
        </View>
        <View class="gap-1">
          <Text class={`text-sm ${t().muted}`}>Version</Text>
          <Text class={`text-base ${t().text}`}>PocketLaunch 1.0.0 (1)</Text>
        </View>
      </View>
    </Screen>
  );
}

function TabButton(props: { id: string; label: string; icon: string; name: TabKey }) {
  const on = () => tab() === props.name;
  return (
    <View testID={props.id} role="tab" accessibilityLabel={props.label} accessibilityState={{ selected: on() }}
      onPress={() => goTab(props.name)} class="flex-1 h-14 items-center justify-center gap-1">
      <Text class={`text-lg ${on() ? t().tabOn : t().muted}`}>{props.icon}</Text>
      <Text class={`text-xs font-semibold ${on() ? t().tabOn : t().muted}`}>{props.label}</Text>
    </View>
  );
}

function App() {
  return (
    <View testID="app-root" class={`flex-1 pt-12 ${t().bg}`}>
      <View class="flex-1">
        {tab() === "overview" ? <Overview /> : tab() === "activity" ? <Activity /> : <Settings />}
      </View>
      <View role="tablist" class={`flex-row pb-6 ${t().bar}`}>
        <TabButton id="tab-overview" label="Overview" icon="◉" name="overview" />
        <TabButton id="tab-activity" label="Activity" icon="⚡" name="activity" />
        <TabButton id="tab-settings" label="Settings" icon="⚙" name="settings" />
      </View>
    </View>
  );
}

load();
mount(App);
