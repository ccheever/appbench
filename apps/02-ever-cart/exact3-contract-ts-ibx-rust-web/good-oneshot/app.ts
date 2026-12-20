// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as `resource` calls from app.contract (unused exports are refused by exact-ts-build).

type Spec = { label: string; value: string };

type Product = {
  id: string;
  sku: string;
  title: string;
  brand: string;
  category: string;
  priceCents: number;
  rating: number;
  reviewCount: number;
  inStock: boolean;
  badge: string | null;
  summary: string;
  description: string;
  specs: Spec[];
  imageUrl: string;
  galleryUrls: string[];
  accentHex: string;
};

type ProductsPage = { total: number; offset: number; limit: number; hasMore: boolean; items: Product[] };

type StoreConfig = {
  taxRate: number;
  discountCode: string;
  discountPct: number;
  categories: string[];
};

type Maybe<T> = T | null | undefined;
type Pg = Maybe<ProductsPage>;

type CardVM = {
  id: string;
  title: string;
  brand: string;
  priceCents: number;
  priceLabel: string;
  stars: string;
  reviewLabel: string;
  badge: string;
  hasBadge: boolean;
  imageSrc: string;
};

type PageStatus = { shown: number; total: number; hasMore: boolean; empty: boolean; label: string };

type GalleryImage = { idx: number; url: string; thumbUrl: string; label: string };

type PdpVM = {
  priceLabel: string;
  stockLabel: string;
  stars: string;
  reviewLabel: string;
  gallery: GalleryImage[];
};

type CartLine = { id: string; title: string; brand: string; priceCents: number; qty: number };

type LineVM = { id: string; title: string; qty: number; unitLabel: string; lineLabel: string; thumb: string };

type CartSummary = {
  subtotalLabel: string;
  discountTitle: string;
  discountLabel: string;
  taxTitle: string;
  taxLabel: string;
  totalLabel: string;
  hasDiscount: boolean;
  promoValid: boolean;
  promoMessage: string;
};

type Chip = { label: string; value: string; testId: string; active: boolean };

function defaultCategories(): string[] {
  return ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"];
}

function money(cents: number): string {
  const rounded = Math.round(cents);
  const abs = Math.abs(rounded);
  const frac = abs % 100;
  let whole = String(Math.floor(abs / 100));
  let grouped = "";
  while (whole.length > 3) {
    grouped = "," + whole.slice(-3) + grouped;
    whole = whole.slice(0, -3);
  }
  return (rounded < 0 ? "-$" : "$") + whole + grouped + "." + (frac < 10 ? "0" : "") + String(frac);
}

function groupInt(n: number): string {
  return money(Math.round(n) * 100).slice(1, -3);
}

function starString(rating: number): string {
  const full = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(full) + "☆".repeat(5 - full) + " " + rating.toFixed(1);
}

function asset(base: string, id: string, name: string, size: number, nonce: string): string {
  return `${base}/assets/product/${id}/${name}.bmp?size=${size}&nonce=${nonce}`;
}

function isLoaded(pg: Pg): boolean {
  return !!pg && !!pg.items && typeof pg.limit === "number" && pg.limit > 0;
}

export function mergeCards(
  base: string,
  nonce: string,
  p0: Pg, p1: Pg, p2: Pg, p3: Pg, p4: Pg, p5: Pg, p6: Pg,
  p7: Pg, p8: Pg, p9: Pg, p10: Pg, p11: Pg, p12: Pg
): CardVM[] {
  const pages = [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11, p12];
  const seen = new Set<string>();
  const out: CardVM[] = [];
  for (const pg of pages) {
    if (!pg || !pg.items) continue;
    for (const p of pg.items) {
      if (!p || !p.id || seen.has(p.id)) continue;
      seen.add(p.id);
      const badge = p.badge ? p.badge : "";
      out.push({
        id: p.id,
        title: p.title,
        brand: p.brand,
        priceCents: p.priceCents,
        priceLabel: money(p.priceCents),
        stars: starString(p.rating),
        reviewLabel: "(" + groupInt(p.reviewCount) + ")",
        badge,
        hasBadge: badge !== "",
        imageSrc: asset(base, p.id, "main", 256, nonce),
      });
    }
  }
  return out;
}

