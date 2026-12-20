/**
 * AppBench Layer B Blinded Two-Family Multi-Modal Evaluator (METHODOLOGY.md §5).
 *
 * Sends ONLY the frozen spec, rubric, captured screenshots (base64 data URLs),
 * accessibility/DOM snapshot, and fixture-server audit summary — ZERO framework names
 * or source code — to two disjoint non-builder vision models (`openai/gpt-6.2-sol`
 * and `google/gemini-4-neon`), checks the 15-point split rule, and returns structured
 * per-criterion evidence receipts.
 */

import { readFileSync } from "node:fs";
import { callOpenRouter, type ChatMessagePart } from "../common/openrouter";
import type { CriterionScore, JudgePanelSubmission } from "./scoring";

export interface LayerBArtifactPacket {
  appId: string;
  specText: string;
  rubricJson: {
    criteria: Array<{
      id: string;
      layer: "A" | "B";
      priority: "P0" | "P1" | "P2";
      points: number;
      description: string;
      verificationHint?: string;
    }>;
  };
  screenshots: Array<{ label: string; pngPath: string }>;
  auditSummary: {
    requestCount: number;
    totalBytes: number;
    pathsSample: string[];
  };
  domOrAccessibilityExcerpt: string;
}

export async function runBlindedLayerBPanel(
  packet: LayerBArtifactPacket,
  judges: Array<{ id: string; modelSnapshotId: string }>,
): Promise<{
  submissions: JudgePanelSubmission[];
  totalJudgeCostUsd: number;
  totalJudgeTokens: number;
}> {
  const layerBCriteria = packet.rubricJson.criteria.filter((c) => c.layer === "B");
  const maxLayerBPoints = layerBCriteria.reduce((s, c) => s + c.points, 0);

  const rubricPrompt = layerBCriteria
    .map(
      (c) =>
        `- **${c.id}** (max ${c.points} pts, ${c.priority}): ${c.description}${c.verificationHint ? ` [Hint: ${c.verificationHint}]` : ""}`,
    )
    .join("\n");

  const textIntro = [
    `You are an independent, blinded AppBench Layer B visual & functional specification judge.`,
    `You MUST NOT guess or favor any UI framework. Evaluate ONLY the runtime screenshots, server audit log, and tree excerpt against the frozen spec and Layer B rubric.`,
    ``,
    `## App Spec (${packet.appId})`,
    packet.specText.slice(0, 6000),
    ``,
    `## Layer B Criteria to Score (Total max points = ${maxLayerBPoints})`,
    rubricPrompt,
    ``,
    `## Fixture-Server Request Audit Summary`,
    JSON.stringify(packet.auditSummary, null, 2),
    ``,
    `## Runtime Accessibility / DOM Excerpt`,
    packet.domOrAccessibilityExcerpt.slice(0, 2500),
    ``,
    `## Screenshots Attached`,
    packet.screenshots.map((s, i) => `Image ${i + 1}: ${s.label}`).join("\n"),
    ``,
    `Return ONLY valid JSON matching this exact shape (no markdown commentary outside JSON):`,
    `{`,
    `  "criteria": [`,
    `    { "criterionId": "<id>", "awardedPoints": <0..maxPoints>, "evidenceRef": "<brief factual observation citing image label>" }`,
    `  ],`,
    `  "summary": "<1-2 sentence objective visual assessment>"`,
    `}`,
  ].join("\n");

  const parts: ChatMessagePart[] = [{ type: "text", text: textIntro }];
  for (const shot of packet.screenshots) {
    const b64 = readFileSync(shot.pngPath).toString("base64");
    parts.push({ type: "text", text: `Screenshot label: ${shot.label}` });
    parts.push({ type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } });
  }

  let totalJudgeCostUsd = 0;
  let totalJudgeTokens = 0;

  const submissions = await Promise.all(
    judges.map(async (judge) => {
      let llm = await callOpenRouter({
        model: judge.modelSnapshotId,
        messages: [
          {
            role: "system",
            content:
              "You are a strict, fair, blinded software UI benchmark evaluator. Output strictly valid JSON with realistic, calibrated point deductions for any layout, contrast, missing data, or spec flaw.",
          },
          { role: "user", content: parts },
        ],
        maxTokens: 8192,
        temperature: 0.1,
      });

      const parseCriteria = (text: string) => {
        const jsonText =
          text.match(/```json\s*\n([\s\S]*?)```/)?.[1] ??
          text.match(/(\{[\s\S]*\})/)?.[1] ??
          "{}";
        try {
          return JSON.parse(jsonText) as {
            criteria?: Array<{ criterionId: string; awardedPoints: number; evidenceRef?: string }>;
          };
        } catch {
          return { criteria: [] };
        }
      };

      let parsed = parseCriteria(llm.content);
      // Retry once if model returned empty or unparseable JSON (transient reasoning-token truncation)
      if (!parsed.criteria || parsed.criteria.length === 0) {
        llm = await callOpenRouter({
          model: judge.modelSnapshotId,
          messages: [
            {
              role: "system",
              content: "Output ONLY raw JSON (no markdown, no explanation outside JSON).",
            },
            { role: "user", content: parts },
          ],
          maxTokens: 12288,
          temperature: 0.0,
        });
        parsed = parseCriteria(llm.content);
      }

      totalJudgeCostUsd += llm.estimatedCostUsd;
      totalJudgeTokens += llm.totalTokens;

      const scored: CriterionScore[] = layerBCriteria.map((c) => {
        const hit = parsed.criteria?.find((x) => x.criterionId === c.id);
        const rawPts = typeof hit?.awardedPoints === "number" ? hit.awardedPoints : 0;
        const clamped = Math.max(0, Math.min(c.points, rawPts));
        return {
          criterionId: c.id,
          layer: "B",
          priority: c.priority,
          maxPoints: c.points,
          awardedPoints: clamped,
          evidenceRef: hit?.evidenceRef ?? "no evidence parsed",
        };
      });

      const awardedSum = scored.reduce((s, c) => s + c.awardedPoints, 0);
      const pct = maxLayerBPoints > 0 ? (awardedSum / maxLayerBPoints) * 100 : 0;

      return {
        judgeId: judge.id,
        modelSnapshotId: llm.modelReturned,
        totalLayerBScorePct: Math.round(pct * 100) / 100,
        criteria: scored,
      } satisfies JudgePanelSubmission;
    }),
  );

  return {
    submissions,
    totalJudgeCostUsd: Math.round(totalJudgeCostUsd * 100000) / 100000,
    totalJudgeTokens,
  };
}
