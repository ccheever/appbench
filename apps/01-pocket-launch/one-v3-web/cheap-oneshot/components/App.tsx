export function getAppBenchEnv(): { fixtureBaseUrl: string; runNonce: string } {
  if (typeof window !== "undefined") {
    const sp = new URLSearchParams(window.location.search);
    return {
      fixtureBaseUrl: sp.get("fixtureBaseUrl") ?? "http://127.0.0.1:4747",
      runNonce: sp.get("runNonce") ?? "dev-local",
    };
  }
  return {
    fixtureBaseUrl: "http://127.0.0.1:4747",
    runNonce: "dev-local",
  };
}

import { useCallback, useEffect, useRef, useState } from "react";

type ServiceState = "operational" | "degraded" | "maintenance";

interface StatusItem {
  id: string;
  service: string;
  region: string;
  state: ServiceState;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
}

interface StatusPayload {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: StatusItem[];
}

type TabId = "overview" | "activity" | "settings";
type Theme = "light" | "dark";
type Density = "comfortable" | "compact";

const REGIONS = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
const FILTERS = ["All", ...REGIONS];

function readStored(key: string, fallback: string): string {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const v = window.localStorage.getItem(key);
      if (v !== null && v !== "") return v;
    }
  } catch {
    /* ignore */
  }
  return fallback;
}

