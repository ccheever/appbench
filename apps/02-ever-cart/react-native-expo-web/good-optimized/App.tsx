import { StatusBar } from 'expo-status-bar';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, Pressable, SafeAreaView, ScrollView,
  StyleSheet, Text, TextInput, View, useWindowDimensions,
} from 'react-native';

// ---------- Environment & networking ----------
const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
const BASE = (params?.get('fixtureBaseUrl') || 'http://127.0.0.1:4747').replace(/\/$/, '');
const NONCE = params?.get('runNonce') || 'dev-local';
const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'X-AppBench-Run-Nonce': NONCE, ...(init?.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
const asset = (path: string, size?: number) =>
  `${BASE}${path}${path.includes('?') ? '&' : '?'}${size ? `size=${size}&` : ''}nonce=${encodeURIComponent(NONCE)}`;
const cardImg = (id: string) => asset(`/assets/product/${id}/main.bmp`, 256);
const GALLERY = ['main', 'angle-2', 'angle-3'];

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt = (cents: number) => money.format(cents / 100);
const stars = (r: number) => { const n = Math.round(r); return '★'.repeat(n) + '☆'.repeat(5 - n); };

// ---------- Types ----------
type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary: string;
  description: string; specs: Spec[]; imageUrl: string; galleryUrls: string[]; accentHex: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; featuredCategory: string; discountCode: string;
  discountPct: number; categories: string[]; productCount: number;
  heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl: string };
};
type Page = { total: number; offset: number; limit: number; hasMore: boolean; items: Product[] };
type Order = { orderId: string; acceptedAt: string; promoApplied: boolean; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };
type Line = { p: Product; qty: number };

const pagePath = (offset: number, category: string, q: string, sort: string) =>
  `/api/v1/evercart/products?${new URLSearchParams({ offset: String(offset), limit: '40', category, q, sort })}`;

// Kick off config + first page in parallel at module evaluation (before first render).
const configPromise = api<Config>('/api/v1/evercart/config');
configPromise.catch(() => {});
const FIRST_PATH = pagePath(0, 'All', '', 'featured');
let firstPage: Promise<Page> | null = api<Page>(FIRST_PATH);
firstPage.catch(() => {});

const SORTS = [
  { key: 'featured', label: 'Featured' },
  { key: 'price-asc', label: 'Price: Low→High' },
  { key: 'price-desc', label: 'Price: High→Low' },
  { key: 'rating', label: 'Rating' },
];
const DEFAULT_CATS = ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];

const THEMES = {
  light: { bg: '#F5F7FB', card: '#FFFFFF', text: '#0F172A', sub: '#526077', border: '#E2E8F0', primary: '#2563EB', onPrimary: '#FFFFFF', chip: '#EEF2FF', ph: '#E8ECF3', ok: '#15803D', bad: '#B91C1C', star: '#B45309', backdrop: 'rgba(15,23,42,0.45)' },
  dark: { bg: '#0B1020', card: '#151C30', text: '#F1F5F9', sub: '#9AA8BF', border: '#27324D', primary: '#60A5FA', onPrimary: '#0B1020', chip: '#1E293B', ph: '#1F2940', ok: '#4ADE80', bad: '#F87171', star: '#FBBF24', backdrop: 'rgba(0,0,0,0.6)' },
};
type Colors = typeof THEMES.light;
const BADGE: Record<string, string> = { Featured: '#2563EB', New: '#059669', 'Best Seller': '#C2410C' };

