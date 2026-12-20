import type { Answer, Result, Sources } from './app.contract.d.ts';

export const grants = 'net.fetch loopback';

const resolveBase = (b: string) => (b && b.startsWith('http') ? b.replace(/\/$/, '') : 'http://127.0.0.1:4747');
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

type RawProduct = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge?: string | null; summary: string; description: string;
  specs: { label: string; value: string }[]; accentHex: string;
};
type RawPage = { total: number; offset: number; limit: number; hasMore: boolean; items: RawProduct[] };

const DEFAULT_CATS = ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
const pageCache = new Map<string, RawPage>();

async function getJson<T>(url: string, nonce: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { ...((init?.headers as Record<string, string>) ?? {}), 'X-AppBench-Run-Nonce': nonce },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    if ((e as { code?: string })?.code === 'bake') throw e;
    return null;
  }
}

const asset = (base: string, id: string, view: string, size: number, nonce: string) =>
  `${base}/assets/product/${id}/${view}.bmp?size=${size}&nonce=${encodeURIComponent(nonce)}`;

const enrich = (p: RawProduct, base: string, nonce: string) => ({
  id: p.id,
  sku: p.sku ?? '',
  title: p.title ?? '',
  brand: p.brand ?? '',
  category: p.category ?? '',
  priceCents: p.priceCents ?? 0,
  rating: p.rating ?? 0,
  reviewCount: p.reviewCount ?? 0,
  inStock: !!p.inStock,
  badge: p.badge ?? '',
  summary: p.summary ?? '',
  description: p.description ?? '',
  accentHex: p.accentHex ?? '#2563EB',
  cardUrl: asset(base, p.id, 'main', 256, nonce),
  specs: p.specs ?? [],
  gallery: ['main', 'angle-2', 'angle-3'].map((v, idx) => ({
    idx,
    thumbUrl: asset(base, p.id, v, 256, nonce),
    fullUrl: asset(base, p.id, v, 512, nonce),
  })),
});

const emptyProduct = () => ({
  id: '', sku: '', title: '', brand: '', category: '', priceCents: 0, rating: 0, reviewCount: 0,
  inStock: false, badge: '', summary: '', description: '', accentHex: '#2563EB', cardUrl: '',
  specs: [], gallery: [],
});

async function fetchPage(base: string, nonce: string, category: string, q: string, sort: string, offset: number) {
  const qs = `offset=${offset}&limit=40&category=${encodeURIComponent(category || 'All')}&q=${encodeURIComponent(q || '')}&sort=${encodeURIComponent(sort || 'featured')}`;
  const key = `${base}|${qs}`;
  const hit = pageCache.get(key);
  if (hit) return hit;
  const page = await getJson<RawPage>(`${base}/api/v1/evercart/products?${qs}`, nonce);
  if (page) pageCache.set(key, page);
  return page;
}

const sources: Sources = {
  loadConfig: async ([baseUrl, runNonce]): Promise<Result<'loadConfig'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const c = await getJson<any>(`${base}/api/v1/evercart/config`, nonce);
    const hero = c?.heroBanner ?? {};
    return {
      seasonId: c?.seasonId ?? '',
      currency: c?.currency ?? 'USD',
      taxRate: c?.taxRate ?? 0,
      discountCode: c?.discountCode ?? '',
      discountPct: c?.discountPct ?? 0,
      featuredCategory: c?.featuredCategory ?? '',
      categories: c?.categories ?? DEFAULT_CATS,
      heroBanner: {
        title: hero.title ?? 'EverCart',
        subtitle: hero.subtitle ?? '',
        imageUrl: hero.imageUrl ? `${base}${hero.imageUrl}?size=768&nonce=${encodeURIComponent(nonce)}` : '',
      },
    } as unknown as Result<'loadConfig'>;
  },

  loadProducts: async ([baseUrl, runNonce, category, query, sort, pages]): Promise<Result<'loadProducts'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const seen = new Set<string>();
    const items: ReturnType<typeof enrich>[] = [];
    let total = 0;
    let hasMore = false;
    const count = Math.max(1, Number(pages) || 1);
    for (let p = 0; p < count; p++) {
      const page = await fetchPage(base, nonce, category, query, sort, p * 40);
      if (!page) break;
      total = page.total;
      hasMore = page.hasMore;
      for (const it of page.items) {
        if (!seen.has(it.id)) {
          seen.add(it.id);
          items.push(enrich(it, base, nonce));
        }
      }
      if (!page.hasMore) break;
    }
    return { total, hasMore, items } as unknown as Result<'loadProducts'>;
  },

  loadProduct: async ([baseUrl, runNonce, id]): Promise<Result<'loadProduct'>> => {
    if (!id) return emptyProduct() as unknown as Result<'loadProduct'>;
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const p = await getJson<RawProduct>(`${base}/api/v1/evercart/products/${encodeURIComponent(id)}`, nonce);
    return (p ? enrich(p, base, nonce) : emptyProduct()) as unknown as Result<'loadProduct'>;
  },

  submitCheckout: async ([baseUrl, runNonce, lines, promo]): Promise<Result<'submitCheckout'>> => {
    const base = resolveBase(baseUrl);
    const nonce = resolveNonce(runNonce);
    const body: { items: { productId: string; quantity: number }[]; promoCode?: string } = {
      items: ((lines ?? []) as { productId: string; quantity: number }[]).map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
      })),
    };
    if (promo) body.promoCode = promo;
    const r = await getJson<any>(`${base}/api/v1/evercart/checkout`, nonce, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return {
      orderId: r?.orderId ?? 'Checkout failed',
      acceptedAt: r?.acceptedAt ?? '',
      promoApplied: !!r?.promoApplied,
      subtotalCents: r?.subtotalCents ?? 0,
      discountCents: r?.discountCents ?? 0,
      taxCents: r?.taxCents ?? 0,
      totalCents: r?.totalCents ?? 0,
    } as unknown as Result<'submitCheckout'>;
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
