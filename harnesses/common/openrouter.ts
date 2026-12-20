/**
 * OpenRouter multi-provider LLM client for AppBench authoring & blinded Layer B judging.
 * Reads API key from APPBENCH_OPENROUTER_API_KEY
 * (never prints or logs keys; never writes keys into repo or receipts).
 */

export interface ChatMessagePart {
  type: "text" | "image_url";
  text?: string;
  image_url?: { url: string };
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | ChatMessagePart[];
}

export interface LlmCallResult {
  modelRequested: string;
  modelReturned: string;
  content: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  durationMs: number;
}

export function resolveOpenRouterKey(): string {
  const key = process.env.APPBENCH_OPENROUTER_API_KEY?.trim();
  if (!key) throw new Error("Set APPBENCH_OPENROUTER_API_KEY before using the evaluator");
  return key;
}

// Conservative per-token USD estimates (fallback if OpenRouter omits usage.cost)
const FALLBACK_PRICING_PER_M: Record<string, { in: number; out: number }> = {
  "meta/muse-spark-1.3": { in: 1.25, out: 4.25 },
  "anthropic/claude-opus-5.5": { in: 4.0, out: 20.0 },
  "anthropic/claude-haiku-5.5": { in: 0.1, out: 0.5 },
  "openai/gpt-6.2-sol": { in: 2.0, out: 10.0 },
  "google/gemini-4-neon": { in: 3.0, out: 15.0 },
};

export async function callOpenRouter(params: {
  model: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<LlmCallResult> {
  const apiKey = resolveOpenRouterKey();
  const started = performance.now();
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 420_000);
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://appbench.dev",
          "X-Title": "AppBench Harness",
        },
        body: JSON.stringify({
          model: params.model,
          messages: params.messages,
          max_tokens: params.maxTokens ?? 16384,
          temperature: params.temperature ?? 0.2,
        }),
      });

      const text = await res.text();
      if (!res.ok) {
        if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
          await Bun.sleep(attempt * 2000);
          continue;
        }
        throw new Error(`OpenRouter HTTP ${res.status} for ${params.model}: ${text.slice(0, 400)}`);
      }

      const data = JSON.parse(text) as {
        model?: string;
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
          cost?: number;
        };
      };

      const content = data.choices?.[0]?.message?.content ?? "";
      const promptTokens = data.usage?.prompt_tokens ?? 0;
      const completionTokens = data.usage?.completion_tokens ?? 0;
      const totalTokens = data.usage?.total_tokens ?? promptTokens + completionTokens;
      const rate = FALLBACK_PRICING_PER_M[params.model] ?? { in: 2.0, out: 10.0 };
      const estimatedCostUsd =
        typeof data.usage?.cost === "number"
          ? data.usage.cost
          : (promptTokens / 1_000_000) * rate.in + (completionTokens / 1_000_000) * rate.out;

      return {
        modelRequested: params.model,
        modelReturned: data.model ?? params.model,
        content,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostUsd: Math.round(estimatedCostUsd * 100000) / 100000,
        durationMs: Math.round(performance.now() - started),
      };
    } catch (err) {
      if (attempt < maxAttempts) {
        await Bun.sleep(attempt * 2000);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`OpenRouter call failed after ${maxAttempts} attempts`);
}

/**
 * Extracts multi-file JSON or fenced `=== FILE: path ===` blocks from model output.
 */
export function extractFilesFromModelResponse(response: string): Record<string, string> {
  const files: Record<string, string> = {};

  // Strategy 1: === FILE: relative/path === followed by fenced block
  const markerRegex = /===\s*FILE:\s*([^\s=]+)\s*===\s*\n```[^\n]*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = markerRegex.exec(response)) !== null) {
    const filePath = m[1]!.trim().replace(/^\/+/, "");
    if (filePath.includes("..")) continue;
    files[filePath] = m[2]!;
  }
  if (Object.keys(files).length > 0) return files;

  // Strategy 2: ```lang path=... or ```file:path
  const fencePathRegex = /```[a-zA-Z0-9_-]*\s+(?:file=|path=)?([^\s`]+)\n([\s\S]*?)```/g;
  while ((m = fencePathRegex.exec(response)) !== null) {
    const candidate = m[1]!.trim().replace(/^\/+/, "");
    if (!candidate.includes(".") || candidate.includes("..")) continue;
    files[candidate] = m[2]!;
  }
  if (Object.keys(files).length > 0) return files;

  // Strategy 3: JSON object {"files": {"path": "content"}}
  const jsonMatch = response.match(/```json\s*\n([\s\S]*?)```/) ?? response.match(/(\{[\s\S]*"files"[\s\S]*\})/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]!) as { files?: Record<string, string> };
      if (parsed.files && typeof parsed.files === "object") {
        for (const [k, v] of Object.entries(parsed.files)) {
          const clean = k.replace(/^\/+/, "");
          if (!clean.includes("..") && typeof v === "string") files[clean] = v;
        }
      }
    } catch {
      // fall through
    }
  }

  return files;
}
