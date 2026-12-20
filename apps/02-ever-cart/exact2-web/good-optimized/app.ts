import type { Answer, Result, Sources } from './app.contract.d.ts';

export const API = 'http://127.0.0.1:4747';
export const grants = 'net.fetch loopback';

type Product = Result<'loadProduct'>;
type Raw = Record<string, any>;

const resolveBase = (b: string) => (b && b.startsWith('http') ? b.replace(/\/$/, '') : API);
const resolveNonce = (n: string) => (n && n.length > 0 ? n : 'dev-local');

const money = (cents: number) =>
  '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function getJson(url: string, nonce: string, init: RequestInit = {}): Promise<any> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'X-AppBench-Run-Nonce': nonce, ...((init.headers as Record<string, string>) ?? {}) },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if ((e as { code?: string })?.code === 'bake') throw e;
    return null;
  }
}

// Web-only infinite scroll: a single passive scroll listener (no timers) that
// presses the in-grid "Load more" control shortly before reaching the bottom.
const doc: any = (globalThis as any).document;
if (doc && typeof doc.addEventListener === 'function') {
  let lastH = -1;
  doc.addEventListener(
    'scroll',
    (e: any) => {
      const t: any = e && e.target;
      const el: any = t && t.nodeType === 1 ? t : doc.scrollingElement;
      if (!el || typeof el.querySelector !== 'function') return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight > 1400) return;
      if (el.scrollHeight === lastH) return;
      const btn: any = el.querySelector('[data-testid="btn-load-more"]');
      if (!btn) return;
      lastH = el.scrollHeight;
      btn.click();
    },
    { capture: true, passive: true },
  );
  doc.addEventListener(
    'click',
    (e: any) => {
      const t: any = e && e.target;
      const chip = t && typeof t.closest === 'function' ? t.closest('[data-testid^="cat-chip-"]') : null;
      if (!chip) return;
      lastH = -1;
      const sc: any = doc.querySelector('[data-testid="screen-storefront"]');
      if (sc) sc.scrollTop = 0;
    },
    true,
  );
}

const asset = (b: string, n: string, id: string, file: string, size: number) =>
  `${b}/assets/product/${id}/${file}.bmp?size=${size}&nonce=${encodeURIComponent(n)}`;

const badgeColor = (badge: string) =>
  badge === 'Featured' ? '#2563eb' : badge === 'New' ? '#16a34a' : badge === 'Best Seller' ? '#d97706' : '#64748b';

const emptyProduct = (): Product => ({
  id: '', sku: '', title: '', brand: '', category: '', priceCents: 0, priceText: '', rating: 0,
  ratingText: '', reviewCount: 0, inStock: false, badge: '', badgeColor: '#64748b', summary: '',
  description: '', specs: [], cardUrl: '', gallery: [], accentHex: '#2563eb',
});

function mapProduct(r: Raw, b: string, n: string): Product {
  const rating = Number(r.rating ?? 0);
  const full = Math.round(rating);
  const stars = '★'.repeat(full) + '☆'.repeat(Math.max(0, 5 - full));
  const badge = typeof r.badge === 'string' ? r.badge : '';
  const cents = Number(r.priceCents ?? 0);
  return {
    id: String(r.id), sku: String(r.sku ?? ''), title: String(r.title ?? ''), brand: String(r.brand ?? ''),
    category: String(r.category ?? ''), priceCents: cents, priceText: money(cents),
    rating, ratingText: `${stars} ${rating.toFixed(1)}`, reviewCount: Number(r.reviewCount ?? 0),
    inStock: Boolean(r.inStock), badge, badgeColor: badgeColor(badge), summary: String(r.summary ?? ''),
    description: String(r.description ?? r.summary ?? ''),
    specs: Array.isArray(r.specs) ? r.specs.map((s: Raw) => ({ label: String(s.label), value: String(s.value) })) : [],
    cardUrl: asset(b, n, r.id, 'main', 256),
    gallery: ['main', 'angle-2', 'angle-3'].map((f, idx) => ({
      idx, url: asset(b, n, r.id, f, 512), thumb: asset(b, n, r.id, f, 256),
    })),
    accentHex: String(r.accentHex ?? '#2563eb'),
  };
}

type Page = { hasMore: boolean; total: number; items: Product[] };
const pageCache = new Map<string, Promise<Page | null>>();

