# App #2: EverCart — Frozen Benchmark Spec

**App ID:** `02-ever-cart`
**Spec Version:** `1.0.0`
**Wave:** 1 (Phase 1 Pilot — iOS, macOS, Web; Phase 2 Android)
**Primary Stress Axes:** Network load waterfalls under shaped profiles (`lan-fast`, `lte-typical`, `3g-degraded`), cold-cache & warm-cache remote image loading and off-main-thread decoding, 500-item 2-column virtualized product grid scroll smoothness, decoded image memory ceiling, interactive cart drawer & checkout flow.

---

## 1. Determinism & Anti-Cheat Contract (Non-Negotiable)

Every conforming build MUST:
1. Read `APPBENCH_FIXTURE_BASE_URL` (default `http://127.0.0.1:4747`) and send `X-AppBench-Run-Nonce` on **every** API and asset HTTP request.
2. Fetch store config from `GET /api/v1/evercart/config` and paginated products from `GET /api/v1/evercart/products?offset=<N>&limit=40&category=<C>&q=<Q>&sort=<S>`. Never embed product catalog JSON or product artwork inside the app bundle. Exact JSON response schemas:
- `GET /api/v1/evercart/config`:
```json
{
  "seasonId": "v2026.Q4",
  "fixedClockIso": "2026-12-01T18:00:00Z",
  "productCount": 500,
  "currency": "USD",
  "taxRate": 0.0825,
  "featuredCategory": "Audio",
  "discountCode": "WINTER15",
  "discountPct": 15,
  "categories": ["All", "Audio", "Keyboards", "Displays", "Lighting", "Travel", "Wearables"],
  "heroBanner": { "title": "...", "subtitle": "...", "imageUrl": "/assets/product/prod_0001/main.bmp", "svgUrl": "/assets/product/prod_0001/main.svg" }
}
```
- `GET /api/v1/evercart/products`:
```json
{
  "total": 500, "offset": 0, "limit": 40, "hasMore": true,
  "items": [
    {
      "id": "prod_0001", "sku": "EC-AUD-0001", "title": "Kestrel Studio Monitors 1",
      "brand": "Kestrel", "category": "Audio", "priceCents": 24999, "rating": 4.8,
      "reviewCount": 412, "inStock": true, "badge": "Featured", "summary": "...",
      "description": "...", "specs": [{ "label": "SKU", "value": "EC-AUD-0001" }],
      "imageUrl": "/assets/product/prod_0001/main.svg",
      "galleryUrls": ["/assets/product/prod_0001/main.svg", "/assets/product/prod_0001/angle-2.svg", "/assets/product/prod_0001/angle-3.svg"],
      "accentHex": "#2563EB"
    }
  ]
}
```
  (Note: `"badge"` is nullable — `string | null`, returning `"Featured"`, `"New"`, `"Best Seller"`, or `null` for unbadged items. For raster image benchmarking, load `/assets/product/${item.id}/main.bmp?size=256&nonce=${runNonce}` for cards and `/assets/product/${item.id}/angle-2.bmp?size=512&nonce=${runNonce}` etc. for PDP gallery.)
- `GET /api/v1/evercart/products/<id>`: returns one `ProductItem` object.
- `POST /api/v1/evercart/checkout` request `{ "items": [{ "productId": "prod_0001", "quantity": 1 }], "promoCode": "WINTER15" }` → response `{ "orderId": "ORD-...", "acceptedAt": "...", "promoApplied": true, "subtotalCents": 24999, "discountCents": 3750, "taxCents": 1753, "totalCents": 23002 }`.
3. Load full-resolution raster product images from `/assets/product/<id>/main.bmp` (and gallery views `angle-2.bmp`, `angle-3.bmp`) — using real HTTP caching (`ETag` / `Cache-Control: immutable`) across relaunches so cold-cache vs. warm-cache measurements are genuine.
4. Expose every required accessibility / test identifier in §4 verbatim.

---

## 2. Functional Specification

