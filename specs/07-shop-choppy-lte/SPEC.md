# App 07 — Shop Choppy-LTE (`07-shop-choppy-lte`)

Network-bound e-commerce feed benchmark comparing every framework under **two identical, deterministic local HTTP server profiles**:

1. **`smooth`** — Fast local baseline (`2 ms` RTT, unthrottled bandwidth, 0 stalls, 0 errors).
2. **`choppy-lte`** — Deterministic degraded mobile network (`90–250 ms` seeded RTT, `2.4 Mbps` chunked byte-throttling in `16 KiB` chunks, a repeating `1.5 s` "subway stall" blackout every `6.0 s` followed by a burst arrival, and a deterministic `503` on every 19th image request).

## Purpose

Bundled-asset benchmarks (`03-heavy-list`, `04-extra-heavy`) test local decode and view recycling, but real e-commerce apps scroll **while** hundreds of product images and autoplay hero videos arrive over unpredictable cellular links. Running the exact same scroll script (`fling`, `ladder`, `jump`) against `smooth` vs. `choppy-lte` measures:

- **Scroll smoothness under burst arrivals:** Does a `1.5 s` LTE stall releasing 10+ JPEGs at once hitch the main thread?
- **Request cancellation & viewport priority:** When flinging past 100+ product cards, does the framework cancel off-screen fetches (tracked server-side via `cancelledByClient` and `bytesSent`) or clog the pipe with stale downloads?
- **Cache discipline:** Does scrolling back up hit memory/disk cache or trigger duplicate HTTP fetches (`duplicateUrls`)?
- **Video + image coexistence:** Every 10th product card (`50` of `500`) features an H.264 `.mp4` product video alongside high-res product JPEGs and 3 thumbnail swatches.

## Catalog & Media (`fixture-server`)

- **500 deterministic products** (seed `49975`) served at `GET /api/shop/catalog`.
- Each product card has a unique hero image URL (`/shop-media/photo-XX.jpg?p=<id>`), 3 unique swatch thumbnail URLs (`/shop-media/small-YY.jpg?p=<id>-<0..2>`), title, brand, price/discount, star rating, and an interactive `"Add to Bag"` button.
- Every 10th card (`index % 10 == 0`) includes a muted looping product video (`/shop-media/clip-0X.mp4?p=<id>`, HTTP `Range` supported).

## Test IDs

- `shop-feed` — Primary 500-product virtualized e-commerce feed scroll view.
- `product-p0` — First product card (hero video + product details).

## Measurement Protocol

1. Reset server state (`POST /__control/reset`) and set profile (`smooth` or `choppy-lte`).
2. Run `probe.dylib` (`fling s=0`, `fling s=4` blank check, `jump s=1`) on both 120 Hz M1 iPad Pro and 60 Hz A13 iPhone SE Red.
3. Capture both client metrics (`FPS`, `busy ms/f`, `CPU %`, `Main CPU %`, `Peak RAM`, `Fling Blanks`, `Jump p50`) and server telemetry (`totalRequests`, `completed`, `cancelledByClient`, `bytesSentMiB`, `duplicateUrls`).