function fetchPage(b: string, n: string, category: string, query: string, sort: string, offset: number) {
  const key = `${b}|${category}|${query}|${sort}|${offset}`;
  let p = pageCache.get(key);
  if (!p) {
    const qs = new URLSearchParams({ offset: String(offset), limit: '40', sort: sort || 'featured' });
    if (category && category !== 'All') qs.set('category', category);
    if (query) qs.set('q', query);
    p = getJson(`${b}/api/v1/evercart/products?${qs.toString()}`, n).then((r) =>
      r
        ? { hasMore: Boolean(r.hasMore), total: Number(r.total ?? 0), items: (r.items ?? []).map((x: Raw) => mapProduct(x, b, n)) }
        : null,
    );
    pageCache.set(key, p);
    p.then((v) => {
      if (!v) pageCache.delete(key);
    });
  }
  return p;
}

const sources: Sources = {
  loadConfig: async ([baseUrl, runNonce]): Promise<Result<'loadConfig'>> => {
    const b = resolveBase(baseUrl);
    const n = resolveNonce(runNonce);
    const c = await getJson(`${b}/api/v1/evercart/config`, n);
    const cats: string[] = c?.categories ?? ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
    const heroPath: string = c?.heroBanner?.imageUrl ?? '';
    return {
      seasonId: c?.seasonId ?? '', currency: c?.currency ?? 'USD', taxRate: Number(c?.taxRate ?? 0),
      discountCode: c?.discountCode ?? '', discountPct: Number(c?.discountPct ?? 0),
      categories: cats.map((name) => ({ name, slug: name.toLowerCase() })),
      hero: {
        title: c?.heroBanner?.title ?? '', subtitle: c?.heroBanner?.subtitle ?? '',
        imageUrl: heroPath ? `${b}${heroPath}${heroPath.includes('?') ? '&' : '?'}size=512&nonce=${encodeURIComponent(n)}` : '',
      },
    };
  },
  loadProducts: async ([baseUrl, runNonce, category, query, sort, pages]): Promise<Result<'loadProducts'>> => {
    const b = resolveBase(baseUrl);
    const n = resolveNonce(runNonce);
    const seen = new Set<string>();
    const items: Product[] = [];
    let total = 0;
    let hasMore = true;
    for (let i = 0; i < Math.max(1, pages) && hasMore; i++) {
      const page = await fetchPage(b, n, category, query, sort, i * 40);
      if (!page) break;
      total = page.total;
      hasMore = page.hasMore;
      for (const it of page.items) {
        if (seen.has(it.id)) continue;
        seen.add(it.id);
        items.push(it);
      }
    }
    return { total, hasMore: hasMore && items.length < total, items };
  },
  loadProduct: async ([baseUrl, runNonce, id]): Promise<Result<'loadProduct'>> => {
    if (!id) return emptyProduct();
    const b = resolveBase(baseUrl);
    const n = resolveNonce(runNonce);
    const r = await getJson(`${b}/api/v1/evercart/products/${encodeURIComponent(id)}`, n);
    return r ? mapProduct(r, b, n) : emptyProduct();
  },
  quoteCart: async ([cart, promoApplied, discountPct, taxRate]): Promise<Result<'quoteCart'>> => {
    const lines = cart ?? [];
    let subtotal = 0;
    let count = 0;
    for (const l of lines) {
      subtotal += l.unitCents * l.quantity;
      count += l.quantity;
    }
    const discount = promoApplied ? Math.round((subtotal * (discountPct || 0)) / 100) : 0;
    const tax = Math.round((subtotal - discount) * (taxRate || 0));
    return {
      count,
      subtotalText: money(subtotal), discountText: money(discount), taxText: money(tax),
      totalText: money(subtotal - discount + tax), hasDiscount: discount > 0,
    };
  },
  submitCheckout: async ([baseUrl, runNonce, cart, promoCode, seq]): Promise<Result<'submitCheckout'>> => {
    if (!seq || !cart || cart.length === 0) return { orderId: '', acceptedAt: '', totalText: '' };
    const b = resolveBase(baseUrl);
    const n = resolveNonce(runNonce);
    const body: Raw = { items: cart.map((l) => ({ productId: l.productId, quantity: l.quantity })) };
    if (promoCode) body.promoCode = promoCode;
    const r = await getJson(`${b}/api/v1/evercart/checkout`, n, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return {
      orderId: r?.orderId ?? '',
      acceptedAt: r?.acceptedAt ?? '',
      totalText: money(Number(r?.totalCents ?? 0)),
    };
  },
};

export const answer: Answer = (source, args, store, storage, native) =>
  sources[source](args, store, storage, native);
