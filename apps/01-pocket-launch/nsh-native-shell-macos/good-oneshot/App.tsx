import { mount, signal, View, Text } from "nsh";

// ---------- Environment / fixture configuration ----------
const g: any = globalThis as any;
function readEnv(key: string): string | undefined {
  try {
    const q = g.location?.search;
    if (q) {
      const p = new URLSearchParams(q);
      const alias = key === "APPBENCH_FIXTURE_BASE_URL" ? "fixtureBaseUrl" : "runNonce";
      const v = p.get(alias);
      if (v) return v;
    }
  } catch (_) {}
  return g.process?.env?.[key] ?? g.__NSH_ENV__?.[key] ?? g.nsh?.env?.[key] ?? g[key];
}
const BASE_URL = (readEnv("APPBENCH_FIXTURE_BASE_URL") || "http://127.0.0.1:4747").replace(/\/$/, "");
const NONCE = readEnv("APPBENCH_RUN_NONCE") || "";

// ---------- Persistent storage ----------
const store = {
  get(k: string): string | null {
    try {
      if (g.localStorage) return g.localStorage.getItem(k);
      if (g.nsh?.storage?.getItem) return g.nsh.storage.getItem(k);
    } catch (_) {}
    return null;
  },
  set(k: string, v: string) {
    try {
      if (g.localStorage) g.localStorage.setItem(k, v);
      else if (g.nsh?.storage?.setItem) g.nsh.storage.setItem(k, v);
    } catch (_) {}
  },
};

