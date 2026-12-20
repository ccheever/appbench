import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b.replace(/\/+$/, '') : API);
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const sources: Sources = {
  loadStatus: async ([baseUrl, runNonce, refreshKey]): Promise<Result<'loadStatus'>> => {
    const base = resolveBase(baseUrl as string);
    const nonce = resolveNonce(runNonce as string);
    const tag = Number(refreshKey) || 0;
    try {
      const res = await fetch(`${base}/api/v1/pocket/status`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, unknown>;
      return { ...json, refreshTag: tag, error: '' } as Result<'loadStatus'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      return {
        generatedAt: '',
        seasonId: '',
        summary: { operational: 0, degraded: 0, maintenance: 0 },
        items: [],
        refreshTag: tag,
        error: e instanceof Error ? e.message : String(e),
      } as Result<'loadStatus'>;
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
