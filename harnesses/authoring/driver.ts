/**
 * Live 3-Tier Authoring Driver for AppBench (METHODOLOGY.md §4).
 *
 * Copies a framework's Release-plumbing starter into apps/<app>/<framework>/<tier>/,
 * drives the pinned Season 1 model (`meta/muse-spark-1.3` for Tier 1, `anthropic/claude-opus-5.5`
 * for Tiers 2 & 3), writes generated files, executes the real Release compiler/bundler,
 * performs bounded compile-error repair micro-turns, and records full authoring telemetry
 * (tokens, cost, turns, LOC, wall-clock, build duration, compile status) to `BUILD_RECEIPT.json`.
 */

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { callOpenRouter, extractFilesFromModelResponse, type ChatMessage } from "../common/openrouter";
import { sha256Text } from "./cache";

export type AuthoringTier = "cheap-oneshot" | "good-oneshot" | "good-optimized";

export interface AuthoringRunConfig {
  repoRoot: string;
  seasonId: string;
  appId: string;
  frameworkId: string;
  platform: string;
  tier: AuthoringTier;
  modelSnapshotId: string;
  starterDir: string;
  docsPromptBlock: string;
  editableFilesHint: string[];
  buildCommand: (workDir: string) => Promise<{ ok: boolean; stdout: string; stderr: string; buildMs: number; artifactPath?: string }>;
  tier2SourceDir?: string;
  tier2TelemetryJson?: string;
  maxRepairTurns: number;
  force?: boolean;
  rebuildOnly?: boolean;
}

export interface AuthoringBuildReceipt {
  schemaVersion: 1;
  seasonId: string;
  appId: string;
  frameworkId: string;
  platform: string;
  tier: AuthoringTier;
  modelRequested: string;
  modelReturned: string;
  timestampUtc: string;
  promptSha256: string;
  buildSuccess: boolean;
  zeroRepairCompile: boolean;
  turnsUsed: number;
  repairTurnsUsed: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  wallClockSec: number;
  releaseBuildMs: number;
  loc: number;
  fileCount: number;
  artifactPath: string | null;
  lastError: string | null;
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "dist-ios",
  "dist-ios-hbc",
  "dist-mac",
  "build",
  ".one",
  ".nsh",
  "DerivedData",
  "target",
  ".git",
  ".next",
  "Pods",
  ".dart_tool",
  ".exact",
  ".gen",
]);

export function countSourceLoc(dir: string): { loc: number; fileCount: number } {
  let loc = 0;
  let fileCount = 0;
  const exts = /\.(ts|tsx|js|jsx|mjs|contract|swift|kt|dart|rs|css|html)$/i;

  function walk(cur: string) {
    if (!existsSync(cur)) return;
    for (const entry of readdirSync(cur, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && exts.test(entry.name)) {
        const text = readFileSync(full, "utf8");
        const nonEmpty = text.split("\n").filter((l) => l.trim().length > 0).length;
        loc += nonEmpty;
        fileCount++;
      }
    }
  }
  walk(dir);
  return { loc, fileCount };
}

function readEditableFilesSnapshot(dir: string, relPaths: string[]): string {
  const chunks: string[] = [];
  for (const rel of relPaths) {
    const full = join(dir, rel);
    if (existsSync(full) && statSync(full).isFile()) {
      chunks.push(`=== FILE: ${rel} ===\n\`\`\`\n${readFileSync(full, "utf8")}\n\`\`\``);
    }
  }
  return chunks.join("\n\n");
}

