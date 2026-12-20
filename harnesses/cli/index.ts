#!/usr/bin/env bun
/**
 * AppBench Unified CLI
 *
 * Commands:
 *   validate                     Validate Season manifests, framework manifests, and app rubrics
 *   status                       Display framework admission lifecycle table (Tracked/Candidate/Blocked/Retired)
 *   plan --season <id> [--pilot] Compute the build/measurement matrix, cache keys, and estimated budget
 */

import { readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { computeBuildCacheKey, sha256Text } from "../authoring/cache";
import { buildInterleavedSchedule } from "../common/stats";

const REPO_ROOT = resolve(import.meta.dir, "../..");

interface FrameworkManifest {
  id: string;
  displayName: string;
  category: string;
  admissionState: "candidate" | "tracked" | "license-blocked" | "retired";
  pilotEligible?: boolean;
  multiProcessAccountingRequired?: boolean;
  upstreamRepoUrl: string | null;
  packageIdentity: string | null;
  licenseAudit: {
    spdx: string | null;
    allowsBenchmarkPublication: boolean | null;
    allowsReceiptRedistribution: boolean | null;
    status: "clear" | "pending" | "blocked";
    notes?: string;
  };
  platforms: string[];
  architecture: string;
  pinnedRelease: {
    version: string | null;
    channel: string;
    commitSha: string | null;
    verifiedAt: string | null;
  };
  starter: {
    path: string | null;
    plumbingOnlyAudited: boolean;
    buildCommands: Record<string, string>;
  };
  docs: {
    sources: string[];
    skillPath: string | null;
  };
}

interface Rubric {
  appId: string;
  specVersion: string;
  wave: number;
  layerAWeight: number;
  layerBWeight: number;
  testIds: Array<{ id: string; role: string; description: string; required?: boolean }>;
  criteria: Array<{
    id: string;
    layer: "A" | "B";
    priority: "P0" | "P1" | "P2";
    points: number;
    description: string;
  }>;
}

async function loadAllFrameworks(): Promise<FrameworkManifest[]> {
  const dir = join(REPO_ROOT, "frameworks");
  const entries = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
  const out: FrameworkManifest[] = [];
  for (const entry of entries) {
    const manifestPath = join(dir, entry.name, "framework.json");
    if (!existsSync(manifestPath)) continue;
    const data = (await Bun.file(manifestPath).json()) as FrameworkManifest;
    out.push(data);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

async function loadAllRubrics(): Promise<Array<{ rubric: Rubric; specText: string }>> {
  const dir = join(REPO_ROOT, "specs");
  const entries = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
  const out: Array<{ rubric: Rubric; specText: string }> = [];
  for (const entry of entries) {
    const rubricPath = join(dir, entry.name, "rubric.json");
    const specPath = join(dir, entry.name, "SPEC.md");
    if (!existsSync(rubricPath) || !existsSync(specPath)) continue;
    const rubric = (await Bun.file(rubricPath).json()) as Rubric;
    const specText = await Bun.file(specPath).text();
    out.push({ rubric, specText });
  }
  return out.sort((a, b) => a.rubric.appId.localeCompare(b.rubric.appId));
}

async function cmdValidate(): Promise<number> {
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Validate Season manifest
  const seasonPath = join(REPO_ROOT, "seasons/v2026.Q4.json");
  if (!existsSync(seasonPath)) {
    errors.push("Missing seasons/v2026.Q4.json");
  } else {
    const season = await Bun.file(seasonPath).json();
    const builderProviders = new Set([
      season.models.tier1Cheap.provider,
      season.models.tier2Frontier.provider,
      season.models.tier3Optimized.provider,
    ]);
    for (const judge of season.models.evaluatorPanel.judges) {
      if (builderProviders.has(judge.provider)) {
        errors.push(
          `Evaluator judge ${judge.label} (${judge.provider}) shares provider family with a builder model!`,
        );
      }
    }
    if (season.models.evaluatorPanel.minHumanCalibrationKappa < 0.8) {
      errors.push("Human calibration kappa floor must be >= 0.8");
    }
  }

  // 2. Validate Framework manifests
  const frameworks = await loadAllFrameworks();
  if (frameworks.length === 0) errors.push("No framework manifests found.");

  for (const fw of frameworks) {
    if (!/^[a-z0-9-]+$/.test(fw.id)) {
      errors.push(`Invalid framework id: ${fw.id}`);
    }
    if (fw.admissionState === "tracked") {
      if (!fw.upstreamRepoUrl || !fw.packageIdentity) {
        errors.push(`Tracked framework ${fw.id} missing upstreamRepoUrl or packageIdentity`);
      }
      if (fw.licenseAudit.status === "blocked") {
        errors.push(`Tracked framework ${fw.id} has blocked licenseAudit status`);
      }
      if (fw.licenseAudit.status === "pending") {
        warnings.push(`Tracked framework ${fw.id} still has pending licenseAudit (must clear before Season freeze)`);
      }
      if (!fw.starter.path) {
        errors.push(`Tracked framework ${fw.id} missing starter.path`);
      } else if (!existsSync(join(REPO_ROOT, fw.starter.path))) {
        warnings.push(`Starter directory not yet populated for tracked framework ${fw.id}: ${fw.starter.path}`);
      }
    }
    if (fw.admissionState === "candidate" && fw.pilotEligible) {
      errors.push(`Candidate framework ${fw.id} cannot be marked pilotEligible=true`);
    }
  }

  // 3. Validate App Specs & Rubrics
  const specs = await loadAllRubrics();
  if (specs.length === 0) errors.push("No app specs found.");

  for (const { rubric, specText } of specs) {
    const sumA = rubric.criteria.filter((c) => c.layer === "A").reduce((s, c) => s + c.points, 0);
    const sumB = rubric.criteria.filter((c) => c.layer === "B").reduce((s, c) => s + c.points, 0);
    if (sumA !== 60) {
      errors.push(`Spec ${rubric.appId} Layer A points sum to ${sumA}, expected 60`);
    }
    if (sumB !== 40) {
      errors.push(`Spec ${rubric.appId} Layer B points sum to ${sumB}, expected 40`);
    }
    if (Math.abs(rubric.layerAWeight + rubric.layerBWeight - 1.0) > 1e-9) {
      errors.push(`Spec ${rubric.appId} layer weights do not sum to 1.0`);
    }
    for (const tid of rubric.testIds) {
      if (!specText.includes(tid.id)) {
        errors.push(`Spec ${rubric.appId} rubric testId "${tid.id}" missing from SPEC.md`);
      }
    }
  }

  console.log(
    `Validated ${frameworks.length} framework manifests and ${specs.length} app specs (${errors.length} errors, ${warnings.length} warnings).`,
  );
  for (const w of warnings) console.log(`  WARN: ${w}`);
  for (const e of errors) console.error(`  ERR:  ${e}`);

  return errors.length === 0 ? 0 : 1;
}

async function cmdStatus(): Promise<number> {
  const frameworks = await loadAllFrameworks();
  const byState = {
    tracked: frameworks.filter((f) => f.admissionState === "tracked"),
    candidate: frameworks.filter((f) => f.admissionState === "candidate"),
    "license-blocked": frameworks.filter((f) => f.admissionState === "license-blocked"),
    retired: frameworks.filter((f) => f.admissionState === "retired"),
  };

  console.log(`\nAppBench Framework Registry (${frameworks.length} total)`);
  console.log(`  Tracked:         ${byState.tracked.length}`);
  console.log(`  Candidate:       ${byState.candidate.length}`);
  console.log(`  License-blocked: ${byState["license-blocked"].length}`);
  console.log(`  Retired:         ${byState.retired.length}\n`);

  for (const fw of frameworks) {
    const pilot = fw.pilotEligible ? "PILOT" : "     ";
    const lic = fw.licenseAudit.status.toUpperCase().padEnd(7);
    const plats = fw.platforms.length > 0 ? fw.platforms.join(",") : "(unverified)";
    console.log(
      `  [${fw.admissionState.padEnd(9)}] [${pilot}] [lic:${lic}] ${fw.id.padEnd(28)} ${plats}`,
    );
  }
  return 0;
}

async function cmdPlan(args: string[]): Promise<number> {
  const seasonIdx = args.indexOf("--season");
  const seasonId = seasonIdx >= 0 && args[seasonIdx + 1] ? args[seasonIdx + 1]! : "v2026.Q4";
  const pilotOnly = args.includes("--pilot");

  const season = await Bun.file(join(REPO_ROOT, `seasons/${seasonId}.json`)).json();
  const frameworks = await loadAllFrameworks();
  const specs = await loadAllRubrics();
  const rotatedHash = sha256Text(JSON.stringify(season.rotatedParameters));

  const tracked = frameworks.filter((f) => f.admissionState === "tracked" && (!pilotOnly || f.pilotEligible));
  const tiers: Array<"cheap-oneshot" | "good-oneshot" | "good-optimized"> = [
    "cheap-oneshot",
    "good-oneshot",
    "good-optimized",
  ];

  let totalCells = 0;
  let totalAiRuns = 0;

  console.log(`\nAppBench Execution Plan — Season ${seasonId} (${pilotOnly ? "Phase 1 Pilot" : "Full Tracked"})`);
  console.log(`  Tier 1 (cheap):    ${season.models.tier1Cheap.label}`);
  console.log(`  Tier 2/3 (good):   ${season.models.tier2Frontier.label}`);
  console.log(`  Evaluator panel:   ${season.models.evaluatorPanel.judges.map((j: { label: string }) => j.label).join(" + ")}`);
  console.log(`  Weekly soft cap:   $${season.budget.weeklySoftCapUsd} (hard: $${season.budget.weeklyHardCapUsd})\n`);

  for (const { rubric, specText } of specs) {
    if (pilotOnly && !season.pilotScope.apps.includes(rubric.appId)) continue;
    const specHash = sha256Text(specText);
    const allowedPlatforms: string[] = pilotOnly
      ? season.pilotScope.platforms[rubric.appId] ?? []
      : ["ios", "android", "macos", "windows", "web"];

    console.log(`App: ${rubric.appId} (v${rubric.specVersion})`);
    for (const platform of allowedPlatforms) {
      const eligible = tracked.filter((fw) => {
        if (!fw.platforms.includes(platform)) return false;
        if (pilotOnly && platform === "android") {
          return season.pilotScope.androidPilotFrameworks.includes(fw.id);
        }
        return true;
      });

      const schedule = buildInterleavedSchedule(
        eligible.map((e) => e.id),
        season.statistics.runtimeIterationsMin,
      );

      console.log(
        `  Platform ${platform.padEnd(7)} -> ${eligible.length} frameworks (${schedule.length} interleaved runtime trials)`,
      );

      for (const fw of eligible) {
        for (const tier of tiers) {
          totalCells++;
          const samples =
            tier === "cheap-oneshot"
              ? season.models.tier1Cheap.anchorSamples
              : tier === "good-oneshot"
                ? season.models.tier2Frontier.anchorSamples
                : 1;
          totalAiRuns += samples;
          const modelId =
            tier === "cheap-oneshot"
              ? season.models.tier1Cheap.snapshotId
              : season.models.tier2Frontier.snapshotId;
          const cacheKey = computeBuildCacheKey({
            seasonId,
            appId: rubric.appId,
            specVersion: rubric.specVersion,
            specSha256: specHash,
            frameworkId: fw.id,
            frameworkVersion: fw.pinnedRelease.version ?? "unpinned",
            starterSha256: sha256Text(fw.starter.path ?? "none"),
            docsSha256: sha256Text(fw.docs.sources.join("|")),
            platform,
            tier,
            modelSnapshotId: modelId,
            rotatedParamsSha256: rotatedHash,
          });
          if (args.includes("--verbose")) {
            console.log(`    ${fw.id.padEnd(28)} ${tier.padEnd(15)} samples=${samples} key=${cacheKey}`);
          }
        }
      }
    }
  }

  console.log(`\nSummary: ${totalCells} (app, platform, framework, tier) cells | ${totalAiRuns} total AI build attempts on cold season start.`);
  return 0;
}

const [, , command = "help", ...rest] = process.argv;

if (command === "validate") {
  process.exit(await cmdValidate());
} else if (command === "status") {
  process.exit(await cmdStatus());
} else if (command === "plan") {
  process.exit(await cmdPlan(rest));
} else {
  console.log("Usage: appbench <validate | status | plan [--season v2026.Q4] [--pilot] [--verbose]>");
  process.exit(0);
}
