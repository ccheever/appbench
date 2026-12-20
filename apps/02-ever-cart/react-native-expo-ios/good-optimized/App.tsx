import { StatusBar } from 'expo-status-bar';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, FlatList, Image, Platform, Pressable, SafeAreaView, ScrollView,
  StyleSheet, Text, TextInput, View, useColorScheme, useWindowDimensions,
} from 'react-native';

// ---------- Environment / networking ----------
const params = typeof window !== 'undefined' && window.location ? new URLSearchParams(window.location.search) : null;
const BASE = (params?.get('fixtureBaseUrl') || 'http://127.0.0.1:4747').replace(/\/$/, '');
const NONCE = params?.get('runNonce') || 'dev-local';
const store = typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { 'X-AppBench-Run-Nonce': NONCE, ...((init?.headers as Record<string, string>) || {}) },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}
function asset(path: string, size?: number) {
  const root = /^https?:\/\//.test(path) ? path : BASE + path;
  const sep = root.includes('?') ? '&' : '?';
  return `${root}${sep}${size ? `size=${size}&` : ''}nonce=${encodeURIComponent(NONCE)}`;
}
const FMT = new Map<string, Intl.NumberFormat>();
const money = (cents: number, cur = 'USD') => {
  let f = FMT.get(cur);
  if (!f) { f = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }); FMT.set(cur, f); }
  return f.format(cents / 100);
};

// ---------- Types ----------
type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string; priceCents: number;
  rating: number; reviewCount: number; inStock: boolean; badge?: string | null; summary?: string;
  description?: string; specs?: Spec[]; imageUrl: string; galleryUrls?: string[]; accentHex?: string;
};
type Config = {
  seasonId: string; currency: string; taxRate: number; discountCode: string; discountPct: number;
  categories: string[]; heroBanner: { title: string; subtitle: string; imageUrl: string; svgUrl?: string };
};
type Page = { total: number; offset: number; limit: number; hasMore: boolean; items: Product[] };
type Line = { product: Product; qty: number };
type Order = { orderId: string; acceptedAt: string; promoApplied: boolean; subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };

const pageQs = (offset: number, category: string, q: string, sort: string) =>
  new URLSearchParams({ offset: String(offset), limit: '40', category, q, sort }).toString();

// Kick off critical requests at module evaluation (before first render) for faster first API.
let configP: Promise<Config> | null = api<Config>('/api/v1/evercart/config');
let firstPageP: Promise<Page> | null = api<Page>(`/api/v1/evercart/products?${pageQs(0, 'All', '', 'featured')}`);
configP.catch(() => {}); firstPageP.catch(() => {});

const SORTS = [
  { key: 'featured', label: 'Featured' },
  { key: 'price-asc', label: 'Price: Low→High' },
  { key: 'price-desc', label: 'Price: High→Low' },
  { key: 'rating', label: 'Rating' },
];
const FALLBACK_CATS = ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
const VIEWS = ['main', 'angle-2', 'angle-3'];

const THEMES = {
  light: { bg: '#F4F6FB', card: '#FFFFFF', text: '#0F172A', sub: '#526077', border: '#E2E8F0', accent: '#2563EB', onAccent: '#FFFFFF', chip: '#E8EEFF', ph: '#E6E9F0', star: '#B45309', ok: '#15803D', bad: '#B91C1C', overlay: 'rgba(15,23,42,0.5)' },
  dark: { bg: '#0A0F1E', card: '#141B2E', text: '#F1F5F9', sub: '#A6B3C8', border: '#27324D', accent: '#60A5FA', onAccent: '#0A0F1E', chip: '#1E2A47', ph: '#1F2840', star: '#FBBF24', ok: '#4ADE80', bad: '#F87171', overlay: 'rgba(0,0,0,0.65)' },
};
type Theme = typeof THEMES.light;
const BADGE_COLORS: Record<string, string> = { Featured: '#1D4ED8', New: '#047857', 'Best Seller': '#B45309' };
const GAP = 12;
const COL_STYLE = { paddingHorizontal: GAP, gap: GAP };
const CONTENT_STYLE = { paddingTop: GAP, paddingBottom: 32, gap: GAP };
const keyOf = (p: Product) => p.id;

