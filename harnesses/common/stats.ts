/**
 * AppBench Statistical Engine (METHODOLOGY.md §6.5)
 *
 * Computes medians, percentiles, IQR, 95% bootstrap confidence intervals over
 * independent runs, and the pre-registered Win / Tie / Insufficient-Evidence verdict.
 */

export interface DistributionSummary {
  n: number;
  median: number;
  mean: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
  iqr: number;
  ci95Low: number;
  ci95High: number;
}

export type ComparisonVerdict = "WIN_A" | "WIN_B" | "TIE" | "INSUFFICIENT_EVIDENCE";

export interface ComparisonResult {
  verdict: ComparisonVerdict;
  summaryA: DistributionSummary;
  summaryB: DistributionSummary;
  relativeDelta: number;
  absoluteDelta: number;
  ciDisjoint: boolean;
  exceedsPracticalMargin: boolean;
}

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0]!;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const weight = idx - lo;
  return sorted[lo]! * (1 - weight) + sorted[hi]! * weight;
}

/** Deterministic xorshift32 PRNG for reproducible bootstrap CIs */
function makeSeededRng(seed = 0x5f3759df): () => number {
  let x = seed >>> 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

export function summarizeDistribution(
  samples: readonly number[],
  options?: { resamples?: number; seed?: number },
): DistributionSummary {
  if (samples.length === 0) {
    throw new Error("Cannot summarize empty sample set");
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
  const median = percentile(sorted, 50);
  const p25 = percentile(sorted, 25);
  const p75 = percentile(sorted, 75);
  const p95 = percentile(sorted, 95);
  const p99 = percentile(sorted, 99);

  const resamples = options?.resamples ?? 2000;
  const rng = makeSeededRng(options?.seed ?? 0x5f3759df);
  const bootMedians: number[] = new Array(resamples);
  const draw: number[] = new Array(n);

  for (let r = 0; r < resamples; r++) {
    for (let i = 0; i < n; i++) {
      draw[i] = sorted[Math.floor(rng() * n)]!;
    }
    draw.sort((a, b) => a - b);
    bootMedians[r] = percentile(draw, 50);
  }
  bootMedians.sort((a, b) => a - b);

  return {
    n,
    median,
    mean,
    p95,
    p99,
    min: sorted[0]!,
    max: sorted[n - 1]!,
    iqr: p75 - p25,
    ci95Low: percentile(bootMedians, 2.5),
    ci95High: percentile(bootMedians, 97.5),
  };
}

export function compareDistributions(
  samplesA: readonly number[],
  samplesB: readonly number[],
  options: {
    lowerIsBetter: boolean;
    practicalRelativeMargin?: number;
    metricFloor?: number;
    resamples?: number;
  },
): ComparisonResult {
  const summaryA = summarizeDistribution(samplesA, { resamples: options.resamples });
  const summaryB = summarizeDistribution(samplesB, { resamples: options.resamples });

  const relMargin = options.practicalRelativeMargin ?? 0.05;
  const floor = options.metricFloor ?? 0;

  const absoluteDelta = Math.abs(summaryA.median - summaryB.median);
  const baseline = Math.max(Math.abs(summaryA.median), Math.abs(summaryB.median), 1e-9);
  const relativeDelta = absoluteDelta / baseline;

  const ciDisjoint = summaryA.ci95High < summaryB.ci95Low || summaryB.ci95High < summaryA.ci95Low;
  const exceedsPracticalMargin = relativeDelta >= relMargin && absoluteDelta >= floor;

  let verdict: ComparisonVerdict;
  if (ciDisjoint && exceedsPracticalMargin) {
    const aIsLower = summaryA.median < summaryB.median;
    const aWins = options.lowerIsBetter ? aIsLower : !aIsLower;
    verdict = aWins ? "WIN_A" : "WIN_B";
  } else {
    // Distinguish TIE (worst-case CI spread fits inside practical threshold) vs INSUFFICIENT_EVIDENCE
    const maxPlausibleDiff = Math.max(
      Math.abs(summaryA.ci95High - summaryB.ci95Low),
      Math.abs(summaryB.ci95High - summaryA.ci95Low),
    );
    const maxPlausibleRel = maxPlausibleDiff / baseline;
    const withinNoiseBand = maxPlausibleRel < relMargin || maxPlausibleDiff < floor;
    verdict = withinNoiseBand ? "TIE" : "INSUFFICIENT_EVIDENCE";
  }

  return {
    verdict,
    summaryA,
    summaryB,
    relativeDelta,
    absoluteDelta,
    ciDisjoint,
    exceedsPracticalMargin,
  };
}

/**
 * Generates paired, randomized-mirror interleaved blocks (e.g. A, B, C, C, B, A)
 * to cancel monotonic thermal drift across physical-device trials.
 */
export function buildInterleavedSchedule(
  frameworkIds: readonly string[],
  iterations: number,
  seed = 42,
): string[] {
  const rng = makeSeededRng(seed);
  const schedule: string[] = [];
  const pairs = Math.ceil(iterations / 2);

  for (let p = 0; p < pairs; p++) {
    const block = [...frameworkIds];
    for (let i = block.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = block[i]!;
      block[i] = block[j]!;
      block[j] = tmp;
    }
    schedule.push(...block);
    if (schedule.length < frameworkIds.length * iterations) {
      schedule.push(...[...block].reverse());
    }
  }

  return schedule.slice(0, frameworkIds.length * iterations);
}
