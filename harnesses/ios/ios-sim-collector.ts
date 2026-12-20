/**
 * AppBench iOS Simulator Native App Measurement Collector (dev-diagnostic-simulator).
 *
 * Installs and launches real compiled Release `.app` bundles on the booted iOS Simulator
 * (e.g. NitroUI 0.5.0 Static Hermes + Starlight, Flutter iOS, Expo iOS), measuring:
 * - Uncompressed `.app` bundle size & zipped IPA-equivalent download size (MB)
 * - Cold launch time -> first live API request received by `fixture-server` (N repeated launches)
 * - Process-tree physical RSS & idle CPU % on the simulator process
 * - Clean simulator screenshot capture (`xcrun simctl io screenshot`) for blinded Layer B vision scoring!
 */

import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FixtureServerHandle } from "../../fixture-server/src/server";
import { sampleProcessTreePosix } from "../macos/process-tree";
import { summarizeDistribution, type DistributionSummary } from "../common/stats";

export interface IosSimBundleSize {
  appBundleBytes: number;
  zippedDownloadBytes: number;
  binaryBytes: number;
}

export interface IosSimBenchmarkMeasurement {
  simulatorUdid: string;
  bundleSize: IosSimBundleSize;
  coldLaunchToFirstApiMs: DistributionSummary | null;
  coldLaunchProcessReadyMs: DistributionSummary;
  memory: {
    postLaunchTotalRssMb: number;
    peakTotalRssMb: number;
    processCount: number;
  };
  cpu: {
    settledIdleCpuPct: number;
  };
  apiRequestCount: number;
  screenshots: Array<{ label: string; pngPath: string }>;
  auditSummary: { requestCount: number; totalBytes: number; pathsSample: string[] };
}

function directorySizeBytes(dir: string): number {
  let total = 0;
  function walk(cur: string) {
    if (!existsSync(cur)) return;
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st || entry.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) total += st.size;
    }
  }
  walk(dir);
  return total;
}

async function execQuiet(cmd: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { ok: code === 0, stdout, stderr };
}

export async function findBootedIosSimulator(): Promise<string> {
  const res = await execQuiet(["xcrun", "simctl", "list", "devices", "booted", "-j"]);
  if (res.ok) {
    try {
      const parsed = JSON.parse(res.stdout) as { devices: Record<string, Array<{ udid: string; state: string; name: string }>> };
      for (const list of Object.values(parsed.devices ?? {})) {
        const booted = list.find((d) => d.state === "Booted" && d.name.includes("iPhone"));
        if (booted) return booted.udid;
      }
      for (const list of Object.values(parsed.devices ?? {})) {
        const booted = list.find((d) => d.state === "Booted");
        if (booted) return booted.udid;
      }
    } catch {
      // fall through
    }
  }
  throw new Error("No booted iOS Simulator found. Boot a simulator first with `xcrun simctl boot <UDID>`.");
}

