/**
 * AppBench macOS Native App Measurement Collector.
 *
 * Launches real compiled `.app` bundles (AppKit, SwiftUI, One v3 macOS, NSH macOS, Electron)
 * directly on the macOS host against `fixture-server`, measuring:
 * - Uncompressed `.app` bundle size & zipped download size (MB)
 * - Cold launch time -> first live API request received by `fixture-server` (N repeated launches)
 * - Full process-tree physical RSS & CPU (summing main + renderer + GPU + helper PIDs)
 * - Idle CPU % after 5 s settle
 * - Clean PID termination strictly on the PID we spawned (LLP 0309 hygiene — never pkill by name).
 */

import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FixtureServerHandle } from "../../fixture-server/src/server";
import { sampleProcessTreePosix } from "./process-tree";
import { summarizeDistribution, type DistributionSummary } from "../common/stats";

export interface MacOsBundleSize {
  appBundleBytes: number;
  zippedDownloadBytes: number;
  binaryBytes: number;
}

export interface MacOsBenchmarkMeasurement {
  bundleSize: MacOsBundleSize;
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
  screenshotPath: string | null;
}

function directorySizeBytes(dir: string): number {
  let total = 0;
  function walk(cur: string) {
    if (!existsSync(cur)) return;
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, entry.name);
      const st = statSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (entry.isSymbolicLink()) continue;
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) total += st.size;
    }
  }
  walk(dir);
  return total;
}

export async function measureMacOsBundleSize(appBundlePath: string, executableRelPath: string, tmpDir: string): Promise<MacOsBundleSize> {
  mkdirSync(tmpDir, { recursive: true });
  const appBundleBytes = directorySizeBytes(appBundlePath);
  const exePath = join(appBundlePath, executableRelPath);
  const binaryBytes = existsSync(exePath) ? statSync(exePath).size : 0;
  const zipPath = join(tmpDir, "bundle.zip");
  const zipProc = Bun.spawn(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", appBundlePath, zipPath], {
    stdout: "pipe",
    stderr: "pipe",
  });
  await zipProc.exited;
  const zippedDownloadBytes = existsSync(zipPath) ? statSync(zipPath).size : appBundleBytes;
  return { appBundleBytes, zippedDownloadBytes, binaryBytes };
}

export async function runMacOsNativeBenchmark(params: {
  appId: string;
  frameworkId: string;
  tier: string;
  appBundlePath: string;
  executableRelPath: string;
  fixtureServer: FixtureServerHandle;
  artifactsDir: string;
  iterations?: number;
}): Promise<MacOsBenchmarkMeasurement> {
  mkdirSync(params.artifactsDir, { recursive: true });
  const bundleSize = await measureMacOsBundleSize(
    params.appBundlePath,
    params.executableRelPath,
    join(params.artifactsDir, "size-tmp"),
  );

  const exePath = join(params.appBundlePath, params.executableRelPath);
  const iterations = params.iterations ?? 7;
  const firstApiSamples: number[] = [];
  const processReadySamples: number[] = [];
  let postLaunchRssMb = 0;
  let peakRssMb = 0;
  let maxProcs = 1;
  let idleCpu = 0;
  let apiRequestCount = 0;

  for (let i = 0; i < iterations; i++) {
    const nonce = `macos-${params.appId}-${params.frameworkId}-${params.tier}-${i}`;
    const t0 = performance.now();
    const child = Bun.spawn([exePath], {
      env: {
        ...process.env,
        APPBENCH_FIXTURE_BASE_URL: params.fixtureServer.baseUrl,
        APPBENCH_RUN_NONCE: nonce,
      },
      stdout: "pipe",
      stderr: "pipe",
    });

    const pid = child.pid;
    let sawApi = false;
    let firstApiMs = 0;
    let readyMs = 0;

    try {
      // Poll up to 4.5s for first API request & process-tree RSS stabilization
      const deadline = performance.now() + 4500;
      const launchEpochMs = Date.now();
      while (performance.now() < deadline) {
        const auditNonce = params.fixtureServer.getAuditLog(nonce);
        const auditRecent = params.fixtureServer
          .getAuditLog()
          .filter((a) => a.timestampMs >= launchEpochMs - 20);
        const hits = auditNonce.length > 0 ? auditNonce : auditRecent;
        if (!sawApi && hits.length > 0) {
          sawApi = true;
          firstApiMs = Math.round((performance.now() - t0) * 100) / 100;
        }
        const tree = await sampleProcessTreePosix(pid);
        if (readyMs === 0 && tree.totalRssKb > 1024) {
          readyMs = Math.round((performance.now() - t0) * 100) / 100;
        }
        const rssMb = Math.round((tree.totalRssKb / 1024) * 100) / 100;
        if (rssMb > peakRssMb) peakRssMb = rssMb;
        if (tree.pids.length > maxProcs) maxProcs = tree.pids.length;

        if (sawApi && performance.now() - t0 > 1200) break;
        if (!sawApi && performance.now() - t0 > 2600) break;
        await Bun.sleep(60);
      }

      if (sawApi) firstApiSamples.push(firstApiMs);
      processReadySamples.push(readyMs || Math.round((performance.now() - t0) * 100) / 100);

      // On the last iteration, let settle for 3s to measure idle CPU & settled process-tree RSS
      if (i === iterations - 1) {
        await Bun.sleep(3000);
        const settled = await sampleProcessTreePosix(pid);
        postLaunchRssMb = Math.round((settled.totalRssKb / 1024) * 100) / 100;
        if (postLaunchRssMb > peakRssMb) peakRssMb = postLaunchRssMb;
        if (settled.pids.length > maxProcs) maxProcs = settled.pids.length;
        idleCpu = settled.totalCpuPct;
        const recent = params.fixtureServer.getAuditLog().filter((a) => a.timestampMs >= launchEpochMs - 20);
        apiRequestCount = recent.length;
      }
    } finally {
      // Strict LLP 0309 cleanup: kill only descendants of OUR recorded PID
      try {
        const tree = await sampleProcessTreePosix(pid);
        for (const childPid of tree.pids.reverse()) {
          try {
            process.kill(childPid, "SIGTERM");
          } catch {
            // already exited
          }
        }
        await Bun.sleep(150);
        try {
          child.kill("SIGKILL");
        } catch {
          // already exited
        }
      } catch {
        // ignore
      }
    }
    await Bun.sleep(250);
  }

  return {
    bundleSize,
    coldLaunchToFirstApiMs:
      firstApiSamples.length > 0 ? summarizeDistribution(firstApiSamples, { resamples: 1000 }) : null,
    coldLaunchProcessReadyMs: summarizeDistribution(processReadySamples, { resamples: 1000 }),
    memory: {
      postLaunchTotalRssMb: postLaunchRssMb,
      peakTotalRssMb: peakRssMb,
      processCount: maxProcs,
    },
    cpu: {
      settledIdleCpuPct: idleCpu,
    },
    apiRequestCount,
    screenshotPath: null,
  };
}
