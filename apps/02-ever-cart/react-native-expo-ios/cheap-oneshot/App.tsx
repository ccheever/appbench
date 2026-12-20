import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

function getParams() {
  let base = 'http://127.0.0.1:4747';
  let nonce = 'dev-local';
  try {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const b = sp.get('fixtureBaseUrl') || sp.get('baseUrl');
      if (b) base = b;
      const n = sp.get('runNonce') || sp.get('nonce');
      if (n) nonce = n;
      const w = (window as any).__APPBENCH_FIXTURE_BASE_URL__;
      if (!b && w) base = w;
      const wn = (window as any).__APPBENCH_RUN_NONCE__;
      if (!n && wn) nonce = wn;
    }
  } catch {}
  return { base: base.replace(/\/$/, ''), nonce };
}
const { base: BASE, nonce: NONCE } = getParams();

async function api(path: string, opts: any = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { 'X-AppBench-Run-Nonce': NONCE, 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error('api ' + path + ' ' + res.status);
  return res.json();
}
const img = (id: string, file = 'main.bmp', size = 256) =>
  `${BASE}/assets/product/${id}/${file}?size=${size}&nonce=${encodeURIComponent(NONCE)}`;
const fmt = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SORTS = ['Featured', 'Price: Low→High', 'Price: High→Low', 'Rating'];
const sortParam = (s: string) => (s === 'Price: Low→High' ? 'price_asc' : s === 'Price: High→Low' ? 'price_desc' : s === 'Rating' ? 'rating' : 'featured');

export default function App() {
  const [config, setConfig] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('Featured');
  const [sortOpen, setSortOpen] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [galIdx, setGalIdx] = useState(0);
  const [pdpQty, setPdpQty] = useState(1);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartMap, setCartMap] = useState<Record<string, any>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [promo, setPromo] = useState('');
  const [promoApplied, setPromoApplied] = useState(false);
  const [promoMsg, setPromoMsg] = useState('');
  const [order, setOrder] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const listRef = useRef<FlatList>(null);
  const debounce = useRef<any>(null);

  const loadPage = useCallback(async (offset: number, cat: string, q: string, s: string, append: boolean) => {
    if (offset === 0) setLoading(true); else setLoadingMore(true);
    try {
      const p = new URLSearchParams({ offset: String(offset), limit: '40', category: cat, q, sort: sortParam(s) });
      const d = await api(`/api/v1/evercart/products?${p.toString()}`);
      setTotal(d.total);
      setHasMore(!!d.hasMore);
      setItems(prev => (append ? [...prev, ...(d.items || [])] : (d.items || [])));
    } catch {} finally { setLoading(false); setLoadingMore(false); }
  }, []);

  useEffect(() => { api('/api/v1/evercart/config').then(setConfig).catch(() => {}); }, []);
  useEffect(() => { loadPage(0, category, query, sort, false); }, [category, sort, loadPage]);
  useEffect(() => {
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => loadPage(0, category, query, sort, false), 350);
    return () => clearTimeout(debounce.current);
  }, [query]);

  const openPdp = (p: any) => {
    setSelId(p.id); setDetail(p); setGalIdx(0); setPdpQty(1);
    api(`/api/v1/evercart/products/${p.id}`).then(setDetail).catch(() => {});
  };

  const addToCart = (p: any, qty = 1) => {
    setCart(prev => ({ ...prev, [p.id]: (prev[p.id] || 0) + qty }));
    setCartMap(prev => ({ ...prev, [p.id]: p }));
  };
  const cartCount = useMemo(() => Object.values(cart).reduce((a, b) => a + b, 0), [cart]);
  const cartLines = Object.entries(cart);

  const subtotal = cartLines.reduce((a, [id, q]) => a + (cartMap[id]?.priceCents || 0) * q, 0);
  const discPct = promoApplied && config ? config.discountPct : 0;
  const discount = Math.round(subtotal * discPct / 100);
  const tax = Math.round((subtotal - discount) * (config?.taxRate || 0));
  const grand = subtotal - discount + tax;

  const applyPromo = () => {
    if (config && promo.trim().toUpperCase() === String(config.discountCode).toUpperCase()) {
      setPromoApplied(true); setPromoMsg(`Applied ${config.discountCode} (-${config.discountPct}%)`);
    } else { setPromoApplied(false); setPromoMsg('Invalid code'); }
  };
  const checkout = async () => {
    setChecking(true);
    try {
      const r = await api('/api/v1/evercart/checkout', {
        method: 'POST',
        body: JSON.stringify({ items: cartLines.map(([productId, quantity]) => ({ productId, quantity })), promoCode: promoApplied ? promo.trim().toUpperCase() : '' }),
      });
      setOrder(r);
    } catch {} finally { setChecking(false); }
  };

  const cats: string[] = config?.categories || ['All', 'Audio', 'Keyboards', 'Displays', 'Lighting', 'Travel', 'Wearables'];
  const galFiles = ['main.bmp', 'angle-2.bmp', 'angle-3.bmp'];

  const renderCard = ({ item }: any) => (
    <Pressable testID={`product-card-${item.id}`} onPress={() => openPdp(item)} style={s.card}>
      <View style={s.imgWrap}>
        <Image source={{ uri: img(item.id, 'main.bmp', 256) }} style={s.cardImg} resizeMode="cover" />
        {!!item.badge && <View style={s.badge}><Text style={s.badgeT}>{item.badge}</Text></View>}
      </View>
      <Text style={s.brand} numberOfLines={1}>{item.brand}</Text>
      <Text style={s.title} numberOfLines={2}>{item.title}</Text>
      <Text style={s.price}>{fmt(item.priceCents)}</Text>
      <Text style={s.rate}>★ {item.rating} ({item.reviewCount})</Text>
      <Pressable testID={`btn-quick-add-${item.id}`} onPress={() => addToCart(item, 1)} style={s.addBtn}>
        <Text style={s.addT}>Add</Text>
      </Pressable>
    </Pressable>
  );

  return (
    <SafeAreaView style={s.root}>
      <View testID="screen-storefront" style={s.flex}>
        <View style={s.topbar}>
          <Text style={s.logo}>EverCart</Text>
          <TextInput testID="input-search" value={query} onChangeText={setQuery} placeholder="Search products…" placeholderTextColor="#999" style={s.search} />
          <Pressable testID="select-sort" onPress={() => setSortOpen(v => !v)} style={s.sortBtn}>
            <Text style={s.sortT} numberOfLines={1}>{sort} ▾</Text>
          </Pressable>
          <Pressable testID="btn-open-cart" onPress={() => { setCartOpen(true); setOrder(null); }} style={s.cartBtn}>
            <Text style={s.cartI}>🛒</Text>
            <View testID="cart-badge" style={s.badgeCount}><Text style={s.badgeCountT}>{cartCount}</Text></View>
          </Pressable>
        </View>
        {sortOpen && (
          <View style={s.sortMenu}>
            {SORTS.map(o => (
              <Pressable key={o} onPress={() => { setSort(o); setSortOpen(false); }} style={s.sortOpt}>
                <Text style={[s.sortOptT, sort === o && s.sortOptSel]}>{o}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {config?.heroBanner && (
          <View testID="hero-banner" style={s.hero}>
            <View style={s.heroTxt}>
              <Text style={s.heroTitle}>{config.heroBanner.title}</Text>
              <Text style={s.heroSub} numberOfLines={2}>{config.heroBanner.subtitle}</Text>
            </View>
            <Image source={{ uri: `${BASE}${config.heroBanner.imageUrl}?size=512&nonce=${encodeURIComponent(NONCE)}` }} style={s.heroImg} resizeMode="cover" />
          </View>
        )}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chips} contentContainerStyle={s.chipsC}>
          {cats.map(c => (
            <Pressable key={c} testID={`cat-chip-${c.toLowerCase()}`} onPress={() => { setCategory(c); listRef.current?.scrollToOffset({ offset: 0, animated: false }); }} style={[s.chip, category === c && s.chipSel]}>
              <Text style={[s.chipT, category === c && s.chipTSel]}>{c}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <View testID="product-grid" style={s.flex}>
          {loading && items.length === 0 ? (
            <ActivityIndicator style={{ marginTop: 40 }} size="large" />
          ) : (
            <FlatList
              ref={listRef}
              data={items}
              keyExtractor={it => it.id}
              numColumns={2}
              renderItem={renderCard}
              columnWrapperStyle={s.row}
              contentContainerStyle={s.grid}
              onEndReached={() => { if (hasMore && !loadingMore && !loading) loadPage(items.length, category, query, sort, true); }}
              onEndReachedThreshold={0.5}
              ListFooterComponent={loadingMore ? <ActivityIndicator style={{ padding: 20 }} /> : hasMore ? <Text style={s.more}>Scroll for more ({items.length}/{total})</Text> : <Text style={s.more}>— {total} items —</Text>}
              removeClippedSubviews
              initialNumToRender={12}
              maxToRenderPerBatch={12}
              windowSize={7}
            />
          )}
        </View>
      </View>

      {selId && (
        <View testID="screen-pdp" style={s.overlay}>
          <ScrollView style={s.pdp} contentContainerStyle={{ paddingBottom: 40 }}>
            <Pressable testID="btn-pdp-back" onPress={() => setSelId(null)} style={s.backBtn}><Text style={s.backT}>← Back</Text></Pressable>
            {detail && (
              <>
                <Image source={{ uri: img(detail.id, galFiles[galIdx], 512) }} style={s.pdpImg} resizeMode="cover" />
                <View style={s.thumbs}>
                  {galFiles.map((f, i) => (
                    <Pressable key={f} testID={`pdp-thumb-${i}`} onPress={() => setGalIdx(i)} style={[s.thumb, galIdx === i && s.thumbSel]}>
                      <Image source={{ uri: img(detail.id, f, 256) }} style={s.thumbImg} resizeMode="cover" />
                    </Pressable>
                  ))}
                </View>
                <Text style={s.pdpTitle}>{detail.title}</Text>
                <Text style={s.pdpSku}>{detail.sku} · {detail.brand} · {detail.category}</Text>
                <Text style={s.pdpPrice}>{fmt(detail.priceCents)}</Text>
                <Text style={[s.stock, { color: detail.inStock ? '#15803d' : '#b91c1c' }]}>{detail.inStock ? '● In Stock' : '○ Out of Stock'}</Text>
                <Text style={s.pdpDesc}>{detail.description || detail.summary}</Text>
                {(detail.specs || []).map((sp: any, i: number) => (
                  <View key={i} style={s.specRow}><Text style={s.specL}>{sp.label}</Text><Text style={s.specV}>{sp.value}</Text></View>
                ))}
                <View style={s.qtyRow}>
                  <Pressable testID="pdp-qty-dec" onPress={() => setPdpQty(q => Math.max(1, q - 1))} style={s.qtyBtn}><Text style={s.qtyT}>−</Text></Pressable>
                  <Text testID="pdp-qty-value" style={s.qtyV}>{pdpQty}</Text>
                  <Pressable testID="pdp-qty-inc" onPress={() => setPdpQty(q => q + 1)} style={s.qtyBtn}><Text style={s.qtyT}>+</Text></Pressable>
                  <Pressable testID="btn-pdp-add-cart" onPress={() => { addToCart(detail, pdpQty); }} style={s.pdpAdd}>
                    <Text style={s.pdpAddT}>Add to Cart</Text>
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>
        </View>
      )}

      {cartOpen && (
        <View testID="drawer-cart" style={s.overlay}>
          <View style={s.sheet}>
            <View style={s.sheetHead}>
              <Text style={s.sheetTitle}>Cart ({cartCount})</Text>
              <Pressable onPress={() => setCartOpen(false)} style={s.closeBtn}><Text style={s.closeT}>✕</Text></Pressable>
            </View>
            <ScrollView style={s.flex}>
              {cartLines.length === 0 && <Text style={s.empty}>Your cart is empty.</Text>}
              {cartLines.map(([id, q]) => {
                const p = cartMap[id]; if (!p) return null;
                return (
                  <View key={id} style={s.line}>
                    <Image source={{ uri: img(id, 'main.bmp', 256) }} style={s.lineImg} resizeMode="cover" />
                    <View style={s.lineMid}>
                      <Text numberOfLines={2} style={s.lineT}>{p.title}</Text>
                      <Text style={s.lineP}>{fmt(p.priceCents)} each</Text>
                      <View style={s.lineQty}>
                        <Pressable onPress={() => setCart(prev => ({ ...prev, [id]: Math.max(1, prev[id] - 1) }))} style={s.miniBtn}><Text>−</Text></Pressable>
                        <Text style={s.miniV}>{q}</Text>
                        <Pressable onPress={() => setCart(prev => ({ ...prev, [id]: prev[id] + 1 }))} style={s.miniBtn}><Text>+</Text></Pressable>
                        <Pressable onPress={() => setCart(prev => { const n = { ...prev }; delete n[id]; return n; })} style={s.rmBtn}><Text style={s.rmT}>Remove</Text></Pressable>
                      </View>
                    </View>
                    <Text style={s.lineTot}>{fmt(p.priceCents * q)}</Text>
                  </View>
                );
              })}
            </ScrollView>
            <View style={s.promoRow}>
              <TextInput testID="input-promo" value={promo} onChangeText={setPromo} placeholder={`Promo (${config?.discountCode || 'WINTER15'})`} autoCapitalize="characters" style={s.promoIn} />
              <Pressable testID="btn-apply-promo" onPress={applyPromo} style={s.promoBtn}><Text style={s.promoBtnT}>Apply</Text></Pressable>
            </View>
            {!!promoMsg && <Text style={s.promoMsg}>{promoMsg}</Text>}
            <Text style={s.totLine}>Subtotal: {fmt(subtotal)}</Text>
            {promoApplied && <Text style={s.totLine}>Discount: −{fmt(discount)}</Text>}
            <Text style={s.totLine}>Tax ({((config?.taxRate || 0) * 100).toFixed(2)}%): {fmt(tax)}</Text>
            <Text testID="cart-total" style={s.grand}>Total: {fmt(grand)}</Text>
            <Pressable testID="btn-checkout" onPress={checkout} style={s.checkout} disabled={checking || cartLines.length === 0}>
              <Text style={s.checkoutT}>{checking ? 'Placing order…' : 'Checkout'}</Text>
            </Pressable>
            {!!order?.orderId && <Text testID="order-confirmation-id" style={s.orderId}>{order.orderId}</Text>}
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f6f7f9' },
  flex: { flex: 1 },
  topbar: { flexDirection: 'row', alignItems: 'center', padding: 10, gap: 8, backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e5e7eb' },
  logo: { fontSize: 20, fontWeight: '800', color: '#111827' },
  search: { flex: 1, backgroundColor: '#f1f5f9', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14 },
  sortBtn: { backgroundColor: '#eef2ff', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 8, maxWidth: 130 },
  sortT: { fontSize: 12, fontWeight: '600', color: '#3730a3' },
  sortMenu: { backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e5e7eb', padding: 6 },
  sortOpt: { padding: 8 },
  sortOptT: { fontSize: 14 },
  sortOptSel: { fontWeight: '700', color: '#4f46e5' },
  cartBtn: { padding: 6, position: 'relative' },
  cartI: { fontSize: 22 },
  badgeCount: { position: 'absolute', top: -2, right: -2, backgroundColor: '#ef4444', borderRadius: 10, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center' },
  badgeCountT: { color: '#fff', fontSize: 11, fontWeight: '700' },
  hero: { flexDirection: 'row', backgroundColor: '#1e293b', margin: 10, borderRadius: 12, overflow: 'hidden', minHeight: 110 },
  heroTxt: { flex: 1, padding: 14, justifyContent: 'center' },
  heroTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  heroSub: { color: '#cbd5e1', fontSize: 13, marginTop: 4 },
  heroImg: { width: 130, height: 110 },
  chips: { maxHeight: 44, backgroundColor: '#fff' },
  chipsC: { paddingHorizontal: 10, paddingVertical: 8, gap: 8, alignItems: 'center' },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: '#f1f5f9', marginRight: 8 },
  chipSel: { backgroundColor: '#111827' },
  chipT: { fontSize: 13, fontWeight: '600', color: '#334155' },
  chipTSel: { color: '#fff' },
  grid: { padding: 8, paddingBottom: 40 },
  row: { justifyContent: 'space-between' },
  card: { flex: 1, backgroundColor: '#fff', borderRadius: 10, margin: 4, padding: 8, maxWidth: '49%' },
  imgWrap: { position: 'relative', backgroundColor: '#eef2f7', borderRadius: 8, overflow: 'hidden' },
  cardImg: { width: '100%', aspectRatio: 1, backgroundColor: '#eef2f7' },
  badge: { position: 'absolute', top: 6, left: 6, backgroundColor: '#4f46e5', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  badgeT: { color: '#fff', fontSize: 10, fontWeight: '700' },
  brand: { fontSize: 11, color: '#64748b', marginTop: 6, fontWeight: '600' },
  title: { fontSize: 13, fontWeight: '600', color: '#111827', minHeight: 34 },
  price: { fontSize: 15, fontWeight: '800', marginTop: 2 },
  rate: { fontSize: 12, color: '#92400e', marginTop: 2 },
  addBtn: { backgroundColor: '#111827', borderRadius: 8, marginTop: 6, paddingVertical: 7, alignItems: 'center' },
  addT: { color: '#fff', fontWeight: '700', fontSize: 13 },
  more: { textAlign: 'center', color: '#64748b', padding: 16, fontSize: 12 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  pdp: { flex: 1, backgroundColor: '#fff', marginTop: 40, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 14 },
  backBtn: { paddingVertical: 8, alignSelf: 'flex-start' },
  backT: { fontSize: 15, fontWeight: '700', color: '#4f46e5' },
  pdpImg: { width: '100%', aspectRatio: 1, borderRadius: 12, backgroundColor: '#eef2f7' },
  thumbs: { flexDirection: 'row', gap: 8, marginTop: 8 },
  thumb: { borderWidth: 2, borderColor: 'transparent', borderRadius: 8, overflow: 'hidden' },
  thumbSel: { borderColor: '#4f46e5' },
  thumbImg: { width: 64, height: 64, backgroundColor: '#eef2f7' },
  pdpTitle: { fontSize: 19, fontWeight: '800', marginTop: 10 },
  pdpSku: { fontSize: 12, color: '#64748b', marginTop: 2 },
  pdpPrice: { fontSize: 22, fontWeight: '800', marginTop: 6 },
  stock: { fontSize: 13, fontWeight: '700', marginTop: 4 },
  pdpDesc: { fontSize: 14, color: '#334155', marginTop: 8, lineHeight: 20 },
  specRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  specL: { fontSize: 13, color: '#64748b' },
  specV: { fontSize: 13, fontWeight: '600' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  qtyBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  qtyT: { fontSize: 18, fontWeight: '700' },
  qtyV: { fontSize: 16, fontWeight: '700', minWidth: 24, textAlign: 'center' },
  pdpAdd: { flex: 1, backgroundColor: '#4f46e5', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  pdpAddT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  sheet: { flex: 1, backgroundColor: '#fff', marginTop: 60, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 14 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '800' },
  closeBtn: { padding: 8 },
  closeT: { fontSize: 16, fontWeight: '700' },
  empty: { textAlign: 'center', color: '#64748b', marginTop: 30 },
  line: { flexDirection: 'row', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  lineImg: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#eef2f7' },
  lineMid: { flex: 1 },
  lineT: { fontSize: 13, fontWeight: '600' },
  lineP: { fontSize: 12, color: '#64748b' },
  lineQty: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  miniBtn: { backgroundColor: '#f1f5f9', borderRadius: 6, width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  miniV: { fontWeight: '700' },
  rmBtn: { marginLeft: 6 },
  rmT: { color: '#ef4444', fontSize: 12, fontWeight: '600' },
  lineTot: { fontWeight: '800', fontSize: 13 },
  promoRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  promoIn: { flex: 1, borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 9 },
  promoBtn: { backgroundColor: '#111827', borderRadius: 8, paddingHorizontal: 16, justifyContent: 'center' },
  promoBtnT: { color: '#fff', fontWeight: '700' },
  promoMsg: { fontSize: 12, marginTop: 4, color: '#15803d' },
  totLine: { fontSize: 13, marginTop: 4, color: '#334155' },
  grand: { fontSize: 17, fontWeight: '800', marginTop: 6 },
  checkout: { backgroundColor: '#4f46e5', borderRadius: 10, paddingVertical: 13, alignItems: 'center', marginTop: 10 },
  checkoutT: { color: '#fff', fontWeight: '800', fontSize: 15 },
  orderId: { textAlign: 'center', fontWeight: '800', color: '#15803d', marginTop: 10, fontSize: 15 },
});