export async function runIosSimBenchmark(params: {
  appId: string;
  frameworkId: string;
  tier: string;
  appBundlePath: string;
  bundleId: string;
  executableName: string;
  fixtureServer: FixtureServerHandle;
  artifactsDir: string;
  iterations?: number;
  simulatorUdid?: string;
}): Promise<IosSimBenchmarkMeasurement> {
  mkdirSync(params.artifactsDir, { recursive: true });
  const udid = params.simulatorUdid ?? (await findBootedIosSimulator());

  // Auto-detect bundleId & executable from Info.plist if present (handles dynamic One/Exact/NSH bundle IDs)
  const plistPath = join(params.appBundlePath, "Info.plist");
  let bundleId = params.bundleId;
  let executableName = params.executableName;
  if (existsSync(plistPath)) {
    const idProbe = await execQuiet(["/usr/libexec/PlistBuddy", "-c", "Print :CFBundleIdentifier", plistPath]);
    if (idProbe.ok && idProbe.stdout.trim()) bundleId = idProbe.stdout.trim();
    const exeProbe = await execQuiet(["/usr/libexec/PlistBuddy", "-c", "Print :CFBundleExecutable", plistPath]);
    if (exeProbe.ok && exeProbe.stdout.trim()) executableName = exeProbe.stdout.trim();
  }

  // Measure bundle size + zipped payload
  const appBundleBytes = directorySizeBytes(params.appBundlePath);
  const exePath = join(params.appBundlePath, executableName);
  const binaryBytes = existsSync(exePath) ? statSync(exePath).size : 0;
  const zipPath = join(params.artifactsDir, "bundle.zip");
  await execQuiet(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", params.appBundlePath, zipPath]);
  const zippedDownloadBytes = existsSync(zipPath) ? statSync(zipPath).size : appBundleBytes;

  // Install the Release .app cleanly
  await execQuiet(["xcrun", "simctl", "terminate", udid, bundleId]);
  const installRes = await execQuiet(["xcrun", "simctl", "install", udid, params.appBundlePath]);
  if (!installRes.ok) {
    throw new Error(`simctl install failed: ${installRes.stderr}`);
  }

  const iterations = params.iterations ?? 7;
  const firstApiSamples: number[] = [];
  const processReadySamples: number[] = [];
  let postLaunchRssMb = 0;
  let peakRssMb = 0;
  let maxProcs = 1;
  let idleCpu = 0;
  let totalApiHits = 0;
  const screenshots: Array<{ label: string; pngPath: string }> = [];
  let lastAudit = { requestCount: 0, totalBytes: 0, pathsSample: [] as string[] };

  for (let i = 0; i < iterations; i++) {
    const nonce = `ios-${params.appId}-${params.frameworkId}-${params.tier}-${i}`;
    await execQuiet(["xcrun", "simctl", "terminate", udid, bundleId]);
    await Bun.sleep(150);

    const t0 = performance.now();
    const launchProc = Bun.spawn(
      ["xcrun", "simctl", "launch", udid, bundleId],
      {
        env: {
          ...process.env,
          SIMCTL_CHILD_APPBENCH_FIXTURE_BASE_URL: params.fixtureServer.baseUrl,
          SIMCTL_CHILD_APPBENCH_RUN_NONCE: nonce,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [stdout, , code] = await Promise.all([
      new Response(launchProc.stdout).text(),
      new Response(launchProc.stderr).text(),
      launchProc.exited,
    ]);
    const launchElapsed = performance.now() - t0;
    const pidMatch = /:\s*(\d+)/.exec(stdout);
    const pid = pidMatch ? Number.parseInt(pidMatch[1]!, 10) : 0;

    let sawApi = false;
    let firstApiMs = 0;
    let readyMs = launchElapsed;

    try {
      const deadline = performance.now() + 4500;
      while (performance.now() < deadline) {
        const audit = params.fixtureServer.getAuditLog(nonce);
        const anyAudit = audit.length > 0 ? audit : params.fixtureServer.getAuditLog();
        const recentAudit = anyAudit.filter((a) => Date.now() - a.timestampMs < 6000);
        if (!sawApi && recentAudit.length > 0) {
          sawApi = true;
          firstApiMs = performance.now() - t0;
          totalApiHits += recentAudit.length;
        }
        if (pid > 0) {
          const sample = await sampleProcessTreePosix(pid);
          if (sample.pids.length > 0 && sample.totalRssKb > 0) {
            const rssMb = Math.round((sample.totalRssKb / 1024) * 100) / 100;
            if (rssMb > peakRssMb) peakRssMb = rssMb;
            if (sample.pids.length > maxProcs) maxProcs = sample.pids.length;
            if (i === iterations - 1) postLaunchRssMb = rssMb;
          }
        }
        if (sawApi && performance.now() - t0 > 1200) break;
        await Bun.sleep(60);
      }

      if (i === iterations - 1) {
        // Capture screenshot for blinded vision judge + sample settled idle CPU
        await Bun.sleep(1000);
        const shotPath = join(params.artifactsDir, "01-initial.png");
        const shot = await execQuiet(["xcrun", "simctl", "io", udid, "screenshot", shotPath]);
        if (shot.ok && existsSync(shotPath)) {
          screenshots.push({ label: "01-initial", pngPath: shotPath });
        }
        if (pid > 0) {
          const settled = await sampleProcessTreePosix(pid);
          idleCpu = Math.round(settled.totalCpuPct * 10) / 10;
          const rssMb = Math.round((settled.totalRssKb / 1024) * 100) / 100;
          if (rssMb > 0) postLaunchRssMb = rssMb;
          if (rssMb > peakRssMb) peakRssMb = rssMb;
        }
        const rawAudit = params.fixtureServer.getAuditLog(nonce);
        const fallbackAudit = rawAudit.length > 0
          ? rawAudit
          : params.fixtureServer.getAuditLog().filter((a) => Date.now() - a.timestampMs < 15_000);
        lastAudit = {
          requestCount: fallbackAudit.length,
          totalBytes: fallbackAudit.reduce((s, r) => s + r.responseBytes, 0),
          pathsSample: [...new Set(fallbackAudit.map((r) => r.path))].slice(0, 10),
        };
      }
    } finally {
      await execQuiet(["xcrun", "simctl", "terminate", udid, bundleId]);
    }

    processReadySamples.push(Math.round(readyMs * 10) / 10);
    if (sawApi) firstApiSamples.push(Math.round(firstApiMs * 10) / 10);
    await Bun.sleep(150);
  }

  return {
    simulatorUdid: udid,
    bundleSize: { appBundleBytes, zippedDownloadBytes, binaryBytes },
    coldLaunchToFirstApiMs: firstApiSamples.length > 0 ? summarizeDistribution(firstApiSamples, { resamples: 1000 }) : null,
    coldLaunchProcessReadyMs: summarizeDistribution(processReadySamples, { resamples: 1000 }),
    memory: {
      postLaunchTotalRssMb: postLaunchRssMb,
      peakTotalRssMb: peakRssMb,
      processCount: maxProcs,
    },
    cpu: {
      settledIdleCpuPct: idleCpu,
    },
    apiRequestCount: totalApiHits,
    screenshots,
    auditSummary: lastAudit,
  };
}
