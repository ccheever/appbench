/**
 * AppBench Two-Layer Correctness Scorer & Qualification Gate (METHODOLOGY.md §5).
 *
 * - Layer A (60%): Deterministic black-box UI & fixture-server audit checks
 * - Layer B (40%): Blinded two-family multi-modal vision judge panel
 *   - Disagreement > 15 pts withholds Layer B and flags human adjudication
 *   - Calibration helper computes Cohen's kappa against a human gold set (requires >= 0.8)
 */

export interface CriterionScore {
  criterionId: string;
  layer: "A" | "B";
  priority: "P0" | "P1" | "P2";
  maxPoints: number;
  awardedPoints: number;
  evidenceRef?: string;
}

export interface JudgePanelSubmission {
  judgeId: string;
  modelSnapshotId: string;
  totalLayerBScorePct: number;
  criteria: CriterionScore[];
}

export interface CorrectnessEvaluationResult {
  qualification: "QUALIFIED" | "PARTIAL" | "FAILED";
  totalPct: number;
  layerAPct: number;
  layerBPct: number | null;
  judgeSplitPts: number | null;
  requiresHumanAdjudication: boolean;
  p0Passed: number;
  p0Total: number;
  reasons: string[];
}

export function evaluateQualification(params: {
  layerACriteria: CriterionScore[];
  layerBJudges: JudgePanelSubmission[];
  layerAWeight?: number;
  layerBWeight?: number;
  qualificationMinScore?: number;
  maxJudgeSplitPoints?: number;
}): CorrectnessEvaluationResult {
  const weightA = params.layerAWeight ?? 0.6;
  const weightB = params.layerBWeight ?? 0.4;
  const minScore = params.qualificationMinScore ?? 90.0;
  const maxSplit = params.maxJudgeSplitPoints ?? 15.0;

  const maxA = params.layerACriteria.reduce((s, c) => s + c.maxPoints, 0);
  const gotA = params.layerACriteria.reduce((s, c) => s + c.awardedPoints, 0);
  const layerAPct = maxA > 0 ? (gotA / maxA) * 100 : 0;

  const p0Items = params.layerACriteria.filter((c) => c.priority === "P0");
  const p0Total = p0Items.length;
  const p0Passed = p0Items.filter((c) => c.awardedPoints >= c.maxPoints).length;

  const reasons: string[] = [];
  let layerBPct: number | null = null;
  let judgeSplitPts: number | null = null;
  let requiresHumanAdjudication = false;

  if (params.layerBJudges.length >= 2) {
    const scores = params.layerBJudges.map((j) => j.totalLayerBScorePct);
    const minJ = Math.min(...scores);
    const maxJ = Math.max(...scores);
    judgeSplitPts = Math.round((maxJ - minJ) * 100) / 100;

    if (judgeSplitPts > maxSplit) {
      requiresHumanAdjudication = true;
      layerBPct = null;
      reasons.push(
        `Layer B judge split (${judgeSplitPts} pts) exceeds max allowed (${maxSplit} pts); withheld pending human adjudication.`,
      );
    } else {
      layerBPct = scores.reduce((s, v) => s + v, 0) / scores.length;
    }
  } else if (params.layerBJudges.length === 1) {
    requiresHumanAdjudication = true;
    layerBPct = params.layerBJudges[0]!.totalLayerBScorePct;
    reasons.push("Only 1 Layer B judge present; 2-family panel required for public qualification.");
  } else {
    requiresHumanAdjudication = true;
    reasons.push("Layer B judge panel missing.");
  }

  const totalPct =
    layerBPct === null ? layerAPct * weightA : layerAPct * weightA + layerBPct * weightB;
  const roundedTotal = Math.round(totalPct * 100) / 100;

  if (p0Passed < p0Total) {
    reasons.push(`Failed ${p0Total - p0Passed}/${p0Total} Critical P0 journeys.`);
  }

  let qualification: "QUALIFIED" | "PARTIAL" | "FAILED";
  if (
    !requiresHumanAdjudication &&
    layerBPct !== null &&
    p0Passed === p0Total &&
    roundedTotal >= minScore
  ) {
    qualification = "QUALIFIED";
  } else if (roundedTotal >= 60.0) {
    qualification = "PARTIAL";
  } else {
    qualification = "FAILED";
  }

  return {
    qualification,
    totalPct: roundedTotal,
    layerAPct: Math.round(layerAPct * 100) / 100,
    layerBPct: layerBPct === null ? null : Math.round(layerBPct * 100) / 100,
    judgeSplitPts,
    requiresHumanAdjudication,
    p0Passed,
    p0Total,
    reasons,
  };
}

/**
 * Computes binary Cohen's kappa between human gold labels and LLM judge labels
 * to enforce the Phase 1 human calibration gate (kappa >= 0.80).
 */
export function computeCohensKappa(
  humanPass: readonly boolean[],
  judgePass: readonly boolean[],
): number {
  if (humanPass.length !== judgePass.length || humanPass.length === 0) {
    throw new Error("Label arrays must be non-empty and of equal length");
  }
  const n = humanPass.length;
  let tp = 0;
  let tn = 0;
  let fp = 0;
  let fn = 0;
  for (let i = 0; i < n; i++) {
    const h = humanPass[i]!;
    const j = judgePass[i]!;
    if (h && j) tp++;
    else if (!h && !j) tn++;
    else if (!h && j) fp++;
    else fn++;
  }
  const po = (tp + tn) / n;
  const pe = ((tp + fn) * (tp + fp) + (fp + tn) * (fn + tn)) / (n * n);
  if (Math.abs(1 - pe) < 1e-12) return po === 1 ? 1 : 0;
  return (po - pe) / (1 - pe);
}
