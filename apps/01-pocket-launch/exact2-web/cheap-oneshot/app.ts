import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b : 'http://127.0.0.1:4747');
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const sources: Sources = {
  loadStatus: async ([baseUrl, runNonce]): Promise<Result<'loadStatus'>> => {
    const base = resolveBase(baseUrl as string);
    const nonce = resolveNonce(runNonce as string);
    try {
      const res = await fetch(`${base}/api/v1/pocket/status`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadStatus'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
