import { mount, signal, View, Text } from "nsh";

type Item = {
  id: string;
  service: string;
  region: string;
  state: string;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};
type Status = {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: Item[];
};

const g: any = globalThis as any;
const qs: string = g.location?.search ?? "";
const qp = (k: string) => {
  const m = qs.match(new RegExp("[?&]" + k + "=([^&]*)"));
  return m ? decodeURIComponent(m[1]) : undefined;
};
const env = (k: string) => g[k] ?? g.process?.env?.[k] ?? g.nsh?.env?.[k];
const BASE: string = (qp("fixtureBaseUrl") ?? env("APPBENCH_FIXTURE_BASE_URL") ?? "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE: string = qp("runNonce") ?? env("APPBENCH_RUN_NONCE") ?? "";

const mem: Record<string, string> = {};
const store = {
  get(k: string): string | null {
    try {
      const s = g.localStorage ?? g.nsh?.storage;
      if (s) return s.getItem(k);
    } catch {}
    return mem[k] ?? null;
  },
  set(k: string, v: string) {
    mem[k] = v;
    try {
      const s = g.localStorage ?? g.nsh?.storage;
      if (s) s.setItem(k, v);
    } catch {}
  },
};

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const savedRegion = store.get("pl.region");

const tab = signal("overview");
const dark = signal(store.get("pl.theme") === "dark");
const defaultRegion = signal(savedRegion && REGIONS.includes(savedRegion) ? savedRegion : "All");
const region = signal(defaultRegion());
const compact = signal(store.get("pl.density") === "compact");
const data = signal<Status | null>(null);
const loading = signal(false);
const error = signal("");
const pings = signal(0);
const log = signal<string[]>([]);
let seq = 0;

const addLog = (msg: string) => log.update((l) => [`#${++seq} ${msg}`, ...l].slice(0, 200));

async function load(manual: boolean) {
  if (loading()) return;
  loading.set(true);
  error.set("");
  if (manual) addLog("Manual refresh");
  try {
    const r = await fetch(BASE + "/api/v1/pocket/status", {
      headers: { "X-AppBench-Run-Nonce": NONCE, Accept: "application/json" },
    });
    if (!r.ok) throw new Error("HTTP " + r.status);
    data.set((await r.json()) as Status);
  } catch (e: any) {
    error.set("Failed to load status: " + (e?.message ?? "network error"));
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

const DARK = { bg: "bg-slate-950", card: "bg-slate-900 border border-slate-700", fg: "text-slate-50", mute: "text-slate-300", chip: "bg-slate-800", chipOn: "bg-blue-400", chipOnFg: "text-slate-950", bar: "bg-slate-900 border-t border-slate-700" };
const LIGHT = { bg: "bg-slate-100", card: "bg-white border border-slate-200", fg: "text-slate-900", mute: "text-slate-600", chip: "bg-slate-200", chipOn: "bg-blue-700", chipOnFg: "text-white", bar: "bg-white border-t border-slate-200" };
const t = () => (dark() ? DARK : LIGHT);

const pill = (s: string) =>
  dark()
    ? s === "operational" ? "bg-green-900 text-green-100" : s === "degraded" ? "bg-amber-900 text-amber-100" : "bg-indigo-900 text-indigo-100"
    : s === "operational" ? "bg-green-100 text-green-900" : s === "degraded" ? "bg-amber-100 text-amber-900" : "bg-indigo-100 text-indigo-900";

const SCROLL = "flex-1 min-h-0 overflow-y-auto";

function Kpi(p: { id: string; label: string; key: "operational" | "degraded" | "maintenance" }) {
  return (
    <View class={`flex-1 p-3 rounded-xl gap-1 ${t().card}`}>
      <Text testID={p.id} class={`text-2xl font-bold ${t().fg}`}>{() => String(data()?.summary[p.key] ?? "–")}</Text>
      <Text class={`text-xs ${t().mute}`}>{p.label}</Text>
    </View>
  );
}

function Row(p: { item: Item }) {
  const i = p.item;
  return (
    <View testID={`service-row-${i.id}`} class={`rounded-xl ${compact() ? "p-2 gap-1" : "p-4 gap-2"} ${t().card}`}>
      <View class="flex-row items-center justify-between gap-2">
        <Text class={`flex-1 text-base font-semibold ${t().fg}`}>{i.service}</Text>
        <View class={`px-2 py-1 rounded-full ${pill(i.state)}`}>
          <Text class={`text-xs font-semibold ${pill(i.state)}`}>{i.state}</Text>
        </View>
      </View>
      <View class="flex-row items-center gap-3 flex-wrap">
        <View class={`px-2 py-1 rounded-md ${t().chip}`}>
          <Text class={`text-xs ${t().fg}`}>{i.region}</Text>
        </View>
        <Text class={`text-sm ${t().mute}`}>{`${i.latencyMs} ms`}</Text>
        <Text class={`text-sm ${t().mute}`}>{`${i.uptimePct}%`}</Text>
      </View>
      {compact() ? null : <Text class={`text-xs ${t().mute}`}>{`Updated ${i.updatedAt}`}</Text>}
    </View>
  );
}

function setRegion(r: string) {
  if (region() === r) return;
  region.set(r);
  addLog(`Filter: ${r}`);
}

function Overview() {
  return (
    <View class="flex-1 gap-3">
      <View class="flex-row items-center justify-between">
        <Text class={`text-2xl font-bold ${t().fg}`}>PocketLaunch</Text>
        <View testID="btn-refresh" role="button" onPress={() => load(true)} class={`min-h-11 px-4 rounded-lg items-center justify-center ${t().chipOn}`}>
          <Text class={`font-semibold ${t().chipOnFg}`}>{() => (loading() ? "Refreshing…" : "Refresh")}</Text>
        </View>
      </View>
      {() => (data() ? <Text class={`text-xs ${t().mute}`}>{`Generated ${data()!.generatedAt}`}</Text> : null)}
      <View class="flex-row gap-2">
        <Kpi id="kpi-operational" label="Operational" key="operational" />
        <Kpi id="kpi-degraded" label="Degraded" key="degraded" />
        <Kpi id="kpi-maintenance" label="Maintenance" key="maintenance" />
      </View>
      <View class="flex-row flex-wrap gap-2">
        {REGIONS.map((r) => (
          <View
            testID={`filter-region-${r === "All" ? "all" : r}`}
            role="button"
            onPress={() => setRegion(r)}
            class={() => `min-h-11 px-3 rounded-full items-center justify-center ${region() === r ? t().chipOn : t().chip}`}
          >
            <Text class={() => `text-sm font-medium ${region() === r ? t().chipOnFg : t().fg}`}>{r}</Text>
          </View>
        ))}
      </View>
      {() => (loading() ? <Text class={`text-sm ${t().mute}`}>Loading status…</Text> : null)}
      {() => (error() ? <Text class="text-sm text-red-500">{error()}</Text> : null)}
      <View testID="service-list" role="list" class={SCROLL}>
        <View class={compact() ? "gap-1 pb-4" : "gap-3 pb-4"}>
          {() => filtered().map((i) => <Row item={i} />)}
          {() => (data() && filtered().length === 0 ? <Text class={`text-sm ${t().mute}`}>No services in this region.</Text> : null)}
        </View>
      </View>
    </View>
  );
}

function Activity() {
  return (
    <View class="flex-1 gap-3">
      <Text class={`text-2xl font-bold ${t().fg}`}>Activity</Text>
      <View class={`p-4 rounded-xl flex-row items-center justify-between ${t().card}`}>
        <View class="gap-1">
          <Text class={`text-sm ${t().mute}`}>Ping checks</Text>
          <Text testID="ping-count" class={`text-3xl font-bold ${t().fg}`}>{() => String(pings())}</Text>
        </View>
        <View
          testID="btn-ping-check"
          role="button"
          onPress={() => {
            pings.update((n) => n + 1);
            addLog(`Ping check #${pings()}`);
          }}
          class={`min-h-11 px-4 rounded-lg items-center justify-center ${t().chipOn}`}
        >
          <Text class={`font-semibold ${t().chipOnFg}`}>Ping Check</Text>
        </View>
      </View>
      <View class={SCROLL}>
        <View class="gap-2 pb-4">
          {() =>
            log().length === 0
              ? <Text class={`text-sm ${t().mute}`}>No activity yet.</Text>
              : log().map((e) => (
                  <View class={`p-3 rounded-lg ${t().card}`}>
                    <Text class={`text-sm ${t().fg}`}>{e}</Text>
                  </View>
                ))
          }
        </View>
      </View>
    </View>
  );
}

function SettingRow(p: { id?: string; label: string; value: () => string; onPress: () => void }) {
  return (
    <View testID={p.id} role={p.id ? "switch" : "button"} onPress={p.onPress} class={`min-h-11 p-4 rounded-xl flex-row items-center justify-between ${t().card}`}>
      <Text class={`text-base ${t().fg}`}>{p.label}</Text>
      <Text class={`text-base font-semibold ${t().fg}`}>{p.value}</Text>
    </View>
  );
}

function Settings() {
  return (
    <View class={SCROLL}>
      <View class="gap-3 pb-4">
        <Text class={`text-2xl font-bold ${t().fg}`}>Settings</Text>
        <SettingRow
          id="toggle-theme"
          label="Theme"
          value={() => (dark() ? "Dark" : "Light")}
          onPress={() => {
            dark.update((d) => !d);
            store.set("pl.theme", dark() ? "dark" : "light");
            addLog(`Theme: ${dark() ? "dark" : "light"}`);
          }}
        />
        <SettingRow
          id="toggle-density"
          label="Density"
          value={() => (compact() ? "Compact" : "Comfortable")}
          onPress={() => {
            compact.update((c) => !c);
            store.set("pl.density", compact() ? "compact" : "comfortable");
            addLog(`Density: ${compact() ? "compact" : "comfortable"}`);
          }}
        />
        <View testID="select-default-region" class={`p-4 rounded-xl gap-2 ${t().card}`}>
          <Text class={`text-base ${t().fg}`}>Default region</Text>
          <View class="flex-row flex-wrap gap-2">
            {REGIONS.map((r) => (
              <View
                testID={`default-region-${r === "All" ? "all" : r}`}
                role="button"
                onPress={() => {
                  defaultRegion.set(r);
                  store.set("pl.region", r);
                  setRegion(r);
                }}
                class={() => `min-h-11 px-3 rounded-full items-center justify-center ${defaultRegion() === r ? t().chipOn : t().chip}`}
              >
                <Text class={() => `text-sm ${defaultRegion() === r ? t().chipOnFg : t().fg}`}>{r}</Text>
              </View>
            ))}
          </View>
        </View>
        <View class={`p-4 rounded-xl gap-2 ${t().card}`}>
          <Text class={`text-base font-semibold ${t().fg}`}>About / Build Info</Text>
          <View class="flex-row justify-between gap-2">
            <Text class={`text-sm ${t().mute}`}>AppBench Season</Text>
            <Text testID="about-season" class={`text-sm font-semibold ${t().fg}`}>{() => data()?.seasonId ?? (loading() ? "Loading…" : "Unavailable")}</Text>
          </View>
          <View class="flex-row justify-between gap-2">
            <Text class={`text-sm ${t().mute}`}>Fixture URL</Text>
            <Text class={`flex-1 text-sm text-right ${t().fg}`}>{BASE}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const TABS: [string, string][] = [["overview", "Overview"], ["activity", "Activity"], ["settings", "Settings"]];

function App() {
  return (
    <View testID="app-root" class={() => `flex-1 ${t().bg}`}>
      <View class="flex-1 min-h-0 px-4 pt-12 pb-2">
        {() => {
          dark();
          compact();
          const k = tab();
          return k === "overview" ? <Overview /> : k === "activity" ? <Activity /> : <Settings />;
        }}
      </View>
      <View role="tablist" class={() => `flex-row pb-6 pt-1 ${t().bar}`}>
        {TABS.map(([k, label]) => (
          <View
            testID={`tab-${k}`}
            role="tab"
            onPress={() => {
              if (tab() === k) return;
              tab.set(k);
              addLog(`Tab: ${label}`);
            }}
            class="flex-1 min-h-11 items-center justify-center"
          >
            <Text class={() => `text-sm ${tab() === k ? (dark() ? "text-blue-300 font-bold" : "text-blue-700 font-bold") : t().mute}`}>{label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

mount(App);
load(false);
