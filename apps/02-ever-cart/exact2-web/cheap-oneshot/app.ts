import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b : 'http://127.0.0.1:4747');
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const sources: Sources = {
  loadConfig: async ([baseUrl, runNonce]): Promise<Result<'loadConfig'>> => {
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const res = await fetch(`${base}/api/v1/evercart/config`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadConfig'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
  loadProducts: async ([baseUrl, runNonce, offset, category, q, sort]): Promise<Result<'loadProducts'>> => {
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const off = Number(offset ?? 0);
      const cat = (category as string) === 'All' ? '' : (category as string) ?? '';
      const query = (q as string) ?? '';
      const s = (sort as string) === 'Featured' ? '' : (sort as string) ?? '';
      const url = `${base}/api/v1/evercart/products?offset=${off}&limit=40&category=${encodeURIComponent(cat)}&q=${encodeURIComponent(query)}&sort=${encodeURIComponent(s)}`;
      const res = await fetch(url, { headers: { 'X-AppBench-Run-Nonce': nonce } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadProducts'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
  loadDetail: async ([baseUrl, runNonce, id]): Promise<Result<'loadDetail'>> => {
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const pid = (id as string) ?? '';
      if (!pid) throw new Error('no id');
      const res = await fetch(`${base}/api/v1/evercart/products/${encodeURIComponent(pid)}`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadDetail'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
  doCheckout: async ([baseUrl, runNonce, cart, promoCode]): Promise<Result<'doCheckout'>> => {
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const items = ((cart as Array<{ id: string; qty: number }>) ?? []).map((l) => ({
        productId: (l as { id: string }).id,
        quantity: (l as { qty: number }).qty,
      }));
      const res = await fetch(`${base}/api/v1/evercart/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AppBench-Run-Nonce': nonce },
        body: JSON.stringify({ items, promoCode: (promoCode as string) ?? '' }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'doCheckout'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
