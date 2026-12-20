// Pure TypeScript helper module compiled to browser ESM (web) and ibex3 .ibc bytecode (iOS) (LLP 1208).
// Export ONLY functions invoked as `resource` calls from app.contract (unused exports are refused by exact-ts-build).

type Spec = { label: string; value: string };
type Product = {
  id: string; sku: string; title: string; brand: string; category: string;
  priceCents: number; rating: number; reviewCount: number; inStock: boolean;
  badge: string | null; summary: string; description: string; specs: Spec[];
};
type Card = {
  id: string; title: string; brand: string; priceCents: number; priceLabel: string;
  ratingLabel: string; badge: string; hasBadge: boolean; imageUrl: string;
  cardTestId: string; addTestId: string;
};
type GridRow = { key: string; cards: Card[]; single: boolean };
type CartLine = { id: string; title: string; priceCents: number; qty: number };
type Page = Product[] | null | undefined;

const BASE = "http://127.0.0.1:4747";
const PAGE = 40;
const MAX_PAGES = 13;

function money(cents: number): string {
  const c = Math.round(Math.abs(cents || 0));
  const whole = String(Math.floor(c / 100));
  const rem = c % 100;
  let out = "";
  for (let i = 0; i < whole.length; i++) {
    const fromEnd = whole.length - i;
    out += whole.charAt(i);
    if (fromEnd > 1 && (fromEnd - 1) % 3 === 0) out += ",";
  }
  return (cents < 0 ? "-$" : "$") + out + "." + (rem < 10 ? "0" : "") + String(rem);
}

function asset(id: string, name: string, size: number, nonce: string): string {
  return `${BASE}/assets/product/${id}/${name}.bmp?size=${size}&nonce=${nonce}`;
}

function ratingLabel(rating: number, reviews: number): string {
  return `★ ${(rating || 0).toFixed(1)} (${reviews || 0} reviews)`;
}

function appendPage(cards: Card[], seen: string[], page: Page, nonce: string): void {
  const items = page || [];
  for (const p of items) {
    if (seen.indexOf(p.id) >= 0) continue;
    seen.push(p.id);
    cards.push({
      id: p.id,
      title: p.title,
      brand: p.brand,
      priceCents: p.priceCents,
      priceLabel: money(p.priceCents),
      ratingLabel: ratingLabel(p.rating, p.reviewCount),
      badge: p.badge || "",
      hasBadge: !!p.badge,
      imageUrl: asset(p.id, "main", 256, nonce),
      cardTestId: `product-card-${p.id}`,
      addTestId: `btn-quick-add-${p.id}`,
    });
  }
}

function pairRows(cards: Card[]): GridRow[] {
  const rows: GridRow[] = [];
  let pending: Card[] = [];
  for (const c of cards) {
    pending.push(c);
    if (pending.length === 2) {
      rows.push({ key: `row-${c.id}`, cards: pending, single: false });
      pending = [];
    }
  }
  for (const c of pending) rows.push({ key: `row-${c.id}`, cards: [c], single: true });
  return rows;
}

export function decorateCatalog(
  nonce: string, total: number, pageCount: number,
  a0: Page, a1: Page, a2: Page, a3: Page, a4: Page, a5: Page, a6: Page,
  a7: Page, a8: Page, a9: Page, a10: Page, a11: Page, a12: Page,
) {
  const pages: Page[] = [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12];
  const cards: Card[] = [];
  const seen: string[] = [];
  for (const page of pages) appendPage(cards, seen, page, nonce);
  const t = total || 0;
  return {
    rows: pairRows(cards),
    count: cards.length,
    hasMore: pageCount * PAGE < t && pageCount < MAX_PAGES,
    countLabel: t > 0 ? `Showing ${cards.length} of ${t} products` : "Loading products…",
  };
}

export function chipList(categories: string[] | null, selected: string) {
  const list = categories && categories.length ? categories : ["All"];
  return {
    chips: list.map((name) => ({
      name,
      testId: `cat-chip-${name.toLowerCase()}`,
      active: name === selected,
    })),
  };
}

export function cartSummary(
  lines: CartLine[] | null, appliedCode: string, discountCode: string,
  discountPct: number, taxRate: number, nonce: string,
) {
  const items = lines || [];
  let count = 0;
  let subtotal = 0;
  const rows = items.map((l) => {
    count += l.qty;
    subtotal += l.priceCents * l.qty;
    return {
      id: l.id,
      title: l.title,
      qty: l.qty,
      qtyLabel: String(l.qty),
      unitLabel: `${money(l.priceCents)} each`,
      lineLabel: money(l.priceCents * l.qty),
      thumbUrl: asset(l.id, "main", 256, nonce),
      decTestId: `btn-cart-dec-${l.id}`,
      incTestId: `btn-cart-inc-${l.id}`,
      removeTestId: `btn-cart-remove-${l.id}`,
    };
  });
  const entered = (appliedCode || "").trim().toUpperCase();
  const active = (discountCode || "").trim().toUpperCase();
  const promoApplied = entered !== "" && active !== "" && entered === active;
  const pct = discountPct || 0;
  const discount = promoApplied ? Math.round((subtotal * pct) / 100) : 0;
  const tax = Math.round((subtotal - discount) * (taxRate || 0));
  const total = subtotal - discount + tax;
  let promoMessage = "";
  if (entered !== "") promoMessage = promoApplied ? `${active} applied — ${pct}% off` : "Invalid promo code";
  return {
    count,
    countLabel: String(count),
    subtotalLabel: money(subtotal),
    discountLabel: money(-discount),
    discountTitle: `Discount (${active})`,
    taxLabel: money(tax),
    totalLabel: money(total),
    rows,
    isEmpty: items.length === 0,
    promoApplied,
    promoCode: promoApplied ? active : "",
    promoMessage,
    hasPromoMessage: promoMessage !== "",
  };
}

export function pdpView(detail: Product | null, id: string, title: string, brand: string, priceCents: number, galleryIdx: number, nonce: string) {
  const d = detail && detail.id === id ? detail : null;
  let angle = "main";
  if (galleryIdx === 1) angle = "angle-2";
  else if (galleryIdx === 2) angle = "angle-3";
  const price = d ? d.priceCents : priceCents;
  const inStock = d ? d.inStock : true;
  return {
    title: d ? d.title : title,
    brand: d ? d.brand : brand,
    sku: d ? `SKU ${d.sku}` : "",
    priceLabel: money(price),
    ratingLabel: d ? ratingLabel(d.rating, d.reviewCount) : "",
    stockLabel: d ? (inStock ? "● In stock" : "● Out of stock") : "Loading details…",
    inStock,
    description: d ? d.description || d.summary : "",
    specs: d && d.specs ? d.specs : [],
    imageUrl: id ? asset(id, angle, 512, nonce) : "",
    thumb0: id ? asset(id, "main", 256, nonce) : "",
    thumb1: id ? asset(id, "angle-2", 256, nonce) : "",
    thumb2: id ? asset(id, "angle-3", 256, nonce) : "",
  };
}
