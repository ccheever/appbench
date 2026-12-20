import { useCallback, useEffect, useState } from "react";
import * as UI from "one/ui";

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
export default function ShopOne() {
  const [products, setProducts] = useState<ShopProduct[]>(INITIAL_ROWS);
  const [bagCount, setBagCount] = useState(0);
  const [lastAdded, setLastAdded] = useState("");

  useEffect(() => {
    fetch(`${BASE}/api/shop/catalog`)
      .then((r) => r.json())
      .then((d: any) => { if (Array.isArray(d?.rows)) setProducts(d.rows); })
      .catch(() => {});
  }, []);

  const itemKey = useCallback((p: ShopProduct) => p.id, []);
  const prefetchItem = useCallback((p: ShopProduct) => ({
    images: [p.heroImage, p.t1, p.t2, p.t3],
  }), []);

  const renderItem = useCallback((p: ShopProduct) => (
    <div style={{ width: "100%", paddingTop: 14, paddingBottom: 14, paddingLeft: 16, paddingRight: 16, backgroundColor: "#FFFFFF", borderBottom: "1px solid #E5E5EA", display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ position: "relative", borderRadius: 12, overflow: "hidden", backgroundColor: "#F0F0F4" }}>
        <img src={p.heroImage} style={{ width: "100%", height: 240, objectFit: "cover" }} />
        {(p.hasVideo || p.badge) ? (
          <div style={{ position: "absolute", left: 10, top: 10, padding: "4px 8px", borderRadius: 6, backgroundColor: "#111827D9" }}>
            <span style={{ fontSize: 11, fontWeight: "700", color: "#FFFFFF" }}>{p.hasVideo ? "▶ VIDEO" : p.badge}</span>
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", flexDirection: "row", gap: 6 }}>
        <img src={p.t1} style={{ flex: 1, height: 64, borderRadius: 8, objectFit: "cover", backgroundColor: "#F0F0F4" }} />
        <img src={p.t2} style={{ flex: 1, height: 64, borderRadius: 8, objectFit: "cover", backgroundColor: "#F0F0F4" }} />
        <img src={p.t3} style={{ flex: 1, height: 64, borderRadius: 8, objectFit: "cover", backgroundColor: "#F0F0F4" }} />
      </div>
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ fontSize: 12, fontWeight: "600", color: "#73737A" }}>{`${p.brand.toUpperCase()} · ${p.category}`}</span>
          <span style={{ fontSize: 16, fontWeight: "600", color: "#000000" }}>{p.title}</span>
          <div style={{ display: "flex", flexDirection: "row", gap: 10, alignItems: "center" }}>
            <span style={{ fontSize: 15, fontWeight: "700", color: "#000000" }}>
              {p.origPrice > p.price ? `$${p.price} (was $${p.origPrice})` : `$${p.price}`}
            </span>
            <span style={{ fontSize: 13, color: "#66666D" }}>{`★ ${p.rating} (${p.reviews})`}</span>
          </div>
        </div>
        <button
          onClick={() => { setBagCount((c) => c + 1); setLastAdded(p.id); }}
          style={{ width: 102, height: 36, borderRadius: 8, backgroundColor: "#111827", fontSize: 13, fontWeight: "600", color: "#FFFFFF" }}
        >
          {lastAdded === p.id ? "In Bag ✓" : "Add to Bag"}
        </button>
      </div>
    </div>
  ), [lastAdded]);

  return (
    <main style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", backgroundColor: "#FFFFFF" }}>
      <header style={{ height: 44, paddingLeft: 16, paddingRight: 16, display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid #E5E5EA" }}>
        <span style={{ fontSize: 17, fontWeight: "600", color: "#000000" }}>Shop Choppy-LTE (One)</span>
        <span style={{ fontSize: 13, color: "#8E8E93" }}>{`Bag: ${bagCount}`}</span>
      </header>
      <UI.VirtualList
        items={products}
        itemKey={itemKey}
        estimatedRowHeight={412}
        overscan={4}
        prefetchItem={prefetchItem}
        renderItem={renderItem}
        style={{ flex: 1, minHeight: 0, width: "100%", backgroundColor: "#FFFFFF" }}
      />
    </main>
  );
}
