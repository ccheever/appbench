import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b : 'http://127.0.0.1:4747');
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const emptyPage = (offset: number) => ({ total: 0, offset, limit: 40, hasMore: false, items: [] });
const emptyProduct = () => ({
  id: '', sku: '', title: '', brand: '', category: '',
  priceCents: 0, rating: 0, reviewCount: 0, inStock: false,
  badge: '', summary: '', description: '', specs: [],
  imageUrl: '', galleryUrls: [], accentHex: '#000000',
});

const sources: Sources = {
  loadConfig: async ([baseUrl, runNonce]): Promise<Result<'loadConfig'>> => {
    try {
      const base = resolveBase(baseUrl);
      const nonce = resolveNonce(runNonce);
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
    const off = Number(offset) || 0;
    if (!baseUrl || !(baseUrl as string).startsWith('http')) return emptyPage(off) as Result<'loadProducts'>;
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const cat = encodeURIComponent((category as string) ?? 'All');
      const qq = encodeURIComponent((q as string) ?? '');
      const ss = encodeURIComponent((sort as string) ?? 'Featured');
      const url = `${base}/api/v1/evercart/products?offset=${off}&limit=40&category=${cat}&q=${qq}&sort=${ss}`;
      const res = await fetch(url, { headers: { 'X-AppBench-Run-Nonce': nonce } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadProducts'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
  loadProduct: async ([baseUrl, runNonce, id]): Promise<Result<'loadProduct'>> => {
    if (!baseUrl || !(baseUrl as string).startsWith('http') || !id) return emptyProduct() as Result<'loadProduct'>;
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const res = await fetch(`${base}/api/v1/evercart/products/${encodeURIComponent(id as string)}`, {
        headers: { 'X-AppBench-Run-Nonce': nonce },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Result<'loadProduct'>;
    } catch (e) {
      if ((e as { code?: string })?.code === 'bake') throw e;
      throw e;
    }
  },
  doCheckout: async ([baseUrl, runNonce, payload, promo]): Promise<Result<'doCheckout'>> => {
    try {
      const base = resolveBase(baseUrl as string);
      const nonce = resolveNonce(runNonce as string);
      const items: { productId: string; quantity: number }[] = String(payload || '')
        .split(',')
        .filter((s) => s.includes(':'))
        .map((s) => {
          const [productId, qty] = s.split(':');
          return { productId: productId.trim(), quantity: Number(qty) || 1 };
        })
        .filter((r) => r.productId.length > 0);
      const res = await fetch(`${base}/api/v1/evercart/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-AppBench-Run-Nonce': nonce },
        body: JSON.stringify({ items, promoCode: (promo as string) || '' }),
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
