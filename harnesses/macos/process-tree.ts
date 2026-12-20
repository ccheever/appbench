/**
 * Cross-platform macOS & process-tree measurement helpers (METHODOLOGY.md §6.2).
 * Sums physical memory & CPU across an entire process tree (essential for Electron,
 * Tauri, and WebView-based desktop apps so helper/renderer/GPU processes are never omitted).
 */

export interface ProcessTreeSample {
  rootPid: number;
  pids: number[];
  totalRssKb: number;
  totalCpuPct: number;
  timestampMs: number;
}

/**
 * Collects all descendant PIDs of rootPid via `ps` and aggregates RSS (KB) and %CPU.
 * Intended for macOS / Linux desktop DUTs; Windows uses Job Objects in harnesses/windows/.
 */
export async function sampleProcessTreePosix(rootPid: number): Promise<ProcessTreeSample> {
  const proc = Bun.spawn(["ps", "-axo", "pid=,ppid=,rss=,%cpu="], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const output = await new Response(proc.stdout).text();
  await proc.exited;

  const childrenByParent = new Map<number, number[]>();
  const statsByPid = new Map<number, { rssKb: number; cpuPct: number }>();

  for (const rawLine of output.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const pid = Number.parseInt(parts[0]!, 10);
    const ppid = Number.parseInt(parts[1]!, 10);
    const rssKb = Number.parseInt(parts[2]!, 10);
    const cpuPct = Number.parseFloat(parts[3]!);
    if (!Number.isFinite(pid) || !Number.isFinite(ppid)) continue;

    statsByPid.set(pid, {
      rssKb: Number.isFinite(rssKb) ? rssKb : 0,
      cpuPct: Number.isFinite(cpuPct) ? cpuPct : 0,
    });
    const list = childrenByParent.get(ppid) ?? [];
    list.push(pid);
    childrenByParent.set(ppid, list);
  }

  const visited = new Set<number>();
  const queue = [rootPid];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    if (!statsByPid.has(current)) continue;
    visited.add(current);
    for (const child of childrenByParent.get(current) ?? []) {
      queue.push(child);
    }
  }

  let totalRssKb = 0;
  let totalCpuPct = 0;
  for (const pid of visited) {
    const s = statsByPid.get(pid);
    if (s) {
      totalRssKb += s.rssKb;
      totalCpuPct += s.cpuPct;
    }
  }

  return {
    rootPid,
    pids: [...visited],
    totalRssKb,
    totalCpuPct: Math.round(totalCpuPct * 100) / 100,
    timestampMs: Date.now(),
  };
}