export default function App() {
  const [env] = useState(getAppBenchEnv);
  const fixtureBaseUrl = env.fixtureBaseUrl;
  const runNonce = env.runNonce;

  const [theme, setTheme] = useState<Theme>(() => {
    const v = readStored("pl-theme", "light");
    return v === "dark" ? "dark" : "light";
  });
  const [density, setDensity] = useState<Density>(() => {
    const v = readStored("pl-density", "comfortable");
    return v === "compact" ? "compact" : "comfortable";
  });
  const [defaultRegion, setDefaultRegion] = useState<string>(() => {
    const v = readStored("pl-default-region", "All");
    return FILTERS.includes(v) ? v : "All";
  });
  const [regionFilter, setRegionFilter] = useState<string>(() => {
    const v = readStored("pl-default-region", "All");
    return FILTERS.includes(v) ? v : "All";
  });
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [data, setData] = useState<StatusPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [pingCount, setPingCount] = useState<number>(0);
  const [log, setLog] = useState<string[]>([]);
  const logSeq = useRef(1);
  const dataRef = useRef<StatusPayload | null>(null);
  dataRef.current = data;

  const appendLog = useCallback((message: string) => {
    const n = logSeq.current++;
    setLog((prev) => [...prev, `#${n} — ${message}`]);
  }, []);

  const fetchStatus = useCallback(
    async (reason: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, {
          headers: { "X-AppBench-Run-Nonce": runNonce },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as StatusPayload;
        setData(json);
        if (reason === "manual") {
          appendLog(`Manual refresh completed (season ${json.seasonId})`);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load status");
      } finally {
        setLoading(false);
      }
    },
    [fixtureBaseUrl, runNonce, appendLog]
  );

  useEffect(() => {
    fetchStatus("initial");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixtureBaseUrl]);

  useEffect(() => {
    try {
      window.localStorage.setItem("pl-theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem("pl-density", density);
    } catch {
      /* ignore */
    }
  }, [density]);

  useEffect(() => {
    try {
      window.localStorage.setItem("pl-default-region", defaultRegion);
    } catch {
      /* ignore */
    }
  }, [defaultRegion]);

  const dark = theme === "dark";
  const compact = density === "compact";

  const palette = dark
    ? {
        bg: "#0b1220",
        surface: "#151f32",
        surface2: "#1e2a44",
        border: "#334155",
        text: "#f8fafc",
        muted: "#cbd5e1",
        accent: "#38bdf8",
        chipActiveBg: "#38bdf8",
        chipActiveText: "#082f49",
      }
    : {
        bg: "#f1f5f9",
        surface: "#ffffff",
        surface2: "#f8fafc",
        border: "#cbd5e1",
        text: "#0f172a",
        muted: "#334155",
        accent: "#0369a1",
        chipActiveBg: "#0369a1",
        chipActiveText: "#ffffff",
      };

  const pillStyle = (state: ServiceState): React.CSSProperties => {
    if (state === "operational") {
      return dark
        ? { backgroundColor: "#052e16", color: "#bbf7d0", border: "1px solid #16a34a" }
        : { backgroundColor: "#dcfce7", color: "#14532d", border: "1px solid #16a34a" };
    }
    if (state === "degraded") {
      return dark
        ? { backgroundColor: "#451a03", color: "#fde68a", border: "1px solid #d97706" }
        : { backgroundColor: "#fef3c7", color: "#78350f", border: "1px solid #d97706" };
    }
    return dark
      ? { backgroundColor: "#1e1b4b", color: "#ddd6fe", border: "1px solid #7c3aed" }
      : { backgroundColor: "#ede9fe", color: "#4c1d95", border: "1px solid #7c3aed" };
  };

  const handleTab = (t: TabId) => {
    setActiveTab(t);
    appendLog(`Switched to ${t} tab`);
  };

  const handleFilter = (r: string) => {
    setRegionFilter(r);
    appendLog(`Filter changed to ${r}`);
  };

  const handleTheme = () => {
    const next: Theme = dark ? "light" : "dark";
    setTheme(next);
    appendLog(`Theme toggled to ${next}`);
  };

  const handleDensity = () => {
    const next: Density = compact ? "comfortable" : "compact";
    setDensity(next);
    appendLog(`Density toggled to ${next}`);
  };

  const handlePing = () => {
    const next = pingCount + 1;
    setPingCount(next);
    appendLog(`Ping check #${next}`);
  };

  const handleRefresh = () => {
    appendLog("Manual refresh triggered");
    void fetchStatus("manual");
  };

  const filteredItems =
    regionFilter === "All" || !data
      ? (data?.items ?? [])
      : data.items.filter((i) => i.region === regionFilter);

  const rowPadding = compact ? "6px 12px" : "16px 14px";

  return (
    <main
      data-testid="app-root"
      style={{
        minHeight: "100vh",
        backgroundColor: palette.bg,
        color: palette.text,
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        margin: 0,
      }}
    >
      <header
        style={{
          backgroundColor: palette.surface,
          borderBottom: `1px solid ${palette.border}`,
          padding: "16px 20px 12px",
          position: "sticky",
          top: 0,
          zIndex: 10,
        }}
      >
        <div
          style={{
            maxWidth: 960,
            margin: "0 auto",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: -0.3 }}>
              PocketLaunch
            </h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: palette.muted }}>
              {data ? `Generated at ${data.generatedAt}` : "Loading status…"}
            </p>
          </div>
          <nav
            aria-label="Primary"
            style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
          >
            <button
              data-testid="tab-overview"
              onClick={() => handleTab("overview")}
              aria-selected={activeTab === "overview"}
              style={{
                minHeight: 44,
                minWidth: 44,
                padding: "10px 16px",
                borderRadius: 999,
                border: `1px solid ${palette.border}`,
                cursor: "pointer",
                fontWeight: 700,
                fontSize: 14,
                backgroundColor: activeTab === "overview" ? palette.chipActiveBg : palette.surface2,
                color: activeTab === "overview" ? palette.chipActiveText : palette.text,
              }}
            >
              Overview
            </button>
            <button
              data-testid="tab-activity"
              onClick={() => handleTab("activity")}
              aria-selected={activeTab === "activity"}
              style={{
                minHeight: 44,
                minWidth: 44,
                padding: "10px 16px",
                borderRadius: 999,
                border: `1px solid ${palette.border}`,
                cursor: "pointer",
                fontWeight: 700,
                fontSize: 14,
                backgroundColor: activeTab === "activity" ? palette.chipActiveBg : palette.surface2,
                color: activeTab === "activity" ? palette.chipActiveText : palette.text,
              }}
            >
              Activity
            </button>
            <button
              data-testid="tab-settings"
              onClick={() => handleTab("settings")}
              aria-selected={activeTab === "settings"}
              style={{
                minHeight: 44,
                minWidth: 44,
                padding: "10px 16px",
                borderRadius: 999,
                border: `1px solid ${palette.border}`,
                cursor: "pointer",
                fontWeight: 700,
                fontSize: 14,
                backgroundColor: activeTab === "settings" ? palette.chipActiveBg : palette.surface2,
                color: activeTab === "settings" ? palette.chipActiveText : palette.text,
              }}
            >
              Settings
            </button>
          </nav>
        </div>
      </header>

      <div style={{ maxWidth: 960, margin: "0 auto", padding: "20px 16px 48px" }}>
        {activeTab === "overview" && (
          <section aria-label="Overview">
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${palette.border}`,
                  borderRadius: 12,
                  padding: "14px 16px",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: palette.muted }}>
                  Operational
                </div>
                <div
                  data-testid="kpi-operational"
                  style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.2 }}
                >
                  {data ? String(data.summary.operational) : "—"}
                </div>
              </div>
              <div
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${palette.border}`,
                  borderRadius: 12,
                  padding: "14px 16px",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: palette.muted }}>
                  Degraded
                </div>
                <div
                  data-testid="kpi-degraded"
                  style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.2 }}
                >
                  {data ? String(data.summary.degraded) : "—"}
                </div>
              </div>
              <div
                style={{
                  backgroundColor: palette.surface,
                  border: `1px solid ${palette.border}`,
                  borderRadius: 12,
                  padding: "14px 16px",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, color: palette.muted }}>
                  Maintenance
                </div>
                <div
                  data-testid="kpi-maintenance"
                  style={{ fontSize: 30, fontWeight: 800, lineHeight: 1.2 }}
                >
                  {data ? String(data.summary.maintenance) : "—"}
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 12,
              }}
              role="group"
              aria-label="Region filter"
            >
              {FILTERS.map((r) => {
                const active = regionFilter === r;
                const testId =
                  r === "All"
                    ? "filter-region-all"
                    : r === "us-west-2"
                      ? "filter-region-us-west-2"
                      : r === "us-east-1"
                        ? "filter-region-us-east-1"
                        : r === "eu-central-1"
                          ? "filter-region-eu-central-1"
                          : "filter-region-ap-northeast-1";
                return (
                  <button
                    key={r}
                    data-testid={testId}
                    onClick={() => handleFilter(r)}
                    aria-pressed={active}
                    style={{
                      minHeight: 44,
                      minWidth: 44,
                      padding: "10px 14px",
                      borderRadius: 999,
                      border: `1px solid ${palette.border}`,
                      backgroundColor: active ? palette.chipActiveBg : palette.surface,
                      color: active ? palette.chipActiveText : palette.text,
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    {r}
                  </button>
                );
              })}
              <span style={{ flex: 1 }} />
              <button
                data-testid="btn-refresh"
                onClick={handleRefresh}
                disabled={loading && !data}
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  padding: "10px 18px",
                  borderRadius: 10,
                  border: `1px solid ${palette.border}`,
                  backgroundColor: palette.surface,
                  color: palette.text,
                  fontWeight: 800,
                  fontSize: 14,
                  cursor: "pointer",
                  opacity: loading && !data ? 0.6 : 1,
                }}
              >
                {loading ? "Refreshing…" : "Refresh"}
              </button>
            </div>

            {loading && (
              <p
                data-testid="loading-indicator"
                role="status"
                style={{ color: palette.muted, fontSize: 14, fontWeight: 600 }}
              >
                Loading status…
              </p>
            )}
            {error && (
              <p role="alert" style={{ color: dark ? "#fecaca" : "#991b1b", fontSize: 14 }}>
                Error: {error}
              </p>
            )}

            <div
              data-testid="service-list"
              role="list"
              aria-label="Service status list"
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                maxHeight: 560,
                overflowY: "auto",
                padding: 4,
              }}
            >
              {filteredItems.map((item) => (
                <article
                  key={item.id}
                  data-testid={`service-row-${item.id}`}
                  role="listitem"
                  style={{
                    backgroundColor: palette.surface,
                    border: `1px solid ${palette.border}`,
                    borderRadius: 12,
                    padding: rowPadding,
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontWeight: 800, fontSize: 15 }}>{item.service}</span>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        border: `1px solid ${palette.border}`,
                        borderRadius: 999,
                        padding: "4px 10px",
                        color: palette.muted,
                        backgroundColor: palette.surface2,
                      }}
                    >
                      {item.region}
                    </span>
                    <span style={{ flex: 1 }} />
                    <span
                      style={{
                        ...pillStyle(item.state),
                        fontSize: 12,
                        fontWeight: 800,
                        borderRadius: 999,
                        padding: "6px 12px",
                        textTransform: "uppercase",
                        letterSpacing: 0.4,
                      }}
                    >
                      {item.state}
                    </span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 16,
                      flexWrap: "wrap",
                      fontSize: 14,
                      color: palette.muted,
                    }}
                  >
                    <span>
                      Latency:{" "}
                      <strong style={{ color: palette.text }}>{item.latencyMs} ms</strong>
                    </span>
                    <span>
                      Uptime:{" "}
                      <strong style={{ color: palette.text }}>{item.uptimePct}%</strong>
                    </span>
                    <span style={{ fontSize: 12 }}>Updated: {item.updatedAt}</span>
                  </div>
                </article>
              ))}
              {!loading && filteredItems.length === 0 && (
                <p style={{ color: palette.muted }}>No services match this filter.</p>
              )}
            </div>
            {data && (
              <p style={{ fontSize: 12, color: palette.muted, marginTop: 12 }}>
                Season {data.seasonId} · {filteredItems.length} of {data.items.length} services
                shown
              </p>
            )}
          </section>
        )}

        {activeTab === "activity" && (
          <section aria-label="Activity">
            <div
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
                borderRadius: 12,
                padding: 16,
                marginBottom: 12,
                display: "flex",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ flex: 1, minWidth: 180 }}>
                <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>Ping Check</h2>
                <p style={{ margin: 0, fontSize: 13, color: palette.muted }}>
                  Tap to measure interaction-to-paint latency.
                </p>
              </div>
              <div
                data-testid="ping-count"
                aria-live="polite"
                style={{ fontSize: 28, fontWeight: 800, minWidth: 44, textAlign: "center" }}
              >
                {String(pingCount)}
              </div>
              <button
                data-testid="btn-ping-check"
                onClick={handlePing}
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  padding: "12px 20px",
                  borderRadius: 10,
                  border: "none",
                  backgroundColor: dark ? "#38bdf8" : "#0369a1",
                  color: dark ? "#082f49" : "#ffffff",
                  fontWeight: 800,
                  fontSize: 15,
                  cursor: "pointer",
                }}
              >
                Ping Check
              </button>
            </div>

            <div
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
                borderRadius: 12,
                padding: 16,
              }}
            >
              <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>Interaction Log</h2>
              {log.length === 0 ? (
                <p style={{ color: palette.muted, fontSize: 14, margin: 0 }}>
                  No activity yet. Switch tabs, change filters, or run a ping check.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 6 }}>
                  {log.map((entry, idx) => (
                    <li key={idx} style={{ fontSize: 14 }}>
                      {entry}
                    </li>
                  ))}
                </ul>
              )}
              {data && (
                <p style={{ fontSize: 12, color: palette.muted, marginBottom: 0 }}>
                  Server time reference: {data.generatedAt} · Season {data.seasonId}
                </p>
              )}
            </div>
          </section>
        )}

        {activeTab === "settings" && (
          <section aria-label="Settings">
            <div
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
                borderRadius: 12,
                padding: 16,
                marginBottom: 12,
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 18 }}>Preferences</h2>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>
                    Theme: {dark ? "Dark" : "Light"}
                  </div>
                  <div style={{ fontSize: 13, color: palette.muted }}>
                    Persisted across restarts
                  </div>
                </div>
                <button
                  data-testid="toggle-theme"
                  role="switch"
                  aria-checked={dark}
                  onClick={handleTheme}
                  style={{
                    minHeight: 44,
                    minWidth: 44,
                    padding: "10px 18px",
                    borderRadius: 999,
                    border: `1px solid ${palette.border}`,
                    backgroundColor: dark ? "#38bdf8" : "#0f172a",
                    color: dark ? "#082f49" : "#ffffff",
                    fontWeight: 800,
                    fontSize: 14,
                    cursor: "pointer",
                  }}
                >
                  {dark ? "Switch to Light" : "Switch to Dark"}
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>Row density</div>
                  <div style={{ fontSize: 13, color: palette.muted }}>
                    Current: {compact ? "Compact" : "Comfortable"}
                  </div>
                </div>
                <button
                  data-testid="toggle-density"
                  role="switch"
                  aria-checked={compact}
                  onClick={handleDensity}
                  style={{
                    minHeight: 44,
                    minWidth: 44,
                    padding: "10px 18px",
                    borderRadius: 999,
                    border: `1px solid ${palette.border}`,
                    backgroundColor: palette.surface2,
                    color: palette.text,
                    fontWeight: 800,
                    fontSize: 14,
                    cursor: "pointer",
                  }}
                >
                  {compact ? "Comfortable" : "Compact"}
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <label htmlFor="default-region" style={{ fontWeight: 800, fontSize: 15 }}>
                  Default region
                </label>
                <select
                  id="default-region"
                  data-testid="select-default-region"
                  value={defaultRegion}
                  onChange={(e) => {
                    setDefaultRegion(e.target.value);
                    appendLog(`Default region set to ${e.target.value}`);
                  }}
                  style={{
                    minHeight: 44,
                    padding: "10px 14px",
                    borderRadius: 10,
                    border: `1px solid ${palette.border}`,
                    backgroundColor: palette.surface2,
                    color: palette.text,
                    fontSize: 14,
                    fontWeight: 700,
                  }}
                >
                  {FILTERS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div
              style={{
                backgroundColor: palette.surface,
                border: `1px solid ${palette.border}`,
                borderRadius: 12,
                padding: 16,
              }}
            >
              <h2 style={{ margin: "0 0 8px", fontSize: 18 }}>About / Build Info</h2>
              <p style={{ margin: "4px 0", fontSize: 14 }}>
                AppBench Season:{" "}
                <strong data-testid="about-season">{data ? data.seasonId : "—"}</strong>
              </p>
              <p
                style={{
                  margin: "4px 0",
                  fontSize: 13,
                  color: palette.muted,
                  wordBreak: "break-all",
                }}
              >
                Fixture URL: {fixtureBaseUrl}
              </p>
              {data && (
                <p style={{ margin: "4px 0", fontSize: 13, color: palette.muted }}>
                  Generated at: {data.generatedAt}
                </p>
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
