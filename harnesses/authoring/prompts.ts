/**
 * Standardized 3-Tier Prompt Builder & Authoring Orchestrator (METHODOLOGY.md §4).
 *
 * Every framework receives the identical structural prompt contract so prompt
 * engineering is never a hidden confound. All generated prompts are hashed and
 * saved alongside each build receipt.
 */

export interface PromptContext {
  seasonId: string;
  appId: string;
  specMarkdown: string;
  frameworkDisplayName: string;
  frameworkId: string;
  platform: string;
  starterPath: string;
  docsSummary: string;
  tier: "cheap-oneshot" | "good-oneshot" | "good-optimized";
  tier2TelemetryJson?: string;
}

export function buildAuthoringPrompt(ctx: PromptContext): string {
  const sharedHeader = [
    `# AppBench Season ${ctx.seasonId} — Authoring Task`,
    ``,
    `- **App:** ${ctx.appId}`,
    `- **Framework:** ${ctx.frameworkDisplayName} (\`${ctx.frameworkId}\`)`,
    `- **Target Platform:** ${ctx.platform}`,
    `- **Tier:** \`${ctx.tier}\``,
    `- **Starter Workspace:** \`${ctx.starterPath}\``,
    ``,
    `## Strict Rules (Anti-Cheat & Determinism)`,
    `1. Implement the frozen specification below faithfully using idiomatic public APIs for ${ctx.frameworkDisplayName}.`,
    `2. Read \`APPBENCH_FIXTURE_BASE_URL\` and send \`X-AppBench-Run-Nonce\` on every HTTP API and image request.`,
    `3. NEVER hard-code catalog/status payloads or embed remote artwork into the binary.`,
    `4. Expose every required accessibility/test identifier from the spec verbatim.`,
    `5. Build a clean signed Release artifact using the starter's Release build command.`,
    ``,
    `## Official Framework Documentation References`,
    ctx.docsSummary,
    ``,
  ];

  if (ctx.tier === "cheap-oneshot") {
    sharedHeader.push(
      `## Tier 1 Protocol (\`cheap-oneshot\`)`,
      `Produce a complete, compiling implementation in one pass. You are allowed at most 3 compiler-stderr-only repair micro-turns. Do NOT run profilers or performance benchmarks.`,
      ``,
    );
  } else if (ctx.tier === "good-oneshot") {
    sharedHeader.push(
      `## Tier 2 Protocol (\`good-oneshot\`)`,
      `Implement cleanly and verify compilation + basic smoke launch (max 35 turns / 25 minutes). You are STRICTLY FORBIDDEN from reading performance telemetry or running profiler optimization loops.`,
      ``,
    );
  } else {
    sharedHeader.push(
      `## Tier 3 Protocol (\`good-optimized\`)`,
      `You start from the qualifying Tier 2 implementation. You have up to 10 measure -> hypothesize -> edit -> verify rounds (60 minutes) to optimize startup, binary size, network/asset load, scroll/resize frame pacing, CPU, and full process-tree memory.`,
      `- You MUST NOT drop image resolution, strip styling/features, hard-code server data, or degrade spec correctness (> 2% drop or any P0 failure auto-reverts).`,
      `- A single Release binary must run all metrics.`,
      ``,
      `### Tier 2 Baseline Telemetry Packet`,
      "```json",
      ctx.tier2TelemetryJson ?? "{}",
      "```",
      ``,
    );
  }

  sharedHeader.push(`## Frozen Application Specification`, ``, ctx.specMarkdown);
  return sharedHeader.join("\n");
}
