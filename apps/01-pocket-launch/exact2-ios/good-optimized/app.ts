import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

type Status = Result<'loadStatus'>;

const resolveBase = (b: string) => (b && b.startsWith('http') ? b.replace(/\/+$/, '') : API);
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

// Single-slot in-flight/result cache: dedupes repeated evaluations of the same
// (base, nonce, refreshKey) so each launch/refresh issues exactly one request.
let lastKey = '';
let lastPromise: Promise<Status> | null = null;

const fetchStatus = async (base: string, nonce: string, tag: number): Promise<Status> => {
  try {
    const res = await fetch(`${base}/api/v1/pocket/status`, {
      headers: { 'X-AppBench-Run-Nonce': nonce },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as Record<string, unknown>;
    return { ...json, refreshTag: tag, error: '' } as Status;
  } catch (e) {
    if ((e as { code?: string })?.code === 'bake') throw e;
    return {
      generatedAt: '',
      seasonId: '',
      summary: { operational: 0, degraded: 0, maintenance: 0 },
      items: [],
      refreshTag: tag,
      error: e instanceof Error ? e.message : String(e),
    } as Status;
  }
};

const sources: Sources = {
  loadStatus: ([baseUrl, runNonce, refreshKey]): Promise<Status> => {
    const base = resolveBase(baseUrl as string);
    const nonce = resolveNonce(runNonce as string);
    const tag = Number(refreshKey) || 0;
    const key = `${base}|${nonce}|${tag}`;
    if (key === lastKey && lastPromise) return lastPromise;
    lastKey = key;
    const p = fetchStatus(base, nonce, tag);
    lastPromise = p;
    p.then(
      (r) => {
        if (r.error && lastPromise === p) lastPromise = null;
      },
      () => {
        if (lastPromise === p) lastPromise = null;
      },
    );
    return p;
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
