/**
 * Deterministic PRNG + catalog/status/asset generators for AppBench fixture-server.
 * Every response is strictly a pure function of the Season seed + route parameters,
 * ensuring identical wire payloads and visual fixtures across all frameworks.
 */

export interface SeasonFixtureConfig {
  seasonId: string;
  catalogSeed: string;
  fixedClockIso: string;
  everCart: {
    productCount: number;
    currency: string;
    taxRate: number;
    featuredCategory: string;
    discountCode: string;
    discountPct: number;
  };
  pocketLaunch: {
    defaultTab: string;
    initialTheme: "light" | "dark";
    statusItemsCount: number;
  };
}

export interface ProductItem {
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
  specs: Array<{ label: string; value: string }>;
  imageUrl: string;
  galleryUrls: string[];
  accentHex: string;
}

export interface StatusItem {
  id: string;
  service: string;
  region: string;
  state: "operational" | "degraded" | "maintenance";
  latencyMs: number;
  uptimePct: number;
  updatedAt: string;
}

/** Deterministic FNV-1a 32-bit hash -> unsigned uint32 seed */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG */
export function createRng(seedStr: string): () => number {
  let state = hashString(seedStr);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CATEGORIES = ["Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"] as const;
const BRANDS = ["Kestrel", "Vektor", "Solis", "NordicLab", "Marrow", "Tactil", "Onda", "Boreal"] as const;
const ADJECTIVES = ["Studio", "Field", "Compact", "Pro", "Reference", "Air", "Core", "Precision"] as const;
const NOUNS: Record<(typeof CATEGORIES)[number], readonly string[]> = {
  Audio: ["Monitors", "DAC", "Headphones", "Earbuds", "Microphone", "Preamp"],
  Keyboards: ["65% Mechanical", "Split Ergo", "Low-Profile Deck", "Macro Pad", "Aluminum TKL"],
  Displays: ["5K Reference Panel", "Portable OLED", "Color Calibrator", "Monitor Arm", "Desk Bar"],
  Lighting: ["Key Light", "Desk Lamp", "Bias Strip", "Diffuser Panel", "Task Spot"],
  Travel: ["Tech Pouch", "40L Pack", "GaN Charger", "Hard Case", "Cable Roll"],
  Wearables: ["Field Watch", "Titanium Band", "Biometric Ring", "GPS Tracker", "Audio Glasses"],
};
const PALETTE = [
  "#2563EB",
  "#0F766E",
  "#B45309",
  "#7C3AED",
  "#BE123C",
  "#0369A1",
  "#15803D",
  "#4338CA",
] as const;

export function generateEverCartCatalog(cfg: SeasonFixtureConfig): ProductItem[] {
  const rng = createRng(`${cfg.catalogSeed}:evercart`);
  const items: ProductItem[] = [];
  const count = cfg.everCart.productCount;

  for (let i = 0; i < count; i++) {
    const idx = i + 1;
    const category = CATEGORIES[i % CATEGORIES.length]!;
    const brand = BRANDS[Math.floor(rng() * BRANDS.length)]!;
    const adj = ADJECTIVES[Math.floor(rng() * ADJECTIVES.length)]!;
    const nounList = NOUNS[category];
    const noun = nounList[Math.floor(rng() * nounList.length)]!;
    const priceDollars = 19 + Math.floor(rng() * 580);
    const priceCents = priceDollars * 100 + 99;
    const rating = Math.round((3.6 + rng() * 1.4) * 10) / 10;
    const reviewCount = 12 + Math.floor(rng() * 1850);
    const inStock = rng() > 0.08;
    const badge = idx <= 12 ? "Featured" : idx % 17 === 0 ? "New" : idx % 23 === 0 ? "Best Seller" : null;
    const accentHex = PALETTE[i % PALETTE.length]!;
    const id = `prod_${String(idx).padStart(4, "0")}`;
    const sku = `EC-${category.slice(0, 3).toUpperCase()}-${String(idx).padStart(4, "0")}`;

    items.push({
      id,
      sku,
      title: `${brand} ${adj} ${noun} ${idx}`,
      brand,
      category,
      priceCents,
      rating,
      reviewCount,
      inStock,
      badge,
      summary: `${adj} ${category.toLowerCase()} engineered by ${brand} for low-latency daily workflows.`,
      description: `Deterministic AppBench catalog entry #${idx} (${sku}). Precision-machined ${noun.toLowerCase()} with verified thermal stability, modular cabling, and 2-year hardware warranty.`,
      specs: [
        { label: "SKU", value: sku },
        { label: "Category", value: category },
        { label: "Weight", value: `${140 + (idx % 860)} g` },
        { label: "Warranty", value: "24 months" },
      ],
      imageUrl: `/assets/product/${id}/main.svg`,
      galleryUrls: [
        `/assets/product/${id}/main.svg`,
        `/assets/product/${id}/angle-2.svg`,
        `/assets/product/${id}/angle-3.svg`,
      ],
      accentHex,
    });
  }

  return items;
}

export function generatePocketLaunchStatus(cfg: SeasonFixtureConfig): {
  generatedAt: string;
  seasonId: string;
  summary: { operational: number; degraded: number; maintenance: number };
  items: StatusItem[];
} {
  const rng = createRng(`${cfg.catalogSeed}:pocketlaunch`);
  const services = [
    "Edge Router",
    "Asset CDN",
    "Auth Token Mint",
    "Telemetry Ingest",
    "Sync Relay",
    "Search Index",
    "Image Broker",
    "Notification Bus",
    "Billing Ledger",
    "Webhook Dispatcher",
    "Metrics Rollup",
    "Artifact Store",
    "Config Registry",
    "Cache Mesh",
  ];
  const regions = ["us-west-2", "us-east-1", "eu-central-1", "ap-northeast-1"];
  const items: StatusItem[] = [];
  let operational = 0;
  let degraded = 0;
  let maintenance = 0;

  for (let i = 0; i < cfg.pocketLaunch.statusItemsCount; i++) {
    const roll = rng();
    const state: StatusItem["state"] =
      roll > 0.2 ? "operational" : roll > 0.08 ? "degraded" : "maintenance";
    if (state === "operational") operational++;
    else if (state === "degraded") degraded++;
    else maintenance++;

    items.push({
      id: `svc_${String(i + 1).padStart(2, "0")}`,
      service: services[i % services.length]!,
      region: regions[i % regions.length]!,
      state,
      latencyMs: state === "operational" ? 8 + Math.floor(rng() * 32) : 95 + Math.floor(rng() * 140),
      uptimePct: state === "operational" ? 99.98 : state === "degraded" ? 99.42 : 99.85,
      updatedAt: cfg.fixedClockIso,
    });
  }

  return {
    generatedAt: cfg.fixedClockIso,
    seasonId: cfg.seasonId,
    summary: { operational, degraded, maintenance },
    items,
  };
}

/**
 * Generates deterministic high-contrast SVG & PNG-compatible deterministic product artwork.
 * Each asset encodes a unique deterministic visual fingerprint (color bands + geometric motif + SKU label)
 * so external pixel-diff detectors can verify real image decode vs placeholder boxes.
 */
export function renderDeterministicProductSvg(
  product: ProductItem,
  variant: "main" | "angle-2" | "angle-3",
  width = 800,
  height = 800,
): string {
  const seed = hashString(`${product.id}:${variant}:${product.sku}`);
  const cx = 220 + (seed % 360);
  const cy = 220 + ((seed >>> 8) % 300);
  const radius = 110 + ((seed >>> 16) % 90);
  const secondary = variant === "main" ? "#0F172A" : variant === "angle-2" ? "#1E293B" : "#334155";
  const ring = variant === "main" ? "#F8FAFC" : variant === "angle-2" ? "#E2E8F0" : "#CBD5E1";

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <defs>`,
    `    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">`,
    `      <stop offset="0%" stop-color="${product.accentHex}"/>`,
    `      <stop offset="100%" stop-color="${secondary}"/>`,
    `    </linearGradient>`,
    `  </defs>`,
    `  <rect width="${width}" height="${height}" fill="url(#bg)"/>`,
    `  <circle cx="${cx}" cy="${cy}" r="${radius}" fill="${ring}" fill-opacity="0.22"/>`,
    `  <rect x="64" y="64" width="${width - 128}" height="${height - 128}" rx="36" fill="none" stroke="${ring}" stroke-opacity="0.35" stroke-width="6"/>`,
    `  <rect x="96" y="${height - 230}" width="${width - 192}" height="134" rx="20" fill="#020617" fill-opacity="0.62"/>`,
    `  <text x="128" y="${height - 166}" fill="#F8FAFC" font-family="system-ui, -apple-system, sans-serif" font-size="38" font-weight="700">${escapeXml(product.sku)}</text>`,
    `  <text x="128" y="${height - 122}" fill="#CBD5E1" font-family="system-ui, -apple-system, sans-serif" font-size="26">${escapeXml(product.category)} · ${variant.toUpperCase()}</text>`,
    `</svg>`,
  ].join("\n");
}

