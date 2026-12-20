import React, { useMemo, useRef, useState } from "react";
import { View, Text, Image, List, createListDataSource, TapGestureRecognizer, useSafeAreaInsets } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";

const BASE = "http://[fdc8:e475:1fc5::2]:8891";

type ShopProduct = {
  id: string; index: number; brand: string; title: string; category: string;
  price: number; origPrice: number; rating: string; reviews: number; badge: string;
  heroImage: string; t1: string; t2: string; t3: string; hasVideo: boolean; videoUrl: string;
};

const BRANDS = ["Aether","Nordic","Kanso","Veloce","Solis","Marrow","Tactile","Lumen","Strata","Cinder","Atelier","Kestrel"];
const ADJS = ["Merino","Anodized","Selvedge","Waxed","Brushed","Recycled","Quilted","Featherweight","Thermal","Modular","Waterproof","Hand-Stitched"];
const NOUNS = ["Weekender Pack","Running Jacket","Desk Lamp","Espresso Kettle","Trail Boot","Cashmere Crew","Carbon Tripod","Ceramic Mug Set","Field Watch","Travel Duffel","Noise-Cancelling Headphones","Titanium Bottle","Linen Overshirt","Chef Knife"];
const CATS = ["Apparel","Gear","Home","Audio","Footwear","Accessories"];
const BADGES = ["","","","FLASH","NEW","TOP RATED","LIMITED"];

function genCatalog(baseUrl: string): ShopProduct[] {
  let s = 49975;
  const next = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const pad2 = (n: number) => String(Math.floor(n)).padStart(2, "0");
  const out: ShopProduct[] = [];
  for (let i = 0; i < 500; i++) {
    const brand = BRANDS[Math.floor(next() * BRANDS.length)];
    const adj = ADJS[Math.floor(next() * ADJS.length)];
    const noun = NOUNS[Math.floor(next() * NOUNS.length)];
    const category = CATS[Math.floor(next() * CATS.length)];
    const price = 24 + Math.floor(next() * 340);
    const disc = next() < 0.45 ? 15 + Math.floor(next() * 90) : 0;
    const rating = (4.1 + next() * 0.9).toFixed(1);
    const reviews = 18 + Math.floor(next() * 1400);
    const badge = BADGES[Math.floor(next() * BADGES.length)];
    const hasVideo = i % 10 === 0;
    out.push({
      id: `p${i}`, index: i, brand, title: `${adj} ${noun}`, category, price, origPrice: price + disc,
      rating, reviews, badge,
      heroImage: `${baseUrl}/shop-media/photo-${pad2(i % 40)}.jpg?p=p${i}`,
      t1: `${baseUrl}/shop-media/small-${pad2((i*3)%48)}.jpg?p=p${i}-0`,
      t2: `${baseUrl}/shop-media/small-${pad2((i*3+1)%48)}.jpg?p=p${i}-1`,
      t3: `${baseUrl}/shop-media/small-${pad2((i*3+2)%48)}.jpg?p=p${i}-2`,
      hasVideo,
      videoUrl: hasVideo ? `${baseUrl}/shop-media/clip-${pad2((i/10)%4)}.mp4?p=p${i}` : "",
    });
  }
  return out;
}

const INITIAL_ROWS = genCatalog(BASE);
const loaderCache = new Map<string, ImageLoader>();
function getUrlLoader(url: string): ImageLoader {
  let loader = loaderCache.get(url);
  if (!loader) {
    loader = new ImageLoader(async () => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.arrayBuffer();
    }, { allowCaching: true, decodeOnLoad: true });
    loaderCache.set(url, loader);
  }
  return loader;
}

function BagButton({ added, onPress }: { added: boolean; onPress: () => void }) {
  const ref = useRef(onPress);
  ref.current = onPress;
  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = () => ref.current();
    return [tap];
  }, []);
  return (
    <View
      gestureRecognizers={gestures}
      layout={{ width: 102, height: 36, alignItems: "center", justifyContent: "center" }}
      style={{ cornerRadius: 8, background: "#111827" }}
    >
      <Text fontSize={13} fontWeight="semibold" color="#FFFFFF">
        {added ? "In Bag ✓" : "Add to Bag"}
      </Text>
    </View>
  );
}