// ---------- Types & constants ----------
type State = "operational" | "degraded" | "maintenance";
interface Item { id: string; service: string; region: string; state: State; latencyMs: number; uptimePct: number; updatedAt: string; }
interface Payload { generatedAt: string; seasonId: string; summary: Record<State, number>; items: Item[]; }
const REGIONS = ["all", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const regionLabel = (r: string) => (r === "all" ? "All" : r);
const fmtTs = (s?: string) => (s ? s.replace("T", " ").replace("Z", " UTC") : "—");
const validRegion = (v: string | null) => (v && REGIONS.includes(v) ? v : null);

// ---------- State ----------
const theme = signal<"light" | "dark">(store.get("pl.theme") === "dark" ? "dark" : "light");
const defaultRegion = signal<string>(validRegion(store.get("pl.defaultRegion")) || "all");
const region = signal<string>(validRegion(store.get("pl.region")) || defaultRegion());
const density = signal<"comfortable" | "compact">(store.get("pl.density") === "compact" ? "compact" : "comfortable");
const tab = signal<"overview" | "activity" | "settings">("overview");
const data = signal<Payload | null>(null);
const loading = signal(false);
const error = signal<string | null>(null);
const pingCount = signal(0);
const log = signal<{ n: number; text: string }[]>([]);
let seq = 0;

// Persisting setters (written immediately on change)
function setTheme(v: "light" | "dark") { theme.set(v); store.set("pl.theme", v); }
function setDensity(v: "comfortable" | "compact") { density.set(v); store.set("pl.density", v); }
function setRegion(v: string) { region.set(v); store.set("pl.region", v); }
function setDefaultRegion(v: string) { defaultRegion.set(v); store.set("pl.defaultRegion", v); }

function record(text: string) {
  seq += 1;
  const entry = { n: seq, text };
  log.update((l) => [entry, ...l].slice(0, 200));
}

async function loadStatus(manual = false) {
  if (manual) record("Manual refresh");
  loading.set(true);
  error.set(null);
  try {
    const res = await fetch(`${BASE_URL}/api/v1/pocket/status`, {
      headers: { "X-AppBench-Run-Nonce": NONCE, Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data.set((await res.json()) as Payload);
  } catch (e: any) {
    error.set(`Could not load status: ${e?.message || e}`);
  } finally {
    loading.set(false);
  }
}

function filtered(): Item[] {
  const d = data();
  if (!d) return [];
  const r = region();
  return r === "all" ? d.items : d.items.filter((i) => i.region === r);
}

// ---------- Theme palette ----------
const dark = () => theme() === "dark";
const c = {
  bg: () => (dark() ? "bg-slate-950" : "bg-slate-100"),
  side: () => (dark() ? "bg-slate-900 border-slate-800" : "bg-white border-slate-200"),
  card: () => (dark() ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"),
  fg: () => (dark() ? "text-slate-50" : "text-slate-900"),
  muted: () => (dark() ? "text-slate-300" : "text-slate-600"),
  chip: () => (dark() ? "bg-slate-800 border-slate-600" : "bg-slate-50 border-slate-300"),
  accent: () => (dark() ? "bg-indigo-500" : "bg-indigo-600"),
};
const pill = (s: State) => {
  const m: Record<State, [string, string]> = {
    operational: ["bg-emerald-100 text-emerald-900", "bg-emerald-900 text-emerald-100"],
    degraded: ["bg-amber-100 text-amber-900", "bg-amber-900 text-amber-100"],
    maintenance: ["bg-sky-100 text-sky-900", "bg-sky-900 text-sky-100"],
  };
  return m[s]?.[dark() ? 1 : 0] ?? m.operational[0];
};

// ---------- Components ----------
// List container (NSH 0.7.2 exposes no ScrollView export and no overflow-scroll class).
function Scroll(p: { id?: string; role?: string; children: any }) {
  return (
    <View testID={p.id} role={p.role} class="flex-1">
      {p.children}
    </View>
  );
}

function Btn(p: { id: string; label: string; onPress: () => void; primary?: boolean; active?: boolean; role?: string }) {
  return (
    <View
      testID={p.id}
      role={p.role || "button"}
      accessibilityLabel={p.label}
      onPress={p.onPress}
      class={`px-4 py-2 rounded-lg border items-center justify-center min-h-11 ${
        p.primary || p.active ? `${c.accent()} border-indigo-600` : c.chip()
      }`}
    >
      <Text class={`text-sm font-semibold ${p.primary || p.active ? "text-white" : c.fg()}`}>{p.label}</Text>
    </View>
  );
}

function Kpi(p: { id: string; label: string; value: () => string; dot: string }) {
  return (
    <View class={`flex-1 p-4 rounded-xl border gap-1 ${c.card()}`}>
      <View class="flex-row items-center gap-2">
        <View class={`w-2 h-2 rounded-full ${p.dot}`} />
        <Text class={`text-xs font-semibold uppercase ${c.muted()}`}>{p.label}</Text>
      </View>
      <Text testID={p.id} role="text" class={`text-3xl font-bold ${c.fg()}`}>{p.value()}</Text>
    </View>
  );
}

function ServiceRow(p: { item: Item }) {
  const it = p.item;
  return (
    <View
      testID={`service-row-${it.id}`}
      role="listitem"
      class={`rounded-xl border gap-2 ${c.card()} ${density() === "compact" ? "px-3 py-2" : "px-4 py-4"}`}
    >
      <View class="flex-row items-center justify-between gap-2 flex-wrap">
        <Text class={`text-base font-semibold ${c.fg()}`}>{it.service}</Text>
        <View class={`px-2 py-1 rounded-full ${pill(it.state)}`}>
          <Text class={`text-xs font-bold ${pill(it.state)}`}>{it.state}</Text>
        </View>
      </View>
      <View class="flex-row items-center gap-3 flex-wrap">
        <View class={`px-2 py-1 rounded-md border ${c.chip()}`}>
          <Text class={`text-xs font-medium ${c.fg()}`}>{it.region}</Text>
        </View>
        <Text class={`text-sm ${c.muted()}`}>{`${it.latencyMs} ms`}</Text>
        <Text class={`text-sm ${c.muted()}`}>{`${it.uptimePct}%`}</Text>
        <Text class={`text-xs ${c.muted()}`}>{`Updated ${fmtTs(it.updatedAt)}`}</Text>
      </View>
    </View>
  );
}

function Overview() {
  return (
    <View class="flex-1 gap-4">
      <View class="flex-row items-center justify-between gap-3 flex-wrap">
        <View class="gap-1">
          <Text class={`text-2xl font-bold ${c.fg()}`}>PocketLaunch</Text>
          <Text class={`text-sm ${c.muted()}`}>{() => `Generated ${fmtTs(data()?.generatedAt)}`}</Text>
        </View>
        <View class="flex-row items-center gap-2">
          {() => (loading() ? <Text testID="loading-indicator" class={`text-sm ${c.muted()}`}>Loading…</Text> : null)}
          <Btn id="btn-refresh" label={loading() ? "Refreshing…" : "Refresh"} primary onPress={() => loadStatus(true)} />
        </View>
      </View>
      <View class="flex-row gap-3">
        <Kpi id="kpi-operational" label="Operational" dot="bg-emerald-500" value={() => String(data()?.summary?.operational ?? "–")} />
        <Kpi id="kpi-degraded" label="Degraded" dot="bg-amber-500" value={() => String(data()?.summary?.degraded ?? "–")} />
        <Kpi id="kpi-maintenance" label="Maintenance" dot="bg-sky-500" value={() => String(data()?.summary?.maintenance ?? "–")} />
      </View>
      <View class="flex-row gap-2 flex-wrap">
        {REGIONS.map((r) => (
          <Btn
            id={`filter-region-${r}`}
            label={regionLabel(r)}
            active={region() === r}
            onPress={() => {
              if (region() !== r) { setRegion(r); record(`Filter → ${regionLabel(r)}`); }
            }}
          />
        ))}
      </View>
      {() => (error() ? (
        <View testID="error-banner" class="p-3 rounded-lg bg-red-100 border border-red-300">
          <Text class="text-sm text-red-900">{error()}</Text>
        </View>
      ) : null)}
      <Scroll id="service-list" role="list">
        <View class={`${density() === "compact" ? "gap-1" : "gap-3"} pb-4`}>
          {() => {
            const items = filtered();
            if (!data() && loading()) return <Text class={`text-sm ${c.muted()}`}>Loading services…</Text>;
            if (items.length === 0) return <Text class={`text-sm ${c.muted()}`}>No services in this region.</Text>;
            return items.map((it) => <ServiceRow item={it} />);
          }}
        </View>
      </Scroll>
    </View>
  );
}

function Activity() {
  return (
    <View class="flex-1 gap-4">
      <Text class={`text-2xl font-bold ${c.fg()}`}>Activity</Text>
      <View class={`p-4 rounded-xl border flex-row items-center justify-between gap-3 ${c.card()}`}>
        <View class="gap-1">
          <Text class={`text-xs font-semibold uppercase ${c.muted()}`}>Ping checks</Text>
          <Text testID="ping-count" role="text" class={`text-3xl font-bold ${c.fg()}`}>{() => String(pingCount())}</Text>
        </View>
        <Btn
          id="btn-ping-check"
          label="Ping Check"
          primary
          onPress={() => { pingCount.update((n) => n + 1); record(`Ping check #${pingCount()}`); }}
        />
      </View>
      <Scroll id="activity-log" role="list">
        <View class="gap-2 pb-4">
          {() => log().length === 0
            ? <Text class={`text-sm ${c.muted()}`}>No activity yet this session.</Text>
            : log().map((e) => (
              <View class={`px-4 py-3 rounded-lg border flex-row gap-3 ${c.card()}`}>
                <Text class={`text-sm font-mono ${c.muted()}`}>{`#${e.n}`}</Text>
                <Text class={`text-sm ${c.fg()}`}>{e.text}</Text>
              </View>
            ))}
        </View>
      </Scroll>
    </View>
  );
}

function SettingRow(p: { title: string; sub: string; children: any }) {
  return (
    <View class={`p-4 rounded-xl border gap-3 ${c.card()}`}>
      <View class="gap-1">
        <Text class={`text-base font-semibold ${c.fg()}`}>{p.title}</Text>
        <Text class={`text-sm ${c.muted()}`}>{p.sub}</Text>
      </View>
      {p.children}
    </View>
  );
}

function Settings() {
  return (
    <Scroll>
      <View class="gap-4 pb-4">
        <Text class={`text-2xl font-bold ${c.fg()}`}>Settings</Text>
        <SettingRow title="Appearance" sub={`Current theme: ${dark() ? "Dark" : "Light"}`}>
          <Btn
            id="toggle-theme"
            role="switch"
            label={dark() ? "Dark mode: On" : "Dark mode: Off"}
            active={dark()}
            onPress={() => { setTheme(dark() ? "light" : "dark"); record(`Theme → ${theme()}`); }}
          />
        </SettingRow>
        <SettingRow title="Row density" sub={`Current: ${density() === "compact" ? "Compact" : "Comfortable"}`}>
          <Btn
            id="toggle-density"
            role="switch"
            label={density() === "compact" ? "Compact" : "Comfortable"}
            active={density() === "compact"}
            onPress={() => { setDensity(density() === "compact" ? "comfortable" : "compact"); record(`Density → ${density()}`); }}
          />
        </SettingRow>
        <SettingRow title="Default region" sub="Applied to the Overview filter on launch">
          <View testID="select-default-region" role="radiogroup" class="flex-row gap-2 flex-wrap">
            {REGIONS.map((r) => (
              <Btn
                id={`default-region-${r}`}
                role="radio"
                label={regionLabel(r)}
                active={defaultRegion() === r}
                onPress={() => { setDefaultRegion(r); setRegion(r); record(`Default region → ${regionLabel(r)}`); }}
              />
            ))}
          </View>
        </SettingRow>
        <SettingRow title="About / Build Info" sub="PocketLaunch 1.0.0 (NSH)">
          <View class="gap-2">
            <View class="flex-row gap-2 flex-wrap">
              <Text class={`text-sm ${c.muted()}`}>AppBench Season:</Text>
              <Text testID="about-season" role="text" class={`text-sm font-semibold ${c.fg()}`}>
                {() => data()?.seasonId ?? (loading() ? "Loading…" : "Unavailable")}
              </Text>
            </View>
            <View class="flex-row gap-2 flex-wrap">
              <Text class={`text-sm ${c.muted()}`}>Fixture URL:</Text>
              <Text testID="about-fixture-url" class={`text-sm font-semibold ${c.fg()}`}>{BASE_URL}</Text>
            </View>
          </View>
        </SettingRow>
      </View>
    </Scroll>
  );
}

const TABS: { id: "overview" | "activity" | "settings"; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Activity" },
  { id: "settings", label: "Settings" },
];

function openNewWindow() {
  try {
    const count = g.nsh?.windows?.count?.() ?? 1;
    if (count >= 3) return;
    (g.nsh?.openWindow || g.nsh?.windows?.open)?.();
  } catch (_) {}
}
try {
  g.nsh?.menu?.add?.({ menu: "File", label: "New Window", shortcut: "Cmd+N", action: openNewWindow });
} catch (_) {}

function App() {
  return (
    <View testID="app-root" class={`flex-1 flex-row ${c.bg()}`}>
      <View role="tablist" class={`w-48 p-3 gap-2 border-r ${c.side()}`}>
        <Text class={`text-lg font-bold px-2 py-3 ${c.fg()}`}>PocketLaunch</Text>
        {TABS.map((t) => (
          <View
            testID={`tab-${t.id}`}
            role="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: tab() === t.id }}
            onPress={() => { if (tab() !== t.id) { tab.set(t.id); record(`Tab → ${t.label}`); } }}
            class={`px-3 py-2 rounded-lg min-h-11 justify-center ${tab() === t.id ? c.accent() : ""}`}
          >
            <Text class={`text-sm font-semibold ${tab() === t.id ? "text-white" : c.fg()}`}>{t.label}</Text>
          </View>
        ))}
      </View>
      <View class="flex-1 p-6">
        {() => (tab() === "overview" ? <Overview /> : tab() === "activity" ? <Activity /> : <Settings />)}
      </View>
    </View>
  );
}

loadStatus();
mount(App);
