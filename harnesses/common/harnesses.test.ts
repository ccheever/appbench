import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildInterleavedSchedule,
  compareDistributions,
  summarizeDistribution,
} from "../common/stats";
import { computeBuildCacheKey, sha256Text } from "../authoring/cache";
import { computeCohensKappa, evaluateQualification } from "../evaluator/scoring";
import { DeviceLeaseStore } from "../common/device-lease";

describe("AppBench statistical engine", () => {
  test("detects clear win when CIs are disjoint and >= 5% practical margin", () => {
    const fast = [118, 120, 121, 119, 122, 120, 118, 121, 120, 119];
    const slow = [210, 215, 212, 218, 211, 214, 213, 216, 212, 215];
    const res = compareDistributions(fast, slow, {
      lowerIsBetter: true,
      practicalRelativeMargin: 0.05,
      metricFloor: 5.0,
      resamples: 1000,
    });
    expect(res.verdict).toBe("WIN_A");
    expect(res.ciDisjoint).toBe(true);
    expect(res.exceedsPracticalMargin).toBe(true);
  });

  test("marks statistically negligible difference as TIE", () => {
    const a = [100.1, 100.4, 99.8, 100.2, 100.0, 99.9, 100.3, 100.1, 100.0, 99.9];
    const b = [100.2, 100.5, 99.9, 100.3, 100.1, 100.0, 100.2, 100.0, 100.1, 100.2];
    const res = compareDistributions(a, b, {
      lowerIsBetter: true,
      practicalRelativeMargin: 0.05,
      metricFloor: 5.0,
      resamples: 1000,
    });
    expect(res.verdict).toBe("TIE");
  });

  test("marks noisy wide-CI difference as INSUFFICIENT_EVIDENCE", () => {
    const a = [100, 150, 90, 180, 110, 160, 95, 175, 105, 140];
    const b = [120, 170, 105, 195, 130, 185, 115, 190, 125, 165];
    const res = compareDistributions(a, b, {
      lowerIsBetter: true,
      practicalRelativeMargin: 0.05,
      metricFloor: 5.0,
      resamples: 1000,
    });
    expect(res.verdict).toBe("INSUFFICIENT_EVIDENCE");
  });

  test("interleaved schedule balances framework counts", () => {
    const sched = buildInterleavedSchedule(["exact3", "uikit", "one-v3"], 10, 7);
    expect(sched.length).toBe(30);
    expect(sched.filter((x) => x === "exact3").length).toBe(10);
    expect(sched.filter((x) => x === "uikit").length).toBe(10);
    expect(sched.filter((x) => x === "one-v3").length).toBe(10);
  });

  test("summarizeDistribution computes valid percentiles", () => {
    const s = summarizeDistribution([10, 20, 30, 40, 50, 60, 70, 80, 90, 100], { resamples: 500 });
    expect(s.median).toBe(55);
    expect(s.min).toBe(10);
    expect(s.max).toBe(100);
    expect(s.ci95Low).toBeLessThanOrEqual(s.median);
    expect(s.ci95High).toBeGreaterThanOrEqual(s.median);
  });
});

describe("AppBench cache keys & qualification gate", () => {
  test("cache key changes when any input changes and is deterministic otherwise", () => {
    const base = {
      seasonId: "v2026.Q4",
      appId: "01-pocket-launch",
      specVersion: "1.0.0",
      specSha256: sha256Text("spec"),
      frameworkId: "exact3-contract-ts-ibx-rust",
      frameworkVersion: "0.9.0",
      starterSha256: sha256Text("starter"),
      docsSha256: sha256Text("docs"),
      platform: "ios",
      tier: "good-oneshot" as const,
      modelSnapshotId: "claude-opus-5-5-20261201",
      rotatedParamsSha256: sha256Text("seed"),
    };
    const k1 = computeBuildCacheKey(base);
    const k2 = computeBuildCacheKey({ ...base });
    const k3 = computeBuildCacheKey({ ...base, frameworkVersion: "0.9.1" });
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  test("qualifies >= 90% with all P0 passing and cohesive 2-judge panel", () => {
    const res = evaluateQualification({
      layerACriteria: [
        { criterionId: "A1", layer: "A", priority: "P0", maxPoints: 30, awardedPoints: 30 },
        { criterionId: "A2", layer: "A", priority: "P0", maxPoints: 30, awardedPoints: 30 },
      ],
      layerBJudges: [
        { judgeId: "openai", modelSnapshotId: "gpt-v", totalLayerBScorePct: 92, criteria: [] },
        { judgeId: "gemini", modelSnapshotId: "gem-v", totalLayerBScorePct: 88, criteria: [] },
      ],
    });
    expect(res.qualification).toBe("QUALIFIED");
    expect(res.totalPct).toBe(96);
    expect(res.requiresHumanAdjudication).toBe(false);
  });

  test("withholds Layer B and blocks qualification when judge split > 15 pts", () => {
    const res = evaluateQualification({
      layerACriteria: [
        { criterionId: "A1", layer: "A", priority: "P0", maxPoints: 60, awardedPoints: 60 },
      ],
      layerBJudges: [
        { judgeId: "openai", modelSnapshotId: "gpt-v", totalLayerBScorePct: 95, criteria: [] },
        { judgeId: "gemini", modelSnapshotId: "gem-v", totalLayerBScorePct: 70, criteria: [] },
      ],
    });
    expect(res.requiresHumanAdjudication).toBe(true);
    expect(res.layerBPct).toBeNull();
    expect(res.qualification).toBe("PARTIAL");
  });

  test("computes Cohen's kappa accurately for human judge calibration", () => {
    const human = [true, true, true, false, false, true, false, true, true, false];
    const judge = [true, true, true, false, false, true, false, true, false, false];
    const kappa = computeCohensKappa(human, judge);
    expect(kappa).toBeGreaterThanOrEqual(0.8);
  });
});

describe("Physical device lease serialization", () => {
  test("prevents concurrent owners from leasing the same device", () => {
    const dir = mkdtempSync(join(tmpdir(), "appbench-lease-"));
    try {
      const store = new DeviceLeaseStore(join(dir, "leases.sqlite"));
      const l1 = store.acquire("ios-flagship-120hz", "weekly-cadence-a");
      expect(l1).not.toBeNull();
      const l2 = store.acquire("ios-flagship-120hz", "ondemand-cadence-b");
      expect(l2).toBeNull();
      expect(store.release("ios-flagship-120hz", "weekly-cadence-a")).toBe(true);
      const l3 = store.acquire("ios-flagship-120hz", "ondemand-cadence-b");
      expect(l3).not.toBeNull();
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
