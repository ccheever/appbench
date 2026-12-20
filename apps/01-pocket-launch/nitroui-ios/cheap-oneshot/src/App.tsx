import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, ScrollView, ScrollViewContent, TapGestureRecognizer, useSafeAreaInsets } from "nitro-ui-renderer";

const FIXTURE_BASE_URL = "http://127.0.0.1:4747";
const NONCE = "ios-nitroui";

type SvcState = "operational" | "degraded" | "maintenance";
type SvcItem = { id: string; service: string; region: string; state: SvcState; latencyMs: number; uptimePct: number; updatedAt: string };
type StatusResp = { generatedAt: string; seasonId: string; summary: { operational: number; degraded: number; maintenance: number }; items: SvcItem[] };

const REGIONS = ["All", "us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];

function tid(id: string): any { return { testID: id, testId: id, accessibilityLabel: id }; }

function load(key: string, fb: string): string {
  try {
    const g: any = globalThis as any;
    const v = g?.localStorage?.getItem?.(key);
    if (typeof v === "string" && v.length > 0) return v;
  } catch {}
  return fb;
}
function save(key: string, val: string) {
  try { (globalThis as any)?.localStorage?.setItem?.(key, val); } catch {}
}

function TapButton({ onPress, children, style, layout, id }: { onPress: () => void; children: React.ReactNode; style?: any; layout?: any; id?: string }) {
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => onPressRef.current();
    return [tap];
  }, []);
  const extra: any = id ? tid(id) : {};
  return <View {...extra} layout={layout} style={style} gestureRecognizers={recognizers}>{children}</View>;
}

function pillColors(state: SvcState, dark: boolean): { bg: string; fg: string } {
  if (state === "operational") return dark ? { bg: "#bbf7d0", fg: "#052e16" } : { bg: "#dcfce7", fg: "#14532d" };
  if (state === "degraded") return dark ? { bg: "#fde68a", fg: "#451a03" } : { bg: "#fef3c7", fg: "#92400e" };
  return dark ? { bg: "#fecaca", fg: "#450a0a" } : { bg: "#fee2e2", fg: "#7f1d1d" };
}