// ---------- Product card ----------
const ProductCard = memo(function ProductCard({ p, width, t, onOpen, onAdd }: {
  p: Product; width: number; t: Theme; onOpen: (p: Product) => void; onAdd: (p: Product) => void;
}) {
  return (
    <Pressable testID={`product-card-${p.id}`} accessibilityRole="button" accessibilityLabel={`${p.brand} ${p.title}`}
      onPress={() => onOpen(p)} style={[s.card, { width, backgroundColor: t.card, borderColor: t.border }]}>
      <View style={[s.cardImgWrap, { backgroundColor: t.ph }]}>
        <Image source={{ uri: asset(`/assets/product/${p.id}/main.bmp`, 256) }} style={s.fill} resizeMode="cover" />
        {p.badge ? (
          <View style={[s.badge, { backgroundColor: BADGE_COLORS[p.badge] || '#334155' }]}>
            <Text style={s.badgeText}>{p.badge}</Text>
          </View>
        ) : null}
      </View>
      <View style={s.cardBody}>
        <Text style={[s.brand, { color: t.sub }]} numberOfLines={1}>{p.brand.toUpperCase()}</Text>
        <Text style={[s.cardTitle, { color: t.text }]} numberOfLines={2}>{p.title}</Text>
        <Text style={[s.rating, { color: t.sub }]}>
          <Text style={{ color: t.star }}>★ {p.rating.toFixed(1)}</Text> ({p.reviewCount})
        </Text>
        <View style={s.rowBetween}>
          <Text style={[s.price, { color: t.text }]}>{money(p.priceCents)}</Text>
          <Pressable testID={`btn-quick-add-${p.id}`} accessibilityRole="button" accessibilityLabel={`Add ${p.title}`}
            disabled={!p.inStock} onPress={() => onAdd(p)}
            style={({ pressed }) => [s.addBtn, { backgroundColor: p.inStock ? t.accent : t.border, opacity: pressed ? 0.75 : 1 }]}>
            <Text style={[s.addText, { color: p.inStock ? t.onAccent : t.sub }]}>{p.inStock ? 'Add' : 'Sold out'}</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
});

// ---------- PDP ----------
function PDP({ summary, t, wide, onBack, onAdd, onCart, count }: {
  summary: Product; t: Theme; wide: boolean; onBack: () => void; onAdd: (p: Product, q: number) => void; onCart: () => void; count: number;
}) {
  const [p, setP] = useState<Product>(summary);
  const [sel, setSel] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let live = true;
    api<Product>(`/api/v1/evercart/products/${encodeURIComponent(summary.id)}`).then((d) => live && setP(d)).catch(() => {});
    return () => { live = false; if (timer.current) clearTimeout(timer.current); };
  }, [summary.id]);
  const add = () => {
    onAdd(p, qty); setAdded(true); setQty(1);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { timer.current = null; setAdded(false); }, 1600);
  };
  return (
    <View testID="screen-pdp" style={[StyleSheet.absoluteFill, { backgroundColor: t.bg, zIndex: 20 }]}>
      <View style={[s.topBar, { borderColor: t.border, backgroundColor: t.card }]}>
        <Pressable testID="btn-pdp-back" accessibilityRole="button" accessibilityLabel="Back to storefront" onPress={onBack} style={[s.iconBtn, { borderColor: t.border }]}>
          <Text style={[s.iconText, { color: t.text }]}>‹ Back</Text>
        </Pressable>
        <Text style={[s.logo, { color: t.text, flex: 1, textAlign: 'center' }]} numberOfLines={1}>{p.brand}</Text>
        <Pressable testID="btn-pdp-open-cart" accessibilityRole="button" accessibilityLabel={`Open cart, ${count} items`} onPress={onCart} style={[s.iconBtn, { borderColor: t.border }]}>
          <Text style={[s.iconText, { color: t.text }]}>🛒 {count}</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[s.pdpContent, wide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
        <View style={[s.gallery, wide && { width: 520, marginRight: 32 }]}>
          <View style={[s.pdpImg, { backgroundColor: t.ph }]}>
            <Image key={sel} source={{ uri: asset(`/assets/product/${p.id}/${VIEWS[sel]}.bmp`, 512) }} style={s.fill} resizeMode="cover"
              accessibilityLabel={`${p.title} view ${sel + 1}`} />
          </View>
          <View style={s.thumbRow}>
            {VIEWS.map((v, i) => (
              <Pressable key={v} testID={`pdp-thumb-${i}`} accessibilityRole="button" accessibilityLabel={`Show image ${i + 1}`}
                accessibilityState={{ selected: sel === i }} onPress={() => setSel(i)}
                style={[s.thumb, { borderColor: sel === i ? t.accent : t.border, backgroundColor: t.ph }]}>
                <Image source={{ uri: asset(`/assets/product/${p.id}/${v}.bmp`, 256) }} style={s.fill} resizeMode="cover" />
              </Pressable>
            ))}
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {p.badge ? <Text style={[s.pdpBadge, { color: BADGE_COLORS[p.badge] ? t.accent : t.sub }]}>{p.badge.toUpperCase()}</Text> : null}
          <Text style={[s.pdpTitle, { color: t.text }]}>{p.title}</Text>
          <Text style={[s.small, { color: t.sub }]}>SKU {p.sku} · {p.category}</Text>
          <Text style={[s.rating, { color: t.sub, marginTop: 8 }]}><Text style={{ color: t.star }}>★ {p.rating.toFixed(1)}</Text> · {p.reviewCount} reviews</Text>
          <Text style={[s.pdpPrice, { color: t.text }]}>{money(p.priceCents)}</Text>
          <Text style={[s.stock, { color: p.inStock ? t.ok : t.bad }]}>{p.inStock ? '● In stock' : '● Out of stock'}</Text>
          <Text style={[s.desc, { color: t.text }]}>{p.description || p.summary}</Text>
          {p.specs?.length ? (
            <View style={[s.specs, { borderColor: t.border, backgroundColor: t.card }]}>
              {p.specs.map((sp, i) => (
                <View key={sp.label + i} style={[s.specRow, i > 0 && { borderTopWidth: 1, borderColor: t.border }]}>
                  <Text style={[s.specLabel, { color: t.sub }]}>{sp.label}</Text>
                  <Text style={[s.specValue, { color: t.text }]}>{sp.value}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={[s.rowBetween, { marginTop: 20 }]}>
            <View style={[s.stepper, { borderColor: t.border, backgroundColor: t.card }]}>
              <Pressable testID="pdp-qty-dec" accessibilityRole="button" accessibilityLabel="Decrease quantity" onPress={() => setQty((q) => Math.max(1, q - 1))} style={s.stepBtn}>
                <Text style={[s.stepText, { color: t.text }]}>−</Text>
              </Pressable>
              <Text testID="pdp-qty-value" style={[s.qtyVal, { color: t.text }]}>{qty}</Text>
              <Pressable testID="pdp-qty-inc" accessibilityRole="button" accessibilityLabel="Increase quantity" onPress={() => setQty((q) => Math.min(99, q + 1))} style={s.stepBtn}>
                <Text style={[s.stepText, { color: t.text }]}>+</Text>
              </Pressable>
            </View>
            <Pressable testID="btn-pdp-add-cart" accessibilityRole="button" disabled={!p.inStock} onPress={add}
              style={({ pressed }) => [s.primary, { flex: 1, marginLeft: 12, backgroundColor: p.inStock ? t.accent : t.border, opacity: pressed ? 0.8 : 1 }]}>
              <Text style={[s.primaryText, { color: t.onAccent }]}>{added ? 'Added ✓' : 'Add to Cart'}</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

// ---------- App ----------
export default function App() {
  const scheme = useColorScheme();
  const [mode, setMode] = useState<'light' | 'dark'>(() => (store?.getItem('evercart.theme') as 'light' | 'dark') || (scheme === 'dark' ? 'dark' : 'light'));
  const t = THEMES[mode];
  const toggleTheme = () => setMode((m) => { const n = m === 'light' ? 'dark' : 'light'; store?.setItem('evercart.theme', n); return n; });

  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const cols = width >= 1200 ? 4 : wide ? 3 : 2;
  const gridW = Math.min(width, 1280);
  const cardW = Math.floor((gridW - GAP * (cols + 1)) / cols);

  const [config, setConfig] = useState<Config | null>(null);
  const [configErr, setConfigErr] = useState<string | null>(null);
  const loadConfig = useCallback(() => {
    setConfigErr(null);
    const p = configP || api<Config>('/api/v1/evercart/config');
    configP = null;
    p.then(setConfig).catch((e) => setConfigErr(e.message));
  }, []);
  useEffect(loadConfig, [loadConfig]);

  const [category, setCategory] = useState('All');
  const [searchText, setSearchText] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('featured');
  const [sortOpen, setSortOpen] = useState(false);
  useEffect(() => {
    const q = searchText.trim();
    if (q === query) return;
    const h = setTimeout(() => setQuery(q), 300);
    return () => clearTimeout(h);
  }, [searchText, query]);

  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0), busy = useRef(false), offsetRef = useRef(0), moreRef = useRef(true);
  const listRef = useRef<FlatList<Product>>(null);

  const loadPage = useCallback(async (reset: boolean) => {
    if (!reset && (busy.current || !moreRef.current)) return;
    const id = reset ? ++req.current : req.current;
    const offset = reset ? 0 : offsetRef.current;
    busy.current = true; setLoading(true);
    try {
      let pending: Promise<Page>;
      if (reset && firstPageP && category === 'All' && query === '' && sort === 'featured') pending = firstPageP;
      else pending = api<Page>(`/api/v1/evercart/products?${pageQs(offset, category, query, sort)}`);
      firstPageP = null;
      const res = await pending;
      if (id !== req.current) return;
      setItems((prev) => {
        const base = reset ? [] : prev;
        const seen = new Set(base.map((x) => x.id));
        return base.concat(res.items.filter((x) => !seen.has(x.id)));
      });
      offsetRef.current = offset + res.items.length;
      moreRef.current = res.hasMore && res.items.length > 0;
      setTotal(res.total); setError(null);
    } catch (e: any) {
      if (id === req.current) setError(e?.message || 'Network error');
    } finally {
      if (id === req.current) { busy.current = false; setLoading(false); }
    }
  }, [category, query, sort]);
  useEffect(() => {
    moreRef.current = true;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    loadPage(true);
  }, [loadPage]);
  const onEndReached = useCallback(() => { loadPage(false); }, [loadPage]);

  // Cart
  const [cart, setCart] = useState<Line[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<string | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutErr, setCheckoutErr] = useState<string | null>(null);

  const addToCart = useCallback((p: Product, qty = 1) => {
    setCart((prev) => {
      const i = prev.findIndex((l) => l.product.id === p.id);
      if (i < 0) return [...prev, { product: p, qty }];
      const next = prev.slice(); next[i] = { ...next[i], qty: next[i].qty + qty }; return next;
    });
    setOrder(null);
  }, []);
  const quickAdd = useCallback((p: Product) => addToCart(p, 1), [addToCart]);
  const setLineQty = (id: string, d: number) =>
    setCart((prev) => prev.map((l) => (l.product.id === id ? { ...l, qty: l.qty + d } : l)).filter((l) => l.qty > 0));
  const remove = (id: string) => setCart((prev) => prev.filter((l) => l.product.id !== id));
  const count = cart.reduce((n, l) => n + l.qty, 0);

  const subtotal = cart.reduce((n, l) => n + l.product.priceCents * l.qty, 0);
  const discount = promo && config ? Math.round((subtotal * config.discountPct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (config?.taxRate ?? 0));
  const grand = subtotal - discount + tax;
  const cur = config?.currency || 'USD';

  const applyPromo = () => {
    const code = promoInput.trim().toUpperCase();
    if (config && code && code === config.discountCode.toUpperCase()) {
      setPromo(config.discountCode); setPromoMsg(`${config.discountCode} applied — ${config.discountPct}% off`);
    } else { setPromo(null); setPromoMsg('Invalid promo code'); }
  };
  const checkout = async () => {
    if (!cart.length || checkingOut) return;
    setCheckingOut(true); setCheckoutErr(null);
    try {
      const res = await api<Order>('/api/v1/evercart/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cart.map((l) => ({ productId: l.product.id, quantity: l.qty })), ...(promo ? { promoCode: promo } : {}) }),
      });
      setOrder(res); setCart([]); setPromo(null); setPromoInput(''); setPromoMsg(null);
    } catch (e: any) { setCheckoutErr(e?.message || 'Checkout failed'); }
    finally { setCheckingOut(false); }
  };

  const [pdp, setPdp] = useState<Product | null>(null);
  const openProduct = useCallback((p: Product) => setPdp(p), []);
  const closePdp = useCallback(() => setPdp(null), []);
  const openCart = useCallback(() => setCartOpen(true), []);

  const renderItem = useCallback(({ item }: { item: Product }) => (
    <ProductCard p={item} width={cardW} t={t} onOpen={openProduct} onAdd={quickAdd} />
  ), [cardW, t, openProduct, quickAdd]);

  const cats = config?.categories?.length ? config.categories : FALLBACK_CATS;
  const header = useMemo(() => (
    <View>
      <View testID="hero-banner" style={[s.hero, { backgroundColor: t.ph, marginHorizontal: GAP }]}>
        {config ? <Image source={{ uri: asset(config.heroBanner.imageUrl) }} style={s.fill} resizeMode="cover" accessibilityLabel={config.heroBanner.title} /> : null}
        <View style={s.heroShade}>
          <Text style={s.heroKicker}>{config ? `${config.seasonId} · ${config.discountCode} for ${config.discountPct}% off` : 'Loading…'}</Text>
          <Text style={s.heroTitle}>{config?.heroBanner.title ?? ' '}</Text>
          <Text style={s.heroSub} numberOfLines={2}>{config?.heroBanner.subtitle ?? ''}</Text>
        </View>
      </View>
      {configErr ? (
        <Pressable onPress={loadConfig} style={{ padding: 12 }}><Text style={{ color: t.bad }}>Config failed ({configErr}). Tap to retry.</Text></Pressable>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {cats.map((c) => {
          const on = c === category;
          return (
            <Pressable key={c} testID={`cat-chip-${c.toLowerCase()}`} accessibilityRole="button" accessibilityState={{ selected: on }}
              onPress={() => setCategory(c)} style={[s.chip, { backgroundColor: on ? t.accent : t.chip, borderColor: on ? t.accent : t.border }]}>
              <Text style={[s.chipText, { color: on ? t.onAccent : t.text }]}>{c}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={[s.small, { color: t.sub, marginHorizontal: GAP + 4, marginBottom: 8 }]}>
        {total} products{category !== 'All' ? ` in ${category}` : ''}{query ? ` matching “${query}”` : ''}
      </Text>
    </View>
  ), [config, configErr, cats, category, total, query, t, loadConfig]);

  const empty = useMemo(() => (loading ? null : (
    <Text style={[s.empty, { color: t.sub }]}>{error ? `Could not load products (${error}).` : 'No products found.'}</Text>
  )), [loading, error, t]);
  const footer = useMemo(() => (
    loading ? <ActivityIndicator style={{ margin: 24 }} color={t.accent} /> :
    error && items.length ? (
      <Pressable onPress={onEndReached} style={{ padding: 16, alignItems: 'center' }}><Text style={{ color: t.bad }}>Load failed — tap to retry</Text></Pressable>
    ) : items.length && !moreRef.current ? <Text style={[s.empty, { color: t.sub }]}>You've seen all {items.length} products</Text> : null
  ), [loading, error, items.length, t, onEndReached]);

  const sortLabel = SORTS.find((x) => x.key === sort)?.label;

  return (
    <SafeAreaView style={[s.root, { backgroundColor: t.bg }]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <View testID="screen-storefront" style={s.root}>
        <View style={[s.topBar, { borderColor: t.border, backgroundColor: t.card, zIndex: 10, flexWrap: wide ? 'nowrap' : 'wrap' }]}>
          <Text style={[s.logo, { color: t.text }]} accessibilityRole="header">Ever<Text style={{ color: t.accent }}>Cart</Text></Text>
          <View style={[s.searchWrap, wide ? { flex: 1, marginHorizontal: 16 } : { order: 3, width: '100%', marginTop: 10 } as any]}>
            <TextInput testID="input-search" value={searchText} onChangeText={setSearchText} placeholder="Search products, brands…"
              placeholderTextColor={t.sub} accessibilityLabel="Search products" autoCorrect={false}
              style={[s.input, { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.bg }]} />
            <View style={{ marginLeft: 8 }}>
              <Pressable testID="select-sort" accessibilityRole="button" accessibilityLabel={`Sort: ${sortLabel}`} onPress={() => setSortOpen((o) => !o)}
                style={[s.sortBtn, { borderColor: t.border, backgroundColor: t.bg }]}>
                <Text style={[s.sortText, { color: t.text }]} numberOfLines={1}>{sortLabel} ▾</Text>
              </Pressable>
              {sortOpen ? (
                <View style={[s.menu, { backgroundColor: t.card, borderColor: t.border }]} accessibilityRole="menu">
                  {SORTS.map((o) => (
                    <Pressable key={o.key} testID={`sort-option-${o.key}`} accessibilityRole="menuitem" onPress={() => { setSort(o.key); setSortOpen(false); }}
                      style={[s.menuItem, o.key === sort && { backgroundColor: t.chip }]}>
                      <Text style={{ color: t.text, fontWeight: o.key === sort ? '700' : '500' }}>{o.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
          <View style={[s.row, !wide && { marginLeft: 'auto' }]}>
            <Pressable testID="btn-theme" accessibilityRole="button" accessibilityLabel="Toggle dark mode" onPress={toggleTheme} style={[s.iconBtn, { borderColor: t.border }]}>
              <Text style={[s.iconText, { color: t.text }]}>{mode === 'dark' ? '☀︎' : '☾'}</Text>
            </Pressable>
            <Pressable testID="btn-open-cart" accessibilityRole="button" accessibilityLabel={`Open cart, ${count} items`} onPress={openCart}
              style={[s.iconBtn, { borderColor: t.border, marginLeft: 8 }]}>
              <Text style={[s.iconText, { color: t.text }]}>🛒 Cart</Text>
              <View style={[s.cartBadge, { backgroundColor: count ? t.accent : t.sub }]}>
                <Text testID="cart-badge" style={[s.cartBadgeText, { color: t.onAccent }]}>{count}</Text>
              </View>
            </Pressable>
          </View>
        </View>
        <View style={{ flex: 1, width: gridW, alignSelf: 'center' }}>
          <FlatList
            ref={listRef}
            testID="product-grid"
            accessibilityRole="list"
            key={`grid-${cols}`}
            data={items}
            numColumns={cols}
            keyExtractor={keyOf}
            renderItem={renderItem}
            ListHeaderComponent={header}
            columnWrapperStyle={COL_STYLE}
            contentContainerStyle={CONTENT_STYLE}
            onEndReached={onEndReached}
            onEndReachedThreshold={1.5}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            updateCellsBatchingPeriod={30}
            windowSize={5}
            removeClippedSubviews={Platform.OS !== 'web'}
            ListEmptyComponent={empty}
            ListFooterComponent={footer}
          />
        </View>
      </View>

      {pdp ? <PDP summary={pdp} t={t} wide={wide} onBack={closePdp} onAdd={addToCart} onCart={openCart} count={count} /> : null}

      {cartOpen ? (
        <View style={[StyleSheet.absoluteFill, { zIndex: 30, justifyContent: wide ? 'flex-start' : 'flex-end', alignItems: wide ? 'flex-end' : 'stretch' }]}>
          <Pressable accessibilityLabel="Close cart" onPress={() => setCartOpen(false)} style={[StyleSheet.absoluteFill, { backgroundColor: t.overlay }]} />
          <View testID="drawer-cart" role="dialog" aria-modal accessibilityLabel="Shopping cart"
            style={[s.drawer, { backgroundColor: t.card }, wide ? { width: 420, height: '100%' } : { maxHeight: '88%', borderTopLeftRadius: 20, borderTopRightRadius: 20 }]}>
            <View style={[s.rowBetween, { padding: 16, borderBottomWidth: 1, borderColor: t.border }]}>
              <Text style={[s.drawerTitle, { color: t.text }]}>Your Cart ({count})</Text>
              <Pressable testID="btn-close-cart" accessibilityRole="button" accessibilityLabel="Close cart" onPress={() => setCartOpen(false)} style={[s.iconBtn, { borderColor: t.border }]}>
                <Text style={[s.iconText, { color: t.text }]}>✕</Text>
              </Pressable>
            </View>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 16 }}>
              {order ? (
                <View style={[s.confirm, { borderColor: t.ok }]}>
                  <Text style={{ color: t.ok, fontWeight: '800', fontSize: 16 }}>✓ Order confirmed</Text>
                  <Text testID="order-confirmation-id" style={[s.orderId, { color: t.text }]}>{order.orderId}</Text>
                  <Text style={[s.small, { color: t.sub }]}>Charged {money(order.totalCents, cur)}{order.promoApplied ? ' · promo applied' : ''}</Text>
                </View>
              ) : null}
              {!cart.length && !order ? <Text style={[s.empty, { color: t.sub }]}>Your cart is empty.</Text> : null}
              {cart.map(({ product: p, qty }) => (
                <View key={p.id} testID={`cart-item-${p.id}`} style={[s.line, { borderColor: t.border }]}>
                  <View style={[s.lineImg, { backgroundColor: t.ph }]}>
                    <Image source={{ uri: asset(`/assets/product/${p.id}/main.bmp`, 256) }} style={s.fill} resizeMode="cover" />
                  </View>
                  <View style={{ flex: 1, marginLeft: 12 }}>
                    <Text style={[s.lineTitle, { color: t.text }]} numberOfLines={2}>{p.title}</Text>
                    <Text style={[s.small, { color: t.sub }]}>{money(p.priceCents, cur)} each</Text>
                    <View style={[s.row, { marginTop: 6 }]}>
                      <View style={[s.stepper, { borderColor: t.border, height: 34 }]}>
                        <Pressable testID={`cart-dec-${p.id}`} accessibilityRole="button" accessibilityLabel="Decrease" onPress={() => setLineQty(p.id, -1)} style={s.stepBtnSm}><Text style={[s.stepText, { color: t.text }]}>−</Text></Pressable>
                        <Text testID={`cart-qty-${p.id}`} style={[s.qtyVal, { color: t.text, minWidth: 24 }]}>{qty}</Text>
                        <Pressable testID={`cart-inc-${p.id}`} accessibilityRole="button" accessibilityLabel="Increase" onPress={() => setLineQty(p.id, 1)} style={s.stepBtnSm}><Text style={[s.stepText, { color: t.text }]}>+</Text></Pressable>
                      </View>
                      <Pressable testID={`cart-remove-${p.id}`} accessibilityRole="button" onPress={() => remove(p.id)} style={{ marginLeft: 12, padding: 6 }}>
                        <Text style={{ color: t.bad, fontWeight: '600' }}>Remove</Text>
                      </Pressable>
                    </View>
                  </View>
                  <Text style={[s.linePrice, { color: t.text }]}>{money(p.priceCents * qty, cur)}</Text>
                </View>
              ))}
            </ScrollView>
            <View style={[s.summary, { borderColor: t.border }]}>
              <View style={s.row}>
                <TextInput testID="input-promo" value={promoInput} onChangeText={setPromoInput} placeholder="Promo code" placeholderTextColor={t.sub}
                  autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Promo code" onSubmitEditing={applyPromo}
                  style={[s.input, { flex: 1, color: t.text, borderColor: t.border, backgroundColor: t.bg }]} />
                <Pressable testID="btn-apply-promo" accessibilityRole="button" onPress={applyPromo} style={[s.applyBtn, { borderColor: t.accent }]}>
                  <Text style={{ color: t.accent, fontWeight: '700' }}>Apply</Text>
                </Pressable>
              </View>
              {promoMsg ? <Text style={[s.small, { color: promo ? t.ok : t.bad, marginTop: 6 }]}>{promoMsg}</Text> : null}
              <View style={[s.rowBetween, s.sumRow]}><Text style={{ color: t.sub }}>Subtotal</Text><Text style={{ color: t.text }}>{money(subtotal, cur)}</Text></View>
              {promo ? <View style={[s.rowBetween, s.sumRow]}><Text style={{ color: t.ok }}>Discount ({promo})</Text><Text style={{ color: t.ok }}>−{money(discount, cur)}</Text></View> : null}
              <View style={[s.rowBetween, s.sumRow]}><Text style={{ color: t.sub }}>Tax ({((config?.taxRate ?? 0) * 100).toFixed(2)}%)</Text><Text style={{ color: t.text }}>{money(tax, cur)}</Text></View>
              <View style={[s.rowBetween, s.sumRow]}>
                <Text style={[s.totalText, { color: t.text }]}>Total</Text>
                <Text testID="cart-total" style={[s.totalText, { color: t.text }]}>{money(grand, cur)}</Text>
              </View>
              {checkoutErr ? <Text style={{ color: t.bad, marginTop: 4 }}>{checkoutErr}</Text> : null}
              <Pressable testID="btn-checkout" accessibilityRole="button" disabled={!cart.length || checkingOut} onPress={checkout}
                style={({ pressed }) => [s.primary, { marginTop: 12, backgroundColor: cart.length ? t.accent : t.border, opacity: pressed ? 0.8 : 1 }]}>
                {checkingOut ? <ActivityIndicator color={t.onAccent} /> : <Text style={[s.primaryText, { color: cart.length ? t.onAccent : t.sub }]}>Checkout</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  logo: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  searchWrap: { flexDirection: 'row', alignItems: 'center' },
  input: { height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 15 },
  sortBtn: { height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, justifyContent: 'center', maxWidth: 170 },
  sortText: { fontSize: 14, fontWeight: '600' },
  menu: { position: 'absolute', top: 44, right: 0, width: 190, borderWidth: 1, borderRadius: 10, paddingVertical: 4, zIndex: 50, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  menuItem: { paddingHorizontal: 14, paddingVertical: 10 },
  iconBtn: { height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 15, fontWeight: '600' },
  cartBadge: { marginLeft: 6, minWidth: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  cartBadgeText: { fontSize: 12, fontWeight: '800' },
  hero: { height: 190, borderRadius: 16, overflow: 'hidden' },
  heroShade: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(8,12,28,0.45)', padding: 20, justifyContent: 'flex-end' },
  heroKicker: { color: '#C7D7FF', fontSize: 12, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  heroTitle: { color: '#FFFFFF', fontSize: 26, fontWeight: '800', marginTop: 4 },
  heroSub: { color: '#E2E8F0', fontSize: 15, marginTop: 4 },
  chips: { paddingHorizontal: 12, paddingVertical: 12, gap: 8 },
  chip: { paddingHorizontal: 16, height: 36, borderRadius: 18, borderWidth: 1, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '600' },
  card: { borderRadius: 14, borderWidth: 1, overflow: 'hidden' },
  cardImgWrap: { width: '100%', aspectRatio: 1 },
  badge: { position: 'absolute', top: 8, left: 8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  badgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  cardBody: { padding: 10 },
  brand: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  cardTitle: { fontSize: 14, fontWeight: '600', lineHeight: 19, minHeight: 38, marginTop: 2 },
  rating: { fontSize: 12, marginTop: 4 },
  price: { fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  addBtn: { paddingHorizontal: 14, height: 32, borderRadius: 8, justifyContent: 'center', marginTop: 6 },
  addText: { fontSize: 13, fontWeight: '700' },
  empty: { textAlign: 'center', padding: 24, fontSize: 14 },
  small: { fontSize: 13 },
  pdpContent: { padding: 16, paddingBottom: 48, maxWidth: 1180, width: '100%', alignSelf: 'center' },
  gallery: { marginBottom: 20 },
  pdpImg: { width: '100%', aspectRatio: 1, borderRadius: 16, overflow: 'hidden' },
  thumbRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  thumb: { width: 76, height: 76, borderRadius: 10, borderWidth: 2, overflow: 'hidden' },
  pdpBadge: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, marginBottom: 4 },
  pdpTitle: { fontSize: 26, fontWeight: '800', letterSpacing: -0.3 },
  pdpPrice: { fontSize: 28, fontWeight: '800', marginTop: 10 },
  stock: { fontSize: 14, fontWeight: '700', marginTop: 4 },
  desc: { fontSize: 15, lineHeight: 22, marginTop: 14 },
  specs: { borderWidth: 1, borderRadius: 12, marginTop: 16 },
  specRow: { flexDirection: 'row', paddingHorizontal: 14, paddingVertical: 10 },
  specLabel: { width: 120, fontSize: 14, fontWeight: '600' },
  specValue: { flex: 1, fontSize: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, height: 48 },
  stepBtn: { width: 44, height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepBtnSm: { width: 32, height: '100%', alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 20, fontWeight: '700' },
  qtyVal: { minWidth: 32, textAlign: 'center', fontSize: 16, fontWeight: '700' },
  primary: { height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16, fontWeight: '800' },
  drawer: { overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, elevation: 12 },
  drawerTitle: { fontSize: 20, fontWeight: '800' },
  confirm: { borderWidth: 2, borderRadius: 12, padding: 14, marginBottom: 14 },
  orderId: { fontSize: 18, fontWeight: '800', marginVertical: 4, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 12, borderBottomWidth: 1 },
  lineImg: { width: 64, height: 64, borderRadius: 10, overflow: 'hidden' },
  lineTitle: { fontSize: 14, fontWeight: '600' },
  linePrice: { fontSize: 14, fontWeight: '700', marginLeft: 8 },
  summary: { padding: 16, borderTopWidth: 1 },
  applyBtn: { height: 40, borderWidth: 1.5, borderRadius: 10, paddingHorizontal: 16, marginLeft: 8, justifyContent: 'center' },
  sumRow: { marginTop: 8 },
  totalText: { fontSize: 18, fontWeight: '800' },
});
