import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b.replace(/\/+$/, '') : API);
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const sources: Sources = {
  loadStatus: async ([baseUrl, runNonce, tick]): Promise<Result<'loadStatus'>> => {
    const base = resolveBase(baseUrl as string);
    const nonce = resolveNonce(runNonce as string);
    try {
      const res = await fetch(`${base}/api/v1/pocket/status?nonce=${encodeURIComponent(nonce)}`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return { ...data, tick: Number(tick) || 0 } as Result<'loadStatus'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
