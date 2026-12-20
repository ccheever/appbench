import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b : API);
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');
const LIMIT = 40;

type Raw = Record<string, any>;

async function getJson(url: string, nonce: string, init?: RequestInit): Promise<any> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'X-AppBench-Run-Nonce': nonce, ...(init?.headers ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if ((e as { code?: string })?.code === 'bake') throw e;
    throw e;
  }
}

const img = (base: string, nonce: string, id: string, file: string, size: number) =>
  `${base}/assets/product/${id}/${file}.bmp?size=${size}&nonce=${encodeURIComponent(nonce)}`;

function mapProduct(p: Raw, base: string, nonce: string) {
  const id = String(p.id ?? '');
  return {
    id,
    sku: String(p.sku ?? ''),
    title: String(p.title ?? ''),
    brand: String(p.brand ?? ''),
    category: String(p.category ?? ''),
    priceCents: Number(p.priceCents ?? 0),
    rating: Number(p.rating ?? 0),
    reviewCount: Number(p.reviewCount ?? 0),
    inStock: !!p.inStock,
    badge: String(p.badge ?? ''),
    summary: String(p.summary ?? ''),
    description: String(p.description ?? ''),
    specs: Array.isArray(p.specs) ? p.specs.map((s: Raw) => ({ label: String(s.label), value: String(s.value) })) : [],
    thumb: img(base, nonce, id, 'main', 256),
    gallery: ['main', 'angle-2', 'angle-3'].map((f, idx) => ({
      idx,
      url: img(base, nonce, id, f, 512),
      thumb: img(base, nonce, id, f, 256),
    })),
  };
}

const pageCache = new Map<string, Promise<any>>();
const detailCache = new Map<string, Promise<any>>();
let configCache: Promise<any> | null = null;

const emptyProduct = () => mapProduct({}, API, 'dev-local');

const sources: Sources = {
  loadConfig: async ([baseUrl, runNonce]): Promise<Result<'loadConfig'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    configCache ??= getJson(`${base}/api/v1/evercart/config`, nonce).catch((e) => {
      configCache = null;
      throw e;
    });
    const c = await configCache;
    const hb = c.heroBanner ?? {};
    const raw = String(hb.imageUrl ?? '');
    const sep = raw.includes('?') ? '&' : '?';
    return {
      seasonId: String(c.seasonId ?? ''),
      currency: String(c.currency ?? 'USD'),
      taxRate: Number(c.taxRate ?? 0),
      discountCode: String(c.discountCode ?? ''),
      discountPct: Number(c.discountPct ?? 0),
      categories: Array.isArray(c.categories) ? c.categories.map(String) : [],
      heroBanner: {
        title: String(hb.title ?? ''),
        subtitle: String(hb.subtitle ?? ''),
        src: raw ? `${raw.startsWith('http') ? '' : base}${raw}${sep}size=512&nonce=${encodeURIComponent(nonce)}` : '',
      },
    } as Result<'loadConfig'>;
  },

  loadProducts: async ([baseUrl, runNonce, category, query, sort, pages]): Promise<Result<'loadProducts'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const n = Math.max(1, Number(pages) || 1);
    const qs = (offset: number) =>
      `offset=${offset}&limit=${LIMIT}&category=${encodeURIComponent(category || 'All')}&q=${encodeURIComponent(query || '')}&sort=${encodeURIComponent(sort || 'featured')}`;
    const results = await Promise.all(
      Array.from({ length: n }, (_, i) => {
        const key = `${base}|${nonce}|${qs(i * LIMIT)}`;
        let p = pageCache.get(key);
        if (!p) {
          p = getJson(`${base}/api/v1/evercart/products?${qs(i * LIMIT)}`, nonce).catch((e) => {
            pageCache.delete(key);
            throw e;
          });
          pageCache.set(key, p);
        }
        return p;
      }),
    );
    const seen = new Set<string>();
    const items: any[] = [];
    for (const r of results) {
      for (const it of r.items ?? []) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        items.push(mapProduct(it, base, nonce));
      }
    }
    const last = results[results.length - 1] ?? {};
    return { total: Number(last.total ?? items.length), hasMore: !!last.hasMore, items } as Result<'loadProducts'>;
  },

  loadProduct: async ([baseUrl, runNonce, id]): Promise<Result<'loadProduct'>> => {
    if (!id) return emptyProduct() as Result<'loadProduct'>;
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const key = `${base}|${id}`;
    let p = detailCache.get(key);
    if (!p) {
      p = getJson(`${base}/api/v1/evercart/products/${encodeURIComponent(id)}`, nonce).catch((e) => {
        detailCache.delete(key);
        throw e;
      });
      detailCache.set(key, p);
    }
    return mapProduct(await p, base, nonce) as Result<'loadProduct'>;
  },

  checkout: async ([baseUrl, runNonce, ids, qtys, promo]): Promise<Result<'checkout'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const items = (ids as string[]).map((productId, i) => ({ productId, quantity: Number((qtys as number[])[i]) }));
    const body: Raw = { items };
    if (promo) body.promoCode = promo;
    const r = await getJson(`${base}/api/v1/evercart/checkout`, nonce, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return r as Result<'checkout'>;
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