// ---------- Product card ----------
const ProductCard = memo(function ProductCard({ item, width, c, onOpen, onAdd }: {
  item: Product; width: number; c: Colors; onOpen: (p: Product) => void; onAdd: (p: Product, n?: number) => void;
}) {
  return (
    <Pressable testID={`product-card-${item.id}`} accessibilityRole="button" accessibilityLabel={`${item.brand} ${item.title}`}
      onPress={() => onOpen(item)} style={({ hovered }: any) => [s.card, { width, backgroundColor: c.card, borderColor: hovered ? c.primary : c.border }]}>
      <View style={[s.cardImgWrap, { backgroundColor: c.ph }]}>
        <Image source={{ uri: cardImg(item.id) }} style={s.fill} resizeMode="cover" accessibilityLabel={item.title} />
        {item.badge ? <Text style={[s.badge, { backgroundColor: BADGE[item.badge] || '#475569' }]}>{item.badge}</Text> : null}
      </View>
      <View style={s.cardBody}>
        <Text style={[s.brand, { color: c.sub }]} numberOfLines={1}>{item.brand.toUpperCase()}</Text>
        <Text style={[s.cardTitle, { color: c.text }]} numberOfLines={2}>{item.title}</Text>
        <Text style={[s.rating, { color: c.sub }]} numberOfLines={1}>
          <Text style={{ color: c.star }}>{stars(item.rating)}</Text> {item.rating.toFixed(1)} ({item.reviewCount})
        </Text>
        <View style={s.cardFoot}>
          <Text style={[s.price, { color: c.text }]}>{fmt(item.priceCents)}</Text>
          <Pressable testID={`btn-quick-add-${item.id}`} accessibilityRole="button" accessibilityLabel={`Add ${item.title} to cart`}
            disabled={!item.inStock} onPress={() => onAdd(item)}
            style={({ pressed }) => [s.quickAdd, { backgroundColor: item.inStock ? c.primary : c.border, opacity: pressed ? 0.75 : 1 }]}>
            <Text style={[s.quickAddText, { color: item.inStock ? c.onPrimary : c.sub }]}>{item.inStock ? 'Add' : 'Sold out'}</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
});

// ---------- Product detail ----------
function ProductDetail({ product, c, wide, onBack, onAdd }: {
  product: Product; c: Colors; wide: boolean; onBack: () => void; onAdd: (p: Product, n?: number) => void;
}) {
  const [detail, setDetail] = useState<Product>(product);
  const [idx, setIdx] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const [hydrating, setHydrating] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let live = true;
    api<Product>(`/api/v1/evercart/products/${encodeURIComponent(product.id)}`)
      .then(d => live && setDetail({ ...product, ...d }))
      .catch(() => {})
      .finally(() => live && setHydrating(false));
    return () => { live = false; if (timer.current) clearTimeout(timer.current); };
  }, [product]);

  const imgs = useMemo(() => GALLERY.map(n => asset(`/assets/product/${product.id}/${n}.bmp`, 512)), [product.id]);
  const add = () => {
    onAdd(detail, qty); setAdded(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; setAdded(false); }, 1400);
  };

  return (
    <View testID="screen-pdp" style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, zIndex: 10 }]}>
      <View style={[s.topBar, { backgroundColor: c.card, borderColor: c.border }]}>
        <Pressable testID="btn-pdp-back" accessibilityRole="button" accessibilityLabel="Back to storefront" onPress={onBack}
          style={[s.ghostBtn, { borderColor: c.border }]}>
          <Text style={[s.ghostText, { color: c.text }]}>‹ Back</Text>
        </Pressable>
        <Text style={[s.pdpCrumb, { color: c.sub }]} numberOfLines={1}>{detail.category} / {detail.brand}</Text>
        {hydrating ? <ActivityIndicator color={c.primary} /> : null}
      </View>
      <ScrollView contentContainerStyle={[s.pdpContent, wide && s.rowTop]}>
        <View style={[s.gallery, wide && { flex: 1, maxWidth: 560 }]}>
          <View style={[s.galleryMain, { backgroundColor: c.ph, borderColor: c.border }]}>
            <Image source={{ uri: imgs[idx] }} style={s.fill} resizeMode="cover" accessibilityLabel={`${detail.title} view ${idx + 1}`} />
          </View>
          <View style={s.thumbRow}>
            {imgs.map((u, i) => (
              <Pressable key={u} testID={`pdp-thumb-${i}`} accessibilityRole="button" accessibilityLabel={`Show image ${i + 1}`}
                accessibilityState={{ selected: i === idx }} onPress={() => setIdx(i)}
                style={[s.thumb, { borderColor: i === idx ? c.primary : c.border, backgroundColor: c.ph }]}>
                <Image source={{ uri: u }} style={s.fill} resizeMode="cover" />
              </Pressable>
            ))}
          </View>
        </View>
        <View style={[s.pdpInfo, wide && { flex: 1, paddingLeft: 32 }]}>
          {detail.badge ? <Text style={[s.badgeInline, { backgroundColor: BADGE[detail.badge] || '#475569' }]}>{detail.badge}</Text> : null}
          <Text style={[s.pdpTitle, { color: c.text }]}>{detail.title}</Text>
          <Text style={[s.sku, { color: c.sub }]}>{detail.brand} · SKU {detail.sku}</Text>
          <Text style={[s.rating, { color: c.sub, marginTop: 6 }]}>
            <Text style={{ color: c.star }}>{stars(detail.rating)}</Text> {detail.rating.toFixed(1)} · {detail.reviewCount} reviews
          </Text>
          <Text style={[s.pdpPrice, { color: c.text }]}>{fmt(detail.priceCents)}</Text>
          <Text style={{ color: detail.inStock ? c.ok : c.bad, fontWeight: '600' }}>{detail.inStock ? '● In stock' : '● Out of stock'}</Text>
          <Text style={[s.desc, { color: c.text }]}>{detail.description || detail.summary}</Text>
          <View style={s.buyRow}>
            <View style={[s.stepper, { borderColor: c.border }]}>
              <Pressable testID="pdp-qty-dec" accessibilityRole="button" accessibilityLabel="Decrease quantity" onPress={() => setQty(q => Math.max(1, q - 1))} style={s.stepBtn}>
                <Text style={[s.stepText, { color: c.text }]}>−</Text>
              </Pressable>
              <Text testID="pdp-qty-value" style={[s.stepVal, { color: c.text }]}>{qty}</Text>
              <Pressable testID="pdp-qty-inc" accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={() => setQty(q => Math.min(99, q + 1))} style={s.stepBtn}>
                <Text style={[s.stepText, { color: c.text }]}>+</Text>
              </Pressable>
            </View>
            <Pressable testID="btn-pdp-add-cart" accessibilityRole="button" disabled={!detail.inStock} onPress={add}
              style={({ pressed }) => [s.primaryBtn, { flex: 1, backgroundColor: detail.inStock ? c.primary : c.border, opacity: pressed ? 0.8 : 1 }]}>
              <Text style={[s.primaryText, { color: c.onPrimary }]}>{added ? 'Added ✓' : 'Add to Cart'}</Text>
            </Pressable>
          </View>
          {detail.specs?.length ? (
            <View style={[s.specs, { borderColor: c.border }]}>
              {detail.specs.map((sp, i) => (
                <View key={sp.label + i} style={[s.specRow, { backgroundColor: i % 2 ? 'transparent' : c.chip }]}>
                  <Text style={[s.specLabel, { color: c.sub }]}>{sp.label}</Text>
                  <Text style={[s.specVal, { color: c.text }]}>{sp.value}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

// ---------- App ----------
export default function App() {
  const { width, height } = useWindowDimensions();
  const [dark, setDark] = useState(() => storage?.getItem('evercart.theme') === 'dark');
  const c = dark ? THEMES.dark : THEMES.light;
  useEffect(() => { storage?.setItem('evercart.theme', dark ? 'dark' : 'light'); }, [dark]);

  const [config, setConfig] = useState<Config | null>(null);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('featured');
  const [sortOpen, setSortOpen] = useState(false);
  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [cart, setCart] = useState<Record<string, Line>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState<string | null>(null);

  const listRef = useRef<FlatList<Product>>(null);
  const genRef = useRef(0);
  const loadingRef = useRef(false);
  const nextOffset = useRef(0);
  const hasMoreRef = useRef(true);

  useEffect(() => { configPromise.then(setConfig).catch(e => setError(String(e.message || e))); }, []);
  useEffect(() => {
    const v = query.trim();
    if (v === q) return;
    const t = setTimeout(() => setQ(v), 300);
    return () => clearTimeout(t);
  }, [query, q]);

  const loadPage = useCallback(async (offset: number, gen: number) => {
    loadingRef.current = true; setLoading(true);
    const path = pagePath(offset, category, q, sort);
    const req = path === FIRST_PATH && firstPage ? firstPage : api<Page>(path);
    firstPage = null;
    try {
      const res = await req;
      if (gen !== genRef.current) return;
      setItems(prev => {
        if (offset === 0) return res.items;
        const seen = new Set(prev.map(p => p.id));
        return prev.concat(res.items.filter(p => !seen.has(p.id)));
      });
      nextOffset.current = offset + res.items.length;
      hasMoreRef.current = res.hasMore; setHasMore(res.hasMore); setTotal(res.total); setError(null);
    } catch (e: any) {
      if (gen === genRef.current) setError(String(e?.message || e));
    } finally {
      if (gen === genRef.current) { loadingRef.current = false; setLoading(false); }
    }
  }, [category, q, sort]);

  useEffect(() => {
    const gen = ++genRef.current;
    nextOffset.current = 0; hasMoreRef.current = true; setHasMore(true); setItems([]);
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    loadPage(0, gen);
  }, [loadPage]);

  const onEndReached = useCallback(() => {
    if (!loadingRef.current && hasMoreRef.current && nextOffset.current > 0) loadPage(nextOffset.current, genRef.current);
  }, [loadPage]);

  const addToCart = useCallback((p: Product, n = 1) => {
    setOrder(null);
    setCart(cur => ({ ...cur, [p.id]: { p, qty: (cur[p.id]?.qty || 0) + n } }));
  }, []);
  const setLineQty = (id: string, qty: number) =>
    setCart(cur => { const next = { ...cur }; if (qty <= 0) delete next[id]; else next[id] = { ...next[id], qty }; return next; });
  const openProduct = useCallback((p: Product) => { setSortOpen(false); setSelected(p); }, []);
  const closeProduct = useCallback(() => setSelected(null), []);

  const lines = useMemo(() => Object.values(cart), [cart]);
  const totals = useMemo(() => {
    const count = lines.reduce((a, l) => a + l.qty, 0);
    const subtotal = lines.reduce((a, l) => a + l.p.priceCents * l.qty, 0);
    const discount = promoApplied && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
    const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0));
    return { count, subtotal, discount, tax, total: subtotal - discount + tax };
  }, [lines, promoApplied, config]);
  const count = totals.count;

  const applyPromo = () => {
    if (!config) return;
    if (promoInput.trim().toUpperCase() === config.discountCode.toUpperCase()) {
      setPromoApplied(true); setPromoMsg({ ok: true, text: `${config.discountCode} applied — ${config.discountPct}% off` });
    } else { setPromoApplied(false); setPromoMsg({ ok: false, text: 'That code isn’t valid this season.' }); }
  };

  const checkout = async () => {
    if (!lines.length || checkingOut) return;
    setCheckingOut(true); setCheckoutErr(null);
    try {
      const body: any = { items: lines.map(l => ({ productId: l.p.id, quantity: l.qty })) };
      if (promoApplied && config) body.promoCode = config.discountCode;
      const res = await api<Order>('/api/v1/evercart/checkout', { method: 'POST', body: JSON.stringify(body) });
      setOrder(res); setCart({}); setPromoApplied(false); setPromoInput(''); setPromoMsg(null);
    } catch (e: any) { setCheckoutErr(`Checkout failed: ${e?.message || e}`); }
    finally { setCheckingOut(false); }
  };

  // Layout
  const cols = width >= 1200 ? 4 : width >= 900 ? 3 : 2;
  const contentW = Math.min(width, 1280);
  const padX = Math.max(16, (width - 1280) / 2 + 16);
  const gap = width >= 900 ? 20 : 12;
  const cardW = Math.floor((contentW - 32 - gap * (cols - 1)) / cols);
  const narrow = width < 640;
  const categories = config?.categories?.length ? config.categories : DEFAULT_CATS;
  // Rows that fit in the first viewport (+1) — avoids over-rendering & over-fetching images.
  const rowH = cardW + 120 + gap;
  const initialRows = Math.max(2, Math.ceil(height / rowH) + 1);

  const header = useMemo(() => (
    <View>
      <View testID="hero-banner" style={[s.hero, narrow && s.heroNarrow]}>
        <View style={s.heroText}>
          <Text style={s.heroEyebrow}>{config ? `${config.seasonId} · ${config.featuredCategory}` : 'Featured'}</Text>
          <Text style={s.heroTitle}>{config?.heroBanner.title ?? ' '}</Text>
          <Text style={s.heroSub}>{config?.heroBanner.subtitle ?? ' '}</Text>
          {config ? <Text style={s.heroCode}>Use code {config.discountCode} for {config.discountPct}% off</Text> : null}
        </View>
        <View style={[s.heroImg, narrow && s.heroImgNarrow]}>
          {config ? <Image source={{ uri: asset(config.heroBanner.imageUrl) }} style={s.fill} resizeMode="cover" accessibilityLabel="Featured product" /> : null}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {categories.map(cat => {
          const on = cat === category;
          return (
            <Pressable key={cat} testID={`cat-chip-${cat.toLowerCase()}`} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => setCategory(cat)} style={[s.chip, { backgroundColor: on ? c.primary : c.chip, borderColor: on ? c.primary : c.border }]}>
              <Text style={[s.chipText, { color: on ? c.onPrimary : c.text }]}>{cat}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={[s.resultCount, { color: c.sub }]}>{total ? `${total} products` : ' '}{q ? ` matching “${q}”` : ''}</Text>
    </View>
  ), [config, categories, category, c, total, q, narrow]);

  const footer = useMemo(() => (
    <View style={s.footer}>
      {loading ? <ActivityIndicator color={c.primary} /> : error ? (
        <Pressable onPress={() => loadPage(nextOffset.current, genRef.current)} style={[s.ghostBtn, { borderColor: c.border }]}>
          <Text style={{ color: c.bad }}>Couldn’t load products ({error}). Tap to retry.</Text>
        </Pressable>
      ) : !items.length ? <Text style={{ color: c.sub }}>No products found.</Text>
        : !hasMore ? <Text style={{ color: c.sub }}>You’ve seen all {items.length} products</Text> : null}
    </View>
  ), [loading, error, items.length, hasMore, c, loadPage]);

  const renderItem = useCallback(({ item }: { item: Product }) =>
    <ProductCard item={item} width={cardW} c={c} onOpen={openProduct} onAdd={addToCart} />, [cardW, c, openProduct, addToCart]);
  const colWrap = useMemo(() => ({ gap }), [gap]);
  const contentStyle = useMemo(() => ({ paddingHorizontal: padX, paddingBottom: 32, gap }), [padX, gap]);
  const closeSort = useCallback(() => setSortOpen(false), []);

  return (
    <SafeAreaView style={[s.root, { backgroundColor: c.bg }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <View testID="screen-storefront" style={s.root}>
        <View style={[s.topBar, { backgroundColor: c.card, borderColor: c.border, zIndex: 5, flexWrap: narrow ? 'wrap' : 'nowrap', paddingHorizontal: padX }]}>
          <Text style={[s.logo, { color: c.text }]} accessibilityRole="header">Ever<Text style={{ color: c.primary }}>Cart</Text></Text>
          <TextInput testID="input-search" accessibilityLabel="Search products" placeholder="Search products, brands…" placeholderTextColor={c.sub}
            value={query} onChangeText={setQuery} style={[s.search, { color: c.text, backgroundColor: c.bg, borderColor: c.border }, narrow && { order: 10, flexBasis: '100%' } as any]} />
          <View style={{ position: 'relative' }}>
            <Pressable testID="select-sort" accessibilityRole="button" accessibilityLabel="Sort products" accessibilityState={{ expanded: sortOpen }}
              onPress={() => setSortOpen(o => !o)} style={[s.ghostBtn, { borderColor: c.border }]}>
              <Text style={[s.ghostText, { color: c.text }]} numberOfLines={1}>{SORTS.find(x => x.key === sort)?.label} ▾</Text>
            </Pressable>
            {sortOpen ? (
              <View style={[s.menu, { backgroundColor: c.card, borderColor: c.border }]} role="listbox">
                {SORTS.map(o => (
                  <Pressable key={o.key} testID={`sort-option-${o.key}`} accessibilityRole="button" onPress={() => { setSort(o.key); setSortOpen(false); }}
                    style={({ hovered }: any) => [s.menuItem, (hovered || o.key === sort) && { backgroundColor: c.chip }]}>
                    <Text style={{ color: c.text, fontWeight: o.key === sort ? '700' : '400' }}>{o.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          <Pressable testID="btn-toggle-theme" accessibilityRole="button" accessibilityLabel="Toggle dark mode" onPress={() => setDark(d => !d)} style={[s.iconBtn, { borderColor: c.border }]}>
            <Text style={{ fontSize: 16 }}>{dark ? '☀️' : '🌙'}</Text>
          </Pressable>
          <Pressable testID="btn-open-cart" accessibilityRole="button" accessibilityLabel={`Open cart, ${count} items`} onPress={() => setCartOpen(true)}
            style={[s.iconBtn, { borderColor: c.border }]}>
            <Text style={{ fontSize: 18 }}>🛒</Text>
            <Text testID="cart-badge" style={[s.cartBadge, { backgroundColor: count ? '#DC2626' : c.sub }]}>{count}</Text>
          </Pressable>
        </View>
        <FlatList
          ref={listRef}
          key={`grid-${cols}`}
          testID="product-grid"
          data={items}
          numColumns={cols}
          keyExtractor={keyOf}
          renderItem={renderItem}
          columnWrapperStyle={colWrap}
          contentContainerStyle={contentStyle}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          onEndReached={onEndReached}
          onEndReachedThreshold={1.5}
          initialNumToRender={initialRows * cols}
          maxToRenderPerBatch={cols * 3}
          updateCellsBatchingPeriod={40}
          windowSize={5}
          removeClippedSubviews
          onScrollBeginDrag={closeSort}
        />
      </View>

      {selected ? <ProductDetail key={selected.id} product={selected} c={c} wide={width >= 900} onBack={closeProduct} onAdd={addToCart} /> : null}

      {cartOpen ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 20, flexDirection: 'row' }]}>
          <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: c.backdrop }]} accessibilityLabel="Close cart" onPress={() => setCartOpen(false)} />
          <View testID="drawer-cart" role="dialog" aria-modal accessibilityLabel="Shopping cart"
            style={[s.drawer, { backgroundColor: c.card, width: Math.min(width, 440), borderColor: c.border }]}>
            <View style={[s.drawerHead, { borderColor: c.border }]}>
              <Text style={[s.drawerTitle, { color: c.text }]}>Your Cart ({count})</Text>
              <Pressable testID="btn-close-cart" accessibilityRole="button" accessibilityLabel="Close cart" onPress={() => setCartOpen(false)} style={[s.iconBtn, { borderColor: c.border }]}>
                <Text style={{ color: c.text, fontSize: 16 }}>✕</Text>
              </Pressable>
            </View>
            <ScrollView style={s.root} contentContainerStyle={{ padding: 16, gap: 12 }}>
              {order ? (
                <View style={[s.confirm, { borderColor: c.ok }]}>
                  <Text style={{ color: c.ok, fontWeight: '700', fontSize: 16 }}>✓ Order confirmed</Text>
                  <Text testID="order-confirmation-id" style={[s.orderId, { color: c.text }]}>{order.orderId}</Text>
                  <Text style={{ color: c.sub }}>Charged {fmt(order.totalCents)}{order.promoApplied ? ` · saved ${fmt(order.discountCents)}` : ''}</Text>
                </View>
              ) : null}
              {!lines.length && !order ? <Text style={{ color: c.sub, textAlign: 'center', marginTop: 24 }}>Your cart is empty.</Text> : null}
              {lines.map(({ p, qty }) => (
                <View key={p.id} testID={`cart-line-${p.id}`} style={[s.line, { borderColor: c.border }]}>
                  <View style={[s.lineImg, { backgroundColor: c.ph }]}><Image source={{ uri: cardImg(p.id) }} style={s.fill} resizeMode="cover" /></View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={2}>{p.title}</Text>
                    <Text style={{ color: c.sub, fontSize: 13 }}>{fmt(p.priceCents)} each</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={[s.stepper, { borderColor: c.border }]}>
                        <Pressable testID={`cart-qty-dec-${p.id}`} accessibilityRole="button" accessibilityLabel="Decrease" onPress={() => setLineQty(p.id, qty - 1)} style={s.stepBtnSm}><Text style={{ color: c.text }}>−</Text></Pressable>
                        <Text testID={`cart-qty-${p.id}`} style={{ color: c.text, minWidth: 22, textAlign: 'center', fontWeight: '600' }}>{qty}</Text>
                        <Pressable testID={`cart-qty-inc-${p.id}`} accessibilityRole="button" accessibilityLabel="Increase" onPress={() => setLineQty(p.id, qty + 1)} style={s.stepBtnSm}><Text style={{ color: c.text }}>+</Text></Pressable>
                      </View>
                      <Pressable testID={`cart-remove-${p.id}`} accessibilityRole="button" onPress={() => setLineQty(p.id, 0)}><Text style={{ color: c.bad, fontSize: 13 }}>Remove</Text></Pressable>
                    </View>
                  </View>
                  <Text style={{ color: c.text, fontWeight: '700' }}>{fmt(p.priceCents * qty)}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={[s.drawerFoot, { borderColor: c.border }]}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TextInput testID="input-promo" accessibilityLabel="Promo code" placeholder="Promo code" placeholderTextColor={c.sub} autoCapitalize="characters"
                  value={promoInput} onChangeText={setPromoInput} onSubmitEditing={applyPromo}
                  style={[s.search, { flex: 1, color: c.text, backgroundColor: c.bg, borderColor: c.border }]} />
                <Pressable testID="btn-apply-promo" accessibilityRole="button" onPress={applyPromo} style={[s.ghostBtn, { borderColor: c.primary }]}>
                  <Text style={[s.ghostText, { color: c.primary }]}>Apply</Text>
                </Pressable>
              </View>
              {promoMsg ? <Text testID="promo-message" style={{ color: promoMsg.ok ? c.ok : c.bad, fontSize: 13 }}>{promoMsg.text}</Text> : null}
              <Row label="Subtotal" value={fmt(totals.subtotal)} c={c} />
              {totals.discount ? <Row label={`Discount (${config?.discountCode})`} value={`−${fmt(totals.discount)}`} c={c} accent={c.ok} /> : null}
              <Row label={`Tax (${((config?.taxRate ?? 0) * 100).toFixed(2)}%)`} value={fmt(totals.tax)} c={c} />
              <View style={[s.totalRow, { borderColor: c.border }]}>
                <Text style={[s.totalLabel, { color: c.text }]}>Total</Text>
                <Text testID="cart-total" style={[s.totalLabel, { color: c.text }]}>{fmt(totals.total)}</Text>
              </View>
              {checkoutErr ? <Text style={{ color: c.bad, fontSize: 13 }}>{checkoutErr}</Text> : null}
              <Pressable testID="btn-checkout" accessibilityRole="button" disabled={!lines.length || checkingOut} onPress={checkout}
                style={({ pressed }) => [s.primaryBtn, { backgroundColor: lines.length ? c.primary : c.border, opacity: pressed ? 0.8 : 1 }]}>
                {checkingOut ? <ActivityIndicator color={c.onPrimary} /> : <Text style={[s.primaryText, { color: c.onPrimary }]}>Checkout</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const keyOf = (p: Product) => p.id;

function Row({ label, value, c, accent }: { label: string; value: string; c: Colors; accent?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text style={{ color: c.sub }}>{label}</Text>
      <Text style={{ color: accent || c.text, fontWeight: '600' }}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1 },
  logo: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5, marginRight: 'auto' as any },
  search: { flex: 1, minWidth: 140, height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  ghostBtn: { height: 40, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontWeight: '600', fontSize: 14 },
  iconBtn: { width: 40, height: 40, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  cartBadge: { position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, color: '#fff', fontSize: 12, fontWeight: '800', textAlign: 'center', lineHeight: 20, overflow: 'hidden' },
  menu: { position: 'absolute', top: 46, right: 0, width: 190, borderWidth: 1, borderRadius: 12, paddingVertical: 6, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, zIndex: 50 },
  menuItem: { paddingHorizontal: 14, paddingVertical: 10 },
  hero: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#1E3A8A', borderRadius: 18, overflow: 'hidden', marginTop: 16 },
  heroNarrow: { flexDirection: 'column-reverse', alignItems: 'stretch' },
  heroText: { flex: 1, padding: 24, justifyContent: 'center' },
  heroEyebrow: { color: '#BFDBFE', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  heroTitle: { color: '#fff', fontSize: 28, fontWeight: '800', marginTop: 6, letterSpacing: -0.5 },
  heroSub: { color: '#DBEAFE', fontSize: 15, marginTop: 6, lineHeight: 21 },
  heroCode: { color: '#FDE68A', fontSize: 13, fontWeight: '700', marginTop: 12 },
  heroImg: { width: 240, height: 240, backgroundColor: '#1E40AF' },
  heroImgNarrow: { width: '100%', height: undefined, aspectRatio: 16 / 9 },
  chips: { gap: 8, paddingVertical: 16 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: 18, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontWeight: '600', fontSize: 14 },
  resultCount: { fontSize: 13, marginBottom: 4 },
  card: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  cardImgWrap: { width: '100%', aspectRatio: 1 },
  badge: { position: 'absolute', top: 8, left: 8, color: '#fff', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
  badgeInline: { alignSelf: 'flex-start', color: '#fff', fontSize: 12, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden', marginBottom: 8 },
  cardBody: { padding: 12, gap: 4 },
  brand: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  cardTitle: { fontSize: 15, fontWeight: '600', lineHeight: 19, minHeight: 38 },
  rating: { fontSize: 12 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  price: { fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  quickAdd: { paddingHorizontal: 14, height: 32, borderRadius: 8, justifyContent: 'center' },
  quickAddText: { fontWeight: '700', fontSize: 13 },
  footer: { paddingVertical: 24, alignItems: 'center' },
  pdpCrumb: { flex: 1, fontSize: 14 },
  pdpContent: { padding: 20, maxWidth: 1200, width: '100%', alignSelf: 'center' },
  gallery: { gap: 12 },
  galleryMain: { width: '100%', aspectRatio: 1, borderRadius: 16, overflow: 'hidden', borderWidth: 1 },
  thumbRow: { flexDirection: 'row', gap: 10 },
  thumb: { width: 76, height: 76, borderRadius: 10, borderWidth: 2, overflow: 'hidden' },
  pdpInfo: { paddingTop: 20, gap: 6 },
  pdpTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  sku: { fontSize: 13 },
  pdpPrice: { fontSize: 30, fontWeight: '800', marginTop: 8, fontVariant: ['tabular-nums'] },
  desc: { fontSize: 15, lineHeight: 23, marginTop: 10 },
  buyRow: { flexDirection: 'row', gap: 12, marginTop: 18, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10 },
  stepBtn: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  stepBtnSm: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 20, fontWeight: '600' },
  stepVal: { minWidth: 28, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  primaryBtn: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  primaryText: { fontSize: 16, fontWeight: '700' },
  specs: { marginTop: 22, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  specRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10 },
  specLabel: { width: 130, fontSize: 14 },
  specVal: { flex: 1, fontSize: 14, fontWeight: '500' },
  drawer: { marginLeft: 'auto' as any, height: '100%', borderLeftWidth: 1, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 24 },
  drawerHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  drawerTitle: { fontSize: 20, fontWeight: '800' },
  line: { flexDirection: 'row', gap: 12, paddingBottom: 12, borderBottomWidth: 1, alignItems: 'flex-start' },
  lineImg: { width: 64, height: 64, borderRadius: 10, overflow: 'hidden' },
  drawerFoot: { padding: 16, gap: 10, borderTopWidth: 1 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 10 },
  totalLabel: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  confirm: { borderWidth: 1.5, borderRadius: 12, padding: 14, gap: 4 },
  orderId: { fontSize: 18, fontWeight: '800', letterSpacing: 0.5 },
});