### 2.1 Storefront Screen (`screen-storefront`, initial route)
- **Top Bar:** Store title `"EverCart"`, search input (`input-search`), sort selector (`select-sort`: Featured, Price: Low→High, Price: High→Low, Rating), and Cart icon button (`btn-open-cart`) with live item-count badge (`cart-badge`).
- **Hero Banner (`hero-banner`):** Displays `heroBanner.title`, `heroBanner.subtitle`, and hero image from `config.heroBanner.imageUrl`.
- **Category Filter Bar:** Horizontally scrollable chips for `All`, `Audio`, `Keyboards`, `Displays`, `Lighting`, `Travel`, `Wearables` (`cat-chip-<lowercase>`). Selecting a chip queries `/api/v1/evercart/products?category=...` and resets scroll to top.
- **Virtualized 2-Column Product Grid (`product-grid`):**
  - 2 columns on mobile; responsive 3–4 columns on desktop/web (`≥ 900 px`).
  - Renders paginated items up to the full 500-item catalog via infinite scroll (auto-loading next page before reaching the bottom).
  - Each product card (`product-card-<id>`) displays: square product raster image (`1:1` aspect ratio with subtle placeholder before decode), optional badge (`Featured` / `New` / `Best Seller`), brand + title (max 2 lines), formatted price (`$XXX.99`), star rating + review count, and a quick `"Add"` button (`btn-quick-add-<id>`).
  - Tapping a card opens the Product Detail screen (`screen-pdp`).

### 2.2 Product Detail Screen (`screen-pdp`)
- Fetches `GET /api/v1/evercart/products/<id>` (may show already-loaded summary immediately while hydrating full specs/gallery).
- Swipeable / selectable 3-image gallery (`main.bmp`, `angle-2.bmp`, `angle-3.bmp`) with thumbnail strip (`pdp-thumb-0`, `pdp-thumb-1`, `pdp-thumb-2`).
- Title, SKU, price, stock indicator, description, specs key-value table, quantity stepper (`pdp-qty-dec`, `pdp-qty-value`, `pdp-qty-inc`), and `"Add to Cart"` primary button (`btn-pdp-add-cart`).
- Back navigation button (`btn-pdp-back`) returning to storefront with scroll position preserved.

### 2.3 Cart Drawer / Sheet (`drawer-cart`)
- Opens as a modal sheet/drawer over the active screen without losing scroll state.
- Lists line items with thumbnail, title, unit price, quantity `-`/`+` controls, and remove button.
- Promo code input (`input-promo`) + `"Apply"` button (`btn-apply-promo`) validating against the config's active `discountCode` (e.g., `WINTER15` in Season `v2026.Q4`).
- Live subtotal, discount line (when applied), tax (using `config.taxRate`), and grand total (`cart-total`).
- `"Checkout"` button (`btn-checkout`) calling `POST /api/v1/evercart/checkout` and showing deterministic order confirmation banner with returned `orderId` (`order-confirmation-id`).

---

## 3. Performance & Visual Integrity Rules
- **No blanking or downsampling shortcuts:** Images must decode cleanly at target display resolution (`≥ 256×256` card thumbnails, `≥ 512×512` PDP gallery) with correct `cover` aspect ratio.
- **Off-viewport politeness:** Fast-scrolling down the 500-item grid must cancel or deprioritize scrolled-past image requests and keep decoded image memory bounded (no OOM on 4 GB floor devices).
- **Zero scroll jank on add-to-cart:** Adding an item to the cart must update `cart-badge` without resetting grid scroll position or re-decoding visible images.

---

## 4. Required Accessibility / Test Identifiers

| Identifier | Role | Description |
|---|---|---|
| `screen-storefront` | container | Main storefront view |
| `hero-banner` | container | Featured collection hero banner |
| `input-search` | textbox | Live search query field |
| `select-sort` | button/select | Sort mode picker |
| `cat-chip-all` | button | Category chip `All` |
| `cat-chip-audio` | button | Category chip `Audio` |
| `product-grid` | list/grid | Virtualized product grid |
| `btn-open-cart` | button | Opens cart drawer |
| `cart-badge` | text | Displays integer cart quantity |
| `screen-pdp` | container | Product detail screen |
| `pdp-thumb-1` | button | Second gallery angle thumbnail |
| `btn-pdp-add-cart` | button | Adds selected quantity to cart |
| `btn-pdp-back` | button | Navigates back to storefront |
| `drawer-cart` | dialog/container | Cart sheet/drawer |
| `input-promo` | textbox | Promo code field |
| `btn-apply-promo` | button | Applies promo code |
| `cart-total` | text | Formatted grand total (`$X,XXX.XX`) |
| `btn-checkout` | button | Submits checkout POST request |
| `order-confirmation-id` | text | Displays returned `ORD-...` ID |
