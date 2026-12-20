// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as `resource` calls from app.contract (unused exports are refused by exact-ts-build).

type StatusItem = {
  id: string;
  service: string;
  region: string;
  state: string;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};

type StatusPayload = {
  generatedAt: string;
  seasonId: string;
  items: StatusItem[];
};

type RowView = {
  id: string;
  service: string;
  region: string;
  stateLabel: string;
  latencyLabel: string;
  uptimeLabel: string;
  updatedLabel: string;
};

type RowList = {
  rows: RowView[];
  count: number;
  total: number;
  label: string;
  generatedLabel: string;
};

type LogEntry = { id: string; seq: string; kind: string; detail: string };
type ActivityView = { entries: LogEntry[]; total: number };

function stamp(iso: string): string {
  if (!iso || iso.length < 16) return iso || "";
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function buildRows(payload: StatusPayload | null | undefined, region: string): RowList {
  const items: StatusItem[] = payload && payload.items ? payload.items : [];
  const matching = items.filter((it) => region === "all" || it.region === region);
  const rows: RowView[] = matching.map((it) => ({
    id: it.id,
    service: it.service,
    region: it.region,
    stateLabel: it.state,
    latencyLabel: `${it.latencyMs} ms`,
    uptimeLabel: `${it.uptimePct}%`,
    updatedLabel: `Updated ${stamp(it.updatedAt)}`,
  }));
  const scope = region === "all" ? "all regions" : region;
  return {
    rows,
    count: rows.length,
    total: items.length,
    label: `${rows.length} of ${items.length} services · ${scope}`,
    generatedLabel: payload && payload.generatedAt ? `Generated ${stamp(payload.generatedAt)}` : "",
  };
}

export function activityView(logText: string): ActivityView {
  const parts = (logText || "").split("|").filter((p) => p.length > 0);
  const entries: LogEntry[] = parts.map((p, i) => {
    const idx = p.indexOf(":");
    const kind = idx >= 0 ? p.slice(0, idx) : "event";
    const detail = idx >= 0 ? p.slice(idx + 1) : p;
    return { id: `log-${i + 1}`, seq: `#${i + 1}`, kind, detail };
  });
  return { entries: entries.slice().reverse(), total: entries.length };
}
