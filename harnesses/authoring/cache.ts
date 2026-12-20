/**
 * Content-addressed build cache key generator (METHODOLOGY.md §7).
 * Guarantees AI builds regenerate ONLY when inputs change:
 * (app spec hash, framework pinned version, starter template hash, docs pack hash,
 *  tier, immutable model snapshot ID, season rotated parameter hash).
 */

import { createHash } from "node:crypto";

export interface BuildCacheInputs {
  seasonId: string;
  appId: string;
  specVersion: string;
  specSha256: string;
  frameworkId: string;
  frameworkVersion: string;
  starterSha256: string;
  docsSha256: string;
  platform: string;
  tier: "cheap-oneshot" | "good-oneshot" | "good-optimized";
  modelSnapshotId: string;
  rotatedParamsSha256: string;
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function computeBuildCacheKey(inputs: BuildCacheInputs): string {
  const canonical = JSON.stringify({
    seasonId: inputs.seasonId,
    appId: inputs.appId,
    specVersion: inputs.specVersion,
    specSha256: inputs.specSha256,
    frameworkId: inputs.frameworkId,
    frameworkVersion: inputs.frameworkVersion,
    starterSha256: inputs.starterSha256,
    docsSha256: inputs.docsSha256,
    platform: inputs.platform,
    tier: inputs.tier,
    modelSnapshotId: inputs.modelSnapshotId,
    rotatedParamsSha256: inputs.rotatedParamsSha256,
  });
  return sha256Text(canonical).slice(0, 24);
}