export function pageStatus(
  pageCount: number,
  p0: Pg, p1: Pg, p2: Pg, p3: Pg, p4: Pg, p5: Pg, p6: Pg,
  p7: Pg, p8: Pg, p9: Pg, p10: Pg, p11: Pg, p12: Pg
): PageStatus {
  const pages = [p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, p10, p11, p12];
  const wanted = Math.min(Math.max(1, pageCount), 13);
  let shown = 0;
  let total = 0;
  let loaded = 0;
  let lastHasMore = false;
  let i = 0;
  for (const pg of pages) {
    if (i >= wanted) break;
    i += 1;
    if (!pg || !isLoaded(pg)) continue;
    loaded += 1;
    shown += pg.items.length;
    total = pg.total;
    lastHasMore = pg.hasMore;
  }
  const settled = loaded >= wanted;
  const hasMore = settled && lastHasMore && pageCount < 13;
  return {
    shown,
    total,
    hasMore,
    empty: settled && loaded > 0 && total === 0,
    label: loaded === 0 ? "Loading products…" : settled ? `Showing ${shown} of ${total}` : "Loading more…",
  };
}

export function chips(config: Maybe<StoreConfig>, active: string): Chip[] {
  const cats = config && config.categories && config.categories.length > 0 ? config.categories : defaultCategories();
  return cats.map((c) => ({ label: c, value: c, testId: `cat-chip-${c.toLowerCase()}`, active: c === active }));
}

export function pdpView(p: Maybe<Product>, id: string, base: string, nonce: string): PdpVM {
  const names = ["main", "angle-2", "angle-3"];
  const ready = !!p && !!p.id;
  const title = p && ready ? p.title : "Product";
  const gallery = id === ""
    ? []
    : names.map((name, idx) => ({
        idx,
        url: asset(base, id, name, 512, nonce),
        thumbUrl: asset(base, id, name, 256, nonce),
        label: `${title} view ${idx + 1}`,
      }));
  if (!p || !ready) {
    return { priceLabel: "", stockLabel: "", stars: "", reviewLabel: "", gallery };
  }
  return {
    priceLabel: money(p.priceCents),
    stockLabel: p.inStock ? "● In stock — ships today" : "● Out of stock",
    stars: starString(p.rating),
    reviewLabel: `${groupInt(p.reviewCount)} reviews`,
    gallery,
  };
}

export function cartLines(cart: CartLine[], base: string, nonce: string): LineVM[] {
  return cart.map((l) => ({
    id: l.id,
    title: l.title,
    qty: l.qty,
    unitLabel: money(l.priceCents),
    lineLabel: money(l.priceCents * l.qty),
    thumb: asset(base, l.id, "main", 256, nonce),
  }));
}

export function cartSummary(cart: CartLine[], promoCode: string, config: Maybe<StoreConfig>): CartSummary {
  const code = config && config.discountCode ? config.discountCode : "";
  const pct = config && config.discountPct ? config.discountPct : 0;
  const rate = config && config.taxRate ? config.taxRate : 0;
  let subtotal = 0;
  for (const l of cart) subtotal += l.priceCents * l.qty;
  const entered = promoCode.trim().toUpperCase();
  const valid = entered !== "" && code !== "" && entered === code.trim().toUpperCase();
  const discount = valid ? Math.round((subtotal * pct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * rate);
  const total = subtotal - discount + tax;
  const ratePct = Math.round(rate * 10000) / 100;
  return {
    subtotalLabel: money(subtotal),
    discountTitle: `Discount (${code} · ${pct}%)`,
    discountLabel: money(-discount),
    taxTitle: `Tax (${ratePct}%)`,
    taxLabel: money(tax),
    totalLabel: money(total),
    hasDiscount: valid && discount > 0,
    promoValid: valid,
    promoMessage: entered === "" ? "" : valid ? `${code} applied — ${pct}% off` : `"${entered}" is not a valid code`,
  };
}