export function App() {
  const insets = useSafeAreaInsets() as any;
  const topPad = (insets?.top ?? 0) as number;
  const botPad = (insets?.bottom ?? 0) as number;
  const [tab, setTab] = useState<"overview" | "activity" | "settings">("overview");
  const [theme, setTheme] = useState<string>(() => load("pl-theme", "light"));
  const [region, setRegion] = useState<string>(() => load("pl-region", "All"));
  const [density, setDensity] = useState<string>(() => load("pl-density", "comfortable"));
  const [data, setData] = useState<StatusResp | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [ping, setPing] = useState<number>(0);
  const [log, setLog] = useState<string[]>(["Session started"]);
  const logN = useRef(1);
  const dark = theme === "dark";
  const compact = density === "compact";

  const bg = dark ? "#0f172a" : "#f8fafc";
  const cardBg = dark ? "#1e293b" : "#ffffff";
  const fg = dark ? "#f1f5f9" : "#0f172a";
  const sub = dark ? "#cbd5e1" : "#475569";
  const border = dark ? "#334155" : "#e2e8f0";
  const accent = dark ? "#38bdf8" : "#0284c7";
  const tabBg = dark ? "#1e293b" : "#ffffff";

  function addLog(msg: string) {
    logN.current += 1;
    const entry = "#" + logN.current + " " + msg;
    setLog((p) => [entry, ...p].slice(0, 60));
  }

  async function fetchStatus(isManual: boolean) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(FIXTURE_BASE_URL + "/api/v1/pocket/status", { headers: { "X-AppBench-Run-Nonce": NONCE } });
      const json = (await res.json()) as StatusResp;
      setData(json);
      if (isManual) addLog("Manual refresh ok (" + String(json.items.length) + " services)");
    } catch (e: any) {
      setError("Failed to load status. Check fixture.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchStatus(false); }, []);

  function switchTab(t: "overview" | "activity" | "settings") {
    setTab(t);
    addLog("Switched to " + t);
  }
  function pickRegion(r: string) {
    setRegion(r);
    save("pl-region", r);
    addLog("Filter changed to " + r);
  }
  function toggleTheme() {
    const n = dark ? "light" : "dark";
    setTheme(n);
    save("pl-theme", n);
    addLog("Theme toggled to " + n);
  }
  function toggleDensity() {
    const n = compact ? "comfortable" : "compact";
    setDensity(n);
    save("pl-density", n);
    addLog("Density toggled to " + n);
  }
  function doPing() {
    const n = ping + 1;
    setPing(n);
    addLog("Ping check #" + String(n));
  }

  const items = data?.items ?? [];
  const filtered = region === "All" ? items : items.filter((i) => i.region === region);
  const rowPad = compact ? 8 : 16;

  return (
    <View {...tid("app-root")} layout={{ flex: 1, paddingTop: topPad }} style={{ background: bg }}>
      <View layout={{ flex: 1 }}>
        {tab === "overview" && (
          <View layout={{ flex: 1 }}>
            <View layout={{ padding: 16, paddingBottom: 8 }}>
              <Text fontSize={24} fontWeight="bold" color={fg}>PocketLaunch</Text>
              {data && <Text fontSize={12} fontWeight="regular" color={sub}>{"Updated " + data.generatedAt}</Text>}
            </View>
            <View layout={{ flexDirection: "row", gap: 10, padding: 16, paddingTop: 8 }}>
              <View layout={{ flex: 1, padding: 12, alignItems: "center" }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={12} fontWeight="bold" color={sub}>OPERATIONAL</Text>
                <Text fontSize={26} fontWeight="bold" color={dark ? "#4ade80" : "#15803d"} {...tid("kpi-operational")}>{String(data?.summary.operational ?? 0)}</Text>
              </View>
              <View layout={{ flex: 1, padding: 12, alignItems: "center" }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={12} fontWeight="bold" color={sub}>DEGRADED</Text>
                <Text fontSize={26} fontWeight="bold" color={dark ? "#facc15" : "#a16207"} {...tid("kpi-degraded")}>{String(data?.summary.degraded ?? 0)}</Text>
              </View>
              <View layout={{ flex: 1, padding: 12, alignItems: "center" }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={12} fontWeight="bold" color={sub}>MAINT.</Text>
                <Text fontSize={26} fontWeight="bold" color={dark ? "#fca5a5" : "#b91c1c"} {...tid("kpi-maintenance")}>{String(data?.summary.maintenance ?? 0)}</Text>
              </View>
            </View>
            <View layout={{ flexDirection: "row", gap: 8, padding: 16, paddingTop: 0, paddingBottom: 8 }}>
              {REGIONS.slice(0, 3).map((r) => {
                const id = r === "All" ? "filter-region-all" : "filter-region-" + r;
                const active = region === r;
                return (
                  <TapButton key={r} id={id} onPress={() => pickRegion(r)}
                    layout={{ paddingVertical: 10, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" }}
                    style={{ background: active ? accent : cardBg, cornerRadius: 20, borderColor: active ? accent : border }}>
                    <Text fontSize={13} fontWeight="bold" color={active ? "#ffffff" : fg}>{r}</Text>
                  </TapButton>
                );
              })}
            </View>
            <View layout={{ flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
              {REGIONS.slice(3).map((r) => {
                const active = region === r;
                return (
                  <TapButton key={r} onPress={() => pickRegion(r)}
                    layout={{ paddingVertical: 10, paddingHorizontal: 12, justifyContent: "center", alignItems: "center" }}
                    style={{ background: active ? accent : cardBg, cornerRadius: 20, borderColor: active ? accent : border }}>
                    <Text fontSize={13} fontWeight="bold" color={active ? "#ffffff" : fg}>{r}</Text>
                  </TapButton>
                );
              })}
              <TapButton id="btn-refresh" onPress={() => fetchStatus(true)}
                layout={{ paddingVertical: 10, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" }}
                style={{ background: accent, cornerRadius: 20, borderColor: accent }}>
                <Text fontSize={13} fontWeight="bold" color="#ffffff">{loading ? "Loading..." : "Refresh"}</Text>
              </TapButton>
            </View>
            {error !== "" && <Text fontSize={13} fontWeight="regular" color="#ef4444">{"  " + error}</Text>}
            <ScrollView {...tid("service-list")} layout={{ flex: 1 }}>
              <ScrollViewContent layout={{ padding: 16, paddingTop: 4, gap: 10 }}>
                {filtered.map((s) => {
                  const pc = pillColors(s.state, dark);
                  return (
                    <View key={s.id} {...tid("service-row-" + s.id)} layout={{ padding: rowPad, gap: 6 }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                      <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                        <Text fontSize={16} fontWeight="bold" color={fg}>{s.service}</Text>
                        <View layout={{ paddingVertical: 6, paddingHorizontal: 10 }} style={{ background: pc.bg, cornerRadius: 12 }}>
                          <Text fontSize={11} fontWeight="bold" color={pc.fg}>{s.state}</Text>
                        </View>
                      </View>
                      <View layout={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                        <Text fontSize={13} fontWeight="regular" color={sub}>{s.region}</Text>
                        <Text fontSize={13} fontWeight="regular" color={sub}>{String(s.latencyMs) + " ms  •  " + String(s.uptimePct) + "%"}</Text>
                      </View>
                      <Text fontSize={11} fontWeight="regular" color={sub}>{s.updatedAt}</Text>
                    </View>
                  );
                })}
                {filtered.length === 0 && !loading && <Text fontSize={14} fontWeight="regular" color={sub}>No services in this region.</Text>}
              </ScrollViewContent>
            </ScrollView>
          </View>
        )}

        {tab === "activity" && (
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ padding: 16, gap: 12 }}>
              <Text fontSize={24} fontWeight="bold" color={fg}>Activity</Text>
              <View layout={{ padding: 16, gap: 8, alignItems: "center" }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={14} fontWeight="regular" color={sub}>Ping checks performed</Text>
                <Text fontSize={34} fontWeight="bold" color={fg} {...tid("ping-count")}>{String(ping)}</Text>
                <TapButton id="btn-ping-check" onPress={doPing}
                  layout={{ paddingVertical: 12, paddingHorizontal: 24, justifyContent: "center", alignItems: "center" }}
                  style={{ background: accent, cornerRadius: 12 }}>
                  <Text fontSize={16} fontWeight="bold" color="#ffffff">Ping Check</Text>
                </TapButton>
              </View>
              <Text fontSize={16} fontWeight="bold" color={fg}>Interaction log</Text>
              {log.map((e, i) => (
                <View key={String(i)} layout={{ padding: 12 }} style={{ background: cardBg, cornerRadius: 10, borderColor: border }}>
                  <Text fontSize={13} fontWeight="regular" color={fg}>{e}</Text>
                </View>
              ))}
            </ScrollViewContent>
          </ScrollView>
        )}

        {tab === "settings" && (
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ padding: 16, gap: 12 }}>
              <Text fontSize={24} fontWeight="bold" color={fg}>Settings</Text>
              <View layout={{ padding: 16, gap: 8 }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={15} fontWeight="bold" color={fg}>{"Appearance (" + theme + ")"}</Text>
                <TapButton id="toggle-theme" onPress={toggleTheme}
                  layout={{ paddingVertical: 12, paddingHorizontal: 16, justifyContent: "center", alignItems: "center" }}
                  style={{ background: accent, cornerRadius: 10 }}>
                  <Text fontSize={15} fontWeight="bold" color="#ffffff">{"Switch to " + (dark ? "Light" : "Dark")}</Text>
                </TapButton>
              </View>
              <View layout={{ padding: 16, gap: 8 }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={15} fontWeight="bold" color={fg}>{"Row density (" + density + ")"}</Text>
                <TapButton id="toggle-density" onPress={toggleDensity}
                  layout={{ paddingVertical: 12, paddingHorizontal: 16, justifyContent: "center", alignItems: "center" }}
                  style={{ background: cardBg, cornerRadius: 10, borderColor: accent }}>
                  <Text fontSize={15} fontWeight="bold" color={accent}>Toggle Compact / Comfortable</Text>
                </TapButton>
                <View layout={{ padding: rowPad }} style={{ background: bg, cornerRadius: 8, borderColor: border }}>
                  <Text fontSize={13} fontWeight="regular" color={sub}>{"Preview row padding: " + (compact ? "compact" : "comfortable")}</Text>
                </View>
              </View>
              <View {...tid("select-default-region")} layout={{ padding: 16, gap: 8 }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={15} fontWeight="bold" color={fg}>{"Default region (" + region + ")"}</Text>
                <View layout={{ flexDirection: "row", gap: 8 }}>
                  {REGIONS.map((r) => (
                    <TapButton key={r} onPress={() => pickRegion(r)}
                      layout={{ paddingVertical: 10, paddingHorizontal: 10, justifyContent: "center", alignItems: "center" }}
                      style={{ background: region === r ? accent : bg, cornerRadius: 8, borderColor: region === r ? accent : border }}>
                      <Text fontSize={12} fontWeight="bold" color={region === r ? "#ffffff" : fg}>{r}</Text>
                    </TapButton>
                  ))}
                </View>
              </View>
              <View layout={{ padding: 16, gap: 6 }} style={{ background: cardBg, cornerRadius: 12, borderColor: border }}>
                <Text fontSize={15} fontWeight="bold" color={fg}>About / Build Info</Text>
                <Text fontSize={13} fontWeight="regular" color={fg} {...tid("about-season")}>{"Season: " + (data ? data.seasonId : "loading...")}</Text>
                <Text fontSize={13} fontWeight="regular" color={sub}>{"Fixture: " + FIXTURE_BASE_URL}</Text>
                <Text fontSize={13} fontWeight="regular" color={sub}>App: 01-pocket-launch v1.0.0</Text>
              </View>
            </ScrollViewContent>
          </ScrollView>
        )}
      </View>

      <View layout={{ flexDirection: "row", paddingBottom: botPad, paddingTop: 8, paddingHorizontal: 8, gap: 8 }} style={{ background: tabBg, borderColor: border }}>
        <TapButton id="tab-overview" onPress={() => switchTab("overview")}
          layout={{ flex: 1, paddingVertical: 12, justifyContent: "center", alignItems: "center" }}
          style={{ background: tab === "overview" ? accent : tabBg, cornerRadius: 10 }}>
          <Text fontSize={14} fontWeight="bold" color={tab === "overview" ? "#ffffff" : fg}>Overview</Text>
        </TapButton>
        <TapButton id="tab-activity" onPress={() => switchTab("activity")}
          layout={{ flex: 1, paddingVertical: 12, justifyContent: "center", alignItems: "center" }}
          style={{ background: tab === "activity" ? accent : tabBg, cornerRadius: 10 }}>
          <Text fontSize={14} fontWeight="bold" color={tab === "activity" ? "#ffffff" : fg}>Activity</Text>
        </TapButton>
        <TapButton id="tab-settings" onPress={() => switchTab("settings")}
          layout={{ flex: 1, paddingVertical: 12, justifyContent: "center", alignItems: "center" }}
          style={{ background: tab === "settings" ? accent : tabBg, cornerRadius: 10 }}>
          <Text fontSize={14} fontWeight="bold" color={tab === "settings" ? "#ffffff" : fg}>Settings</Text>
        </TapButton>
      </View>
    </View>
  );
}
