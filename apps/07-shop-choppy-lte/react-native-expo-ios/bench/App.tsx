import React, { useCallback, useEffect, useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { LegendList } from "@legendapp/list/react-native";
import { Image } from "expo-image";

const BASE = "http://[fdc8:e475:1fc5::2]:8891";

type ShopProduct = {
  id: string; index: number; brand: string; title: string; category: string;
  price: number; origPrice: number; rating: string; reviews: number; badge: string;
  heroImage: string; t1: string; t2: string; t3: string; hasVideo: boolean; videoUrl: string;
};

export default function App() {
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [bagCount, setBagCount] = useState(0);
  const [lastAdded, setLastAdded] = useState("");

  useEffect(() => {
    fetch(`${BASE}/api/shop/catalog`)
      .then((r) => r.json())
      .then((d: any) => { if (Array.isArray(d?.rows)) setProducts(d.rows); })
      .catch(() => {});
  }, []);

  const renderItem = useCallback(({ item: p }: { item: ShopProduct }) => (
    <View style={styles.row} testID={p.index === 0 ? "product-p0" : undefined}>
      <View style={styles.heroWrap}>
        <Image source={{ uri: p.heroImage }} style={styles.hero} contentFit="cover" />
        {(p.hasVideo || p.badge) ? (
          <View style={styles.badge}><Text style={styles.badgeTxt}>{p.hasVideo ? "▶ VIDEO" : p.badge}</Text></View>
        ) : null}
      </View>
      <View style={styles.thumbs}>
        <Image source={{ uri: p.t1 }} style={styles.thumb} contentFit="cover" />
        <Image source={{ uri: p.t2 }} style={styles.thumb} contentFit="cover" />
        <Image source={{ uri: p.t3 }} style={styles.thumb} contentFit="cover" />
      </View>
      <View style={styles.metaRow}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.brand} numberOfLines={1}>{`${p.brand.toUpperCase()} · ${p.category}`}</Text>
          <Text style={styles.title} numberOfLines={1}>{p.title}</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Text style={styles.price}>{p.origPrice > p.price ? `$${p.price} (was $${p.origPrice})` : `$${p.price}`}</Text>
            <Text style={styles.rating}>{`★ ${p.rating} (${p.reviews})`}</Text>
          </View>
        </View>
        <Pressable onPress={() => { setBagCount((c) => c + 1); setLastAdded(p.id); }} style={styles.btn}>
          <Text style={styles.btnTxt}>{lastAdded === p.id ? "In Bag ✓" : "Add to Bag"}</Text>
        </Pressable>
      </View>
    </View>
  ), [lastAdded]);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.hdrTitle}>Shop Choppy-LTE (Expo)</Text>
        <Text style={styles.hdrBag}>{`Bag: ${bagCount}`}</Text>
      </View>
      <LegendList
        testID="shop-feed"
        data={products}
        keyExtractor={(p) => p.id}
        renderItem={renderItem}
        estimatedItemSize={412}
        recycleItems
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  header: { height: 44, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 0.5, borderBottomColor: "#E5E5EA" },
  hdrTitle: { fontSize: 17, fontWeight: "600", color: "#000000" },
  hdrBag: { fontSize: 13, color: "#8E8E93" },
  row: { paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 0.5, borderBottomColor: "#E5E5EA", backgroundColor: "#FFFFFF", gap: 8 },
  heroWrap: { position: "relative", borderRadius: 12, overflow: "hidden", backgroundColor: "#F0F0F4" },
  hero: { width: "100%", height: 240 },
  badge: { position: "absolute", left: 10, top: 10, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 6, backgroundColor: "#111827D9" },
  badgeTxt: { fontSize: 11, fontWeight: "700", color: "#FFFFFF" },
  thumbs: { flexDirection: "row", gap: 6 },
  thumb: { flex: 1, height: 64, borderRadius: 8, backgroundColor: "#F0F0F4" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  brand: { fontSize: 12, fontWeight: "600", color: "#73737A" },
  title: { fontSize: 16, fontWeight: "600", color: "#000000" },
  price: { fontSize: 15, fontWeight: "700", color: "#000000" },
  rating: { fontSize: 13, color: "#66666D" },
  btn: { width: 102, height: 36, borderRadius: 8, backgroundColor: "#111827", alignItems: "center", justifyContent: "center" },
  btnTxt: { fontSize: 13, fontWeight: "600", color: "#FFFFFF" },
});