/**
 * Generates a valid deterministic uncompressed 24-bit BMP image buffer (supported natively by
 * UIKit/AppKit/Android BitmapFactory/Skia/Browsers with zero external native image encoders required)
 * for high-resolution raster decode benchmarking (Cold/Warm image decode & memory residency).
 */
export function renderDeterministicProductBmp(
  product: ProductItem,
  variant: "main" | "angle-2" | "angle-3",
  width = 512,
  height = 512,
): Uint8Array {
  const seed = hashString(`${product.id}:${variant}:bmp`);
  const hex = product.accentHex.replace("#", "");
  const baseR = parseInt(hex.slice(0, 2), 16);
  const baseG = parseInt(hex.slice(2, 4), 16);
  const baseB = parseInt(hex.slice(4, 6), 16);

  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelArraySize = rowStride * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new Uint8Array(fileSize);
  const view = new DataView(buf.buffer);

  // BMP File Header
  buf[0] = 0x42; // 'B'
  buf[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // DIB BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelArraySize, true);

  const variantShift = variant === "main" ? 0 : variant === "angle-2" ? 45 : 90;
  const cx = width * (0.3 + ((seed % 40) / 100));
  const cy = height * (0.3 + (((seed >>> 8) % 40) / 100));
  const rSq = Math.pow(width * 0.24, 2);

  for (let y = 0; y < height; y++) {
    const rowOffset = 54 + y * rowStride;
    const fy = y / height;
    for (let x = 0; x < width; x++) {
      const fx = x / width;
      const dx = x - cx;
      const dy = y - cy;
      const inCircle = dx * dx + dy * dy < rSq;
      const stripe = ((x + y + variantShift) & 31) < 4 ? 18 : 0;

      const r = Math.min(255, Math.floor(baseR * (0.45 + 0.55 * fx) + (inCircle ? 55 : 0) + stripe));
      const g = Math.min(255, Math.floor(baseG * (0.45 + 0.55 * fy) + (inCircle ? 45 : 0) + stripe));
      const b = Math.min(255, Math.floor(baseB * (0.5 + 0.5 * (1 - fx)) + (inCircle ? 65 : 0)));

      const px = rowOffset + x * 3;
      buf[px] = b;
      buf[px + 1] = g;
      buf[px + 2] = r;
    }
  }

  return buf;
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
