// Pure helpers invoked as `resource` calls from app.contract (LLP 1208).

type StatusItem = {
  id: string;
  service: string;
  region: string;
  state: string;
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
};

type StatusPayload = { generatedAt: string; seasonId: string; items: StatusItem[] };

type RowView = {
  id: string;
  service: string;
  region: string;
  stateLabel: string;
  latencyLabel: string;
  uptimeLabel: string;
  updatedLabel: string;
};

type RowList = { rows: RowView[]; count: number; total: number; label: string; generatedLabel: string };
type LogEntry = { id: string; seq: string; kind: string; detail: string };
type ActivityView = { entries: LogEntry[]; total: number };

const MAX_LOG = 40;

function stamp(iso: string): string {
  if (!iso || iso.length < 16) return iso || "";
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export function buildRows(payload: StatusPayload | null | undefined, region: string): RowList {
  const items: StatusItem[] = payload && payload.items ? payload.items : [];
  const all = region === "all";
  const rows: RowView[] = [];
  for (const it of items) {
    if (!all && it.region !== region) continue;
    rows.push({
      id: it.id,
      service: it.service,
      region: it.region,
      stateLabel: it.state,
      latencyLabel: `${it.latencyMs} ms`,
      uptimeLabel: `${it.uptimePct}%`,
      updatedLabel: `Updated ${stamp(it.updatedAt)}`,
    });
  }
  return {
    rows,
    count: rows.length,
    total: items.length,
    label: `${rows.length} of ${items.length} services · ${all ? "all regions" : region}`,
    generatedLabel: payload && payload.generatedAt ? `Generated ${stamp(payload.generatedAt)}` : "",
  };
}

export function activityView(logText: string): ActivityView {
  const parts = (logText || "").split("|").filter((p) => p.length > 0);
  const total = parts.length;
  const start = total > MAX_LOG ? total - MAX_LOG : 0;
  const entries: LogEntry[] = [];
  for (let i = total - 1; i >= start; i--) {
    const p = parts[i];
    const idx = p.indexOf(":");
    entries.push({
      id: `log-${i + 1}`,
      seq: `#${i + 1}`,
      kind: idx >= 0 ? p.slice(0, idx) : "event",
      detail: idx >= 0 ? p.slice(idx + 1) : p,
    });
  }
  return { entries, total };
}