export async function runAuthoringCell(cfg: AuthoringRunConfig): Promise<AuthoringBuildReceipt> {
  const workDir = join(cfg.repoRoot, "apps", cfg.appId, `${cfg.frameworkId}-${cfg.platform}`, cfg.tier);
  const receiptPath = join(workDir, "BUILD_RECEIPT.json");

  if (!cfg.force && existsSync(receiptPath)) {
    const existing = JSON.parse(readFileSync(receiptPath, "utf8")) as AuthoringBuildReceipt;
    if (
      existing.buildSuccess &&
      existing.modelRequested === cfg.modelSnapshotId &&
      existing.artifactPath &&
      existsSync(existing.artifactPath)
    ) {
      if (cfg.rebuildOnly) {
        const rebuilt = await cfg.buildCommand(workDir);
        const updated: AuthoringBuildReceipt = {
          ...existing,
          timestampUtc: new Date().toISOString(),
          buildSuccess: rebuilt.ok,
          releaseBuildMs: rebuilt.buildMs,
          artifactPath: rebuilt.artifactPath ?? existing.artifactPath,
          lastError: rebuilt.ok ? null : (rebuilt.stderr || rebuilt.stdout).slice(-1200),
        };
        writeFileSync(receiptPath, JSON.stringify(updated, null, 2) + "\n", "utf8");
        return updated;
      }
      return existing;
    }
  }

  const startedAt = performance.now();
  rmSync(workDir, { recursive: true, force: true });
  mkdirSync(workDir, { recursive: true });

  // Tier 3 starts from Tier 2 commit/source; Tiers 1 & 2 start cleanly from starter
  const seedDir = cfg.tier === "good-optimized" && cfg.tier2SourceDir ? cfg.tier2SourceDir : cfg.starterDir;
  cpSync(seedDir, workDir, {
    recursive: true,
    filter: (src) => {
      const base = src.split("/").pop() ?? "";
      return !SKIP_DIRS.has(base) && base !== "BUILD_RECEIPT.json" && base !== "TRANSCRIPT.md";
    },
  });

  const specText = readFileSync(join(cfg.repoRoot, "specs", cfg.appId, "SPEC.md"), "utf8");
  const rubricText = readFileSync(join(cfg.repoRoot, "specs", cfg.appId, "rubric.json"), "utf8");
  const starterSnapshot = readEditableFilesSnapshot(workDir, cfg.editableFilesHint);

  const systemPrompt = [
    `You are an expert software engineer participating in AppBench (Season ${cfg.seasonId}).`,
    `Follow the frozen application specification and required testId / accessibility identifiers EXACTLY.`,
    `KEEP CODE CLEAN AND CONCISE (~250-650 lines total) so every single file finishes completely well inside the token budget! Do NOT write bloated boilerplate CSS or unnecessary extra files.`,
    `Output ONLY complete files using this exact delimiter format (no omitted code, no placeholders, no "..."):`,
    ``,
    `=== FILE: relative/path/to/file.ext ===`,
    `\`\`\`<lang>`,
    `<full file contents>`,
    `\`\`\``,
    ``,
    `Emit EVERY modified or newly created source file in full (always include the main entry UI file first!).`,
  ].join("\n");

  const tierInstructions =
    cfg.tier === "cheap-oneshot"
      ? `TIER 1 (cheap-oneshot): Produce a clean, compiling, spec-complete implementation in one pass.`
      : cfg.tier === "good-oneshot"
        ? `TIER 2 (good-oneshot): Produce an idiomatic, clean, spec-complete implementation with strong visual polish, light/dark contrast, and full accessibility/test IDs. Do NOT cut corners.`
        : [
            `TIER 3 (good-optimized): You are optimizing the Tier 2 implementation below for maximum performance across EVERY AppBench metric:`,
            `- Faster cold startup (TTID / TTFD / TTI) and smaller production bundle/binary size`,
            `- Faster network & remote raster image loading (HTTP caching, eager above-the-fold priority, off-viewport laziness, zero duplicate fetches)`,
            `- Smoother scrolling (virtualization/windowing, minimal re-renders, memoized rows, zero layout thrash)`,
            `- Lower idle CPU (0 background timers) and lower peak & settled memory`,
            `STRICT ANTI-CHEAT RULES: Keep 100% spec correctness, keep all required testIds, keep full visual fidelity & styling, keep real API/image requests to APPBENCH_FIXTURE_BASE_URL with X-AppBench-Run-Nonce.`,
            ``,
            `### Measured Tier 2 Telemetry Packet`,
            "```json",
            cfg.tier2TelemetryJson ?? "{}",
            "```",
          ].join("\n");

  const userPrompt = [
    `# Task: Build \`${cfg.appId}\` in \`${cfg.frameworkId}\` for \`${cfg.platform}\``,
    ``,
    tierInstructions,
    ``,
    `## Framework Documentation & Idioms`,
    cfg.docsPromptBlock,
    ``,
    `## Starting Workspace Files`,
    starterSnapshot || "(empty starter — create the required entry files)",
    ``,
    `## Frozen Application Specification`,
    specText,
    ``,
    `## Evaluation Rubric (60% Layer A automated + 40% Layer B blinded visual)`,
    "```json",
    rubricText,
    "```",
  ].join("\n");

  const promptSha256 = sha256Text(`${systemPrompt}\n---\n${userPrompt}`);
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];

  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let totalCostUsd = 0;
  let turnsUsed = 0;
  let repairTurnsUsed = 0;
  let zeroRepairCompile = false;
  let buildSuccess = false;
  let releaseBuildMs = 0;
  let artifactPath: string | null = null;
  let lastError: string | null = null;
  let modelReturned = cfg.modelSnapshotId;
  const transcript: string[] = [`# Transcript: ${cfg.appId} / ${cfg.frameworkId} / ${cfg.tier}\n`];

  const maxAttempts = 1 + cfg.maxRepairTurns;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    turnsUsed++;
    const llm = await callOpenRouter({
      model: cfg.modelSnapshotId,
      messages,
      maxTokens: 32768,
      temperature: attempt === 0 ? 0.2 : 0.1,
    });
    modelReturned = llm.modelReturned;
    totalPromptTokens += llm.promptTokens;
    totalCompletionTokens += llm.completionTokens;
    totalCostUsd += llm.estimatedCostUsd;

    transcript.push(
      `## Turn ${turnsUsed} (${llm.modelReturned}, ${llm.totalTokens} tok, $${llm.estimatedCostUsd.toFixed(4)}, ${llm.durationMs} ms)\n`,
      llm.content.slice(0, 6000),
      "\n",
    );

    const extracted = extractFilesFromModelResponse(llm.content);
    const writtenPaths = Object.keys(extracted);
    if (writtenPaths.length === 0) {
      lastError = "Model returned no parseable === FILE: ... === blocks";
      messages.push({ role: "assistant", content: llm.content });
      messages.push({
        role: "user",
        content: `No files were parsed. Emit the complete files strictly using:\n=== FILE: path ===\n\`\`\`\n...\n\`\`\``,
      });
      repairTurnsUsed++;
      continue;
    }

    for (const [rel, body] of Object.entries(extracted)) {
      const dest = resolve(workDir, rel);
      if (!dest.startsWith(resolve(workDir))) continue;
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, body, "utf8");
    }

    const buildRes = await cfg.buildCommand(workDir);
    releaseBuildMs = buildRes.buildMs;
    if (buildRes.ok) {
      buildSuccess = true;
      zeroRepairCompile = attempt === 0;
      artifactPath = buildRes.artifactPath ?? null;
      lastError = null;
      transcript.push(`### Build PASSED in ${buildRes.buildMs} ms (written: ${writtenPaths.join(", ")})\n`);
      break;
    }

    const errSnippet = `${buildRes.stderr}\n${buildRes.stdout}`.trim().slice(-4000);
    lastError = errSnippet;
    transcript.push(`### Build FAILED (attempt ${attempt + 1}/${maxAttempts}):\n\`\`\`\n${errSnippet}\n\`\`\`\n`);

    if (attempt + 1 < maxAttempts) {
      repairTurnsUsed++;
      messages.push({ role: "assistant", content: llm.content });
      messages.push({
        role: "user",
        content: [
          `The Release build failed with the compiler/bundler output below. Fix the errors and emit the full corrected files using the exact === FILE: path === format.`,
          ``,
          "```",
          errSnippet,
          "```",
        ].join("\n"),
      });
    }
  }

  const { loc, fileCount } = countSourceLoc(workDir);
  const wallClockSec = Math.round(((performance.now() - startedAt) / 1000) * 100) / 100;

  const receipt: AuthoringBuildReceipt = {
    schemaVersion: 1,
    seasonId: cfg.seasonId,
    appId: cfg.appId,
    frameworkId: cfg.frameworkId,
    platform: cfg.platform,
    tier: cfg.tier,
    modelRequested: cfg.modelSnapshotId,
    modelReturned,
    timestampUtc: new Date().toISOString(),
    promptSha256,
    buildSuccess,
    zeroRepairCompile,
    turnsUsed,
    repairTurnsUsed,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    totalTokens: totalPromptTokens + totalCompletionTokens,
    costUsd: Math.round(totalCostUsd * 100000) / 100000,
    wallClockSec,
    releaseBuildMs,
    loc,
    fileCount,
    artifactPath,
    lastError,
  };

  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n", "utf8");
  writeFileSync(join(workDir, "TRANSCRIPT.md"), transcript.join("\n"), "utf8");
  return receipt;
}