export function App() {
  const insets = useSafeAreaInsets();
  const [bagCount, setBagCount] = useState(0);
  const [lastAdded, setLastAdded] = useState("");
  const dataSource = useMemo(() => {
    const ds = createListDataSource<{ product: ShopProduct }>();
    ds.replaceData(
      INITIAL_ROWS.map((p) => ({ key: p.id, type: "product" as const, data: p })),
      false,
    );
    return ds;
  }, []);

  const renderers = useMemo(() => ({
    product: ({ item }: { item: { readonly data: ShopProduct } }) => {
      const p = item.data;
      return (
      <View layout={{ paddingTop: 14, paddingBottom: 14, paddingLeft: 16, paddingRight: 16, flexDirection: "column", gap: 8 }} style={{ background: "#FFFFFF" }}>
        <View layout={{ position: "relative", overflow: "hidden" }} style={{ cornerRadius: 12, background: "#F0F0F4" }}>
          <Image image={getUrlLoader(p.heroImage)} resizeMode="cover" layout={{ width: "100%", height: 240 }} />
          {(p.hasVideo || p.badge) ? (
            <View layout={{ position: "absolute", left: 10, top: 10, paddingTop: 4, paddingBottom: 4, paddingLeft: 8, paddingRight: 8 }} style={{ cornerRadius: 6, background: "#111827D9" }}>
              <Text fontSize={11} fontWeight="bold" color="#FFFFFF">{p.hasVideo ? "▶ VIDEO" : p.badge}</Text>
            </View>
          ) : null}
        </View>
        <View layout={{ flexDirection: "row", gap: 6 }}>
          <Image image={getUrlLoader(p.t1)} resizeMode="cover" layout={{ flex: 1, height: 64 }} style={{ cornerRadius: 8, background: "#F0F0F4" }} />
          <Image image={getUrlLoader(p.t2)} resizeMode="cover" layout={{ flex: 1, height: 64 }} style={{ cornerRadius: 8, background: "#F0F0F4" }} />
          <Image image={getUrlLoader(p.t3)} resizeMode="cover" layout={{ flex: 1, height: 64 }} style={{ cornerRadius: 8, background: "#F0F0F4" }} />
        </View>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View layout={{ flex: 1, flexDirection: "column", gap: 2 }}>
            <Text fontSize={12} fontWeight="semibold" color="#73737A" numberOfLines={1}>{`${p.brand.toUpperCase()} · ${p.category}`}</Text>
            <Text fontSize={16} fontWeight="semibold" color="#000000" numberOfLines={1}>{p.title}</Text>
            <View layout={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
              <Text fontSize={15} fontWeight="bold" color="#000000">
                {p.origPrice > p.price ? `$${p.price} (was $${p.origPrice})` : `$${p.price}`}
              </Text>
              <Text fontSize={13} color="#66666D">{`★ ${p.rating} (${p.reviews})`}</Text>
            </View>
          </View>
          <BagButton added={lastAdded === p.id} onPress={() => { setBagCount((c) => c + 1); setLastAdded(p.id); }} />
        </View>
        <View layout={{ height: 1, marginTop: 4 }} style={{ background: "#E5E5EA" }} />
      </View>
      );
    },
  }), [lastAdded]);

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, flexDirection: "column" }} style={{ background: "#FFFFFF" }}>
      <View layout={{ height: 44, paddingLeft: 16, paddingRight: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }} style={{ background: "#FFFFFF" }}>
        <Text fontSize={17} fontWeight="semibold" color="#000000">Shop Choppy-LTE (NitroUI)</Text>
        <Text fontSize={13} color="#8E8E93">{`Bag: ${bagCount}`}</Text>
      </View>
      <List dataSource={dataSource} renderers={renderers} estimatedItemSize={412} layout={{ flex: 1, width: "100%" }} style={{ background: "#FFFFFF" }} />
    </View>
  );
}
export default App;
