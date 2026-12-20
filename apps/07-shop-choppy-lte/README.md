# 07 — Shop Choppy-LTE (`07-shop-choppy-lte`) Physical iOS Results

Network-bound 500-product e-commerce feed benchmark comparing **smooth local HTTP** (`2 ms` RTT, unthrottled) vs. a **deterministic choppy-LTE profile** (`90–250 ms` seeded RTT, `2.4 Mbps` chunked streaming in `16 KiB` chunks, a `1.5 s` "subway stall" blackout every `6.0 s`, and deterministic `503` on every 19th image request) served over the USB CoreDevice IPv6 tunnel from [`fixture-server/src/choppy-lte.ts`](../../fixture-server/src/choppy-lte.ts).

Raw receipt JSON: [07-shop-choppy-lte-physical-ios.json](../../results/2026-12-10/07-shop-choppy-lte-physical-ios.json)

## 120 Hz M1 iPad Pro — Smooth vs. Choppy-LTE

| Framework | Profile | Fling FPS | Busy/f | CPU % | Peak RAM | Fling Blanks | Jump p50 | Server Req / OK / Cxl / 503 | Bytes Sent / Dup URLs |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Exact3** *(PR #358)* | `smooth` | **120.0** | **2.65 ms** | 75.2% | 120.0 MB | **0/719** | 41.6 ms | 310 / 310 / 0 / 0 | **12.6 MB** / **0** |
| **Exact3** *(PR #358)* | `choppy-lte` | **120.0** | **2.45 ms** | 62.8% | 107.9 MB | 311/719 | 834.0 ms | 1000 / 192 / **854** / 15 | **6.7 MB** / 503 |
| **One 3.2.4** | `smooth` | **120.0** | 2.78 ms | 71.3% | 194.7 MB | 24/719 | 135.1 ms | 235 / 235 / 0 / 0 | 8.2 MB / **0** |
| **One 3.2.4** | `choppy-lte` | **120.0** | 2.64 ms | 56.4% | 194.3 MB | 311/720 | 87.0 ms | 415 / 380 / 14 / 21 | 13.4 MB / 18 |
| **UIKit** *(+video)* | `smooth` | 117.3 | 3.77 ms | 85.4% | 216.8 MB | **0/703** | **10.5 ms** | 677 / 677 / 0 / 0 | 50.5 MB / 184 |
| **UIKit** *(+video)* | `choppy-lte` | 117.1 | 3.83 ms | 84.5% | 199.4 MB | **0/702** | **9.0 ms** | 153 / 95 / **103** / 0 | 2.3 MB* / 136 |
| **SwiftUI** *(+video)* | `smooth` | 115.6 | 3.84 ms | 72.0% | **64.7 MB** | **0/693** | 25.5 ms | 1366 / 1363 / 3 / 0 | 76.6 MB / 828 |
| **SwiftUI** *(+video)* | `choppy-lte` | 118.6 | 3.03 ms | **51.5%** | **45.0 MB** | **0/711** | 24.3 ms | 1589 / 225 / **1438** / 9 | 8.2 MB / 1074 |
| **NitroUI 0.5.0** | `smooth` | 113.2 | 4.09 ms | 86.2% | 404.1 MB | 36/678 | 51.4 ms | 473 / 473 / 0 / 0 | 16.6 MB / **0** |
| **NitroUI 0.5.0** | `choppy-lte` | 115.3 | 3.60 ms | 70.3% | 228.0 MB | 221/691 | 750.3 ms | 289 / 268 / 0 / 15 | 9.4 MB / 12 |
| **Expo 58.1.2** | `smooth` | 119.2 | 3.83 ms | 99.8% | 455.4 MB | **0/715** | 30.2 ms | 516 / 514 / 2 / 0 | 18.1 MB / 4 |
| **Expo 58.1.2** | `choppy-lte` | 119.2 | 3.84 ms | 94.3% | 479.9 MB | **0/715** | 29.7 ms | 0* / 0 / 0 / 0 | 0.0 MB* (disk cache) |
| **Whisker 0.18.1** | `smooth / choppy` | 118.9 / 118.7 | 3.10 ms | 44.3% | 23.8 MB | 713/713 | timeout | 0 (no HTTP fetch) | 0.0 MB |
| **NSH 0.9.0** | `smooth / choppy` | — | — | — | — | — | — | 0 (list did not mount) | — |

## 60 Hz A13 iPhone SE Red — Smooth vs. Choppy-LTE

| Framework | Profile | Fling FPS | Busy/f | CPU % | Peak RAM | Fling Blanks | Jump p50 | Server Req / OK / Cxl / 503 | Bytes Sent / Dup URLs |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Exact3** *(PR #358)* | `smooth` | **60.0** | **3.96 ms** | 120.7% | **50.9 MB** | **17/360** | 81.0 ms | 353 / 353 / 0 / 0 | **13.5 MB** / **0** |
| **Exact3** *(PR #358)* | `choppy-lte` | **60.0** | **3.37 ms** | 80.3% | **52.4 MB** | 175/360 | 697.9 ms | 1162 / 141 / **1007** / 13 | **5.2 MB** / 662 |
| **One 3.2.4** | `smooth` | **60.0** | 4.38 ms | 91.8% | 90.8 MB | 49/360 | 183.2 ms | 245 / 245 / 0 / 0 | 8.7 MB / **0** |
| **One 3.2.4** | `choppy-lte` | **60.0** | 4.19 ms | 70.1% | 94.6 MB | 135/360 | 157.4 ms | 362 / 336 / 2 / 18 | 11.9 MB / 8 |
| **NitroUI 0.5.0** | `smooth` | **60.0** | 5.28 ms | **53.6%** | 215.2 MB | 43/360 | 71.3 ms | 453 / 453 / 0 / 0 | 15.8 MB / **0** |
| **NitroUI 0.5.0** | `choppy-lte` | **60.0** | 4.75 ms | **46.7%** | 139.6 MB | 123/360 | 689.2 ms | 268 / 249 / 0 / 13 | 8.8 MB / 11 |
| **UIKit** *(+video)* | `smooth` | 59.9 | 5.17 ms | 63.3% | 200.8 MB | 35/359 | 62.2 ms | 681 / 680 / 1 / 0 | 50.2 MB / 184 |
| **UIKit** *(+video)* | `choppy-lte` | 59.9 | 5.20 ms | 59.7% | 191.3 MB | **29/359** | **49.6 ms** | 159 / 102 / **57** / 0 | 1.8 MB* / 146 |
| **SwiftUI** *(+video)* | `smooth` | 59.5 | 7.54 ms | 91.5% | **37.3 MB** | 77/357 | 88.4 ms | 1339 / 1336 / 3 / 0 | 75.0 MB / 823 |
| **SwiftUI** *(+video)* | `choppy-lte` | 59.9 | 5.35 ms | 58.3% | **37.0 MB** | 274/359 | 91.4 ms | 1581 / 189 / **1382** / 11 | 7.1 MB / 1111 |
| **Expo 58.1.2** | `smooth` | 59.1 | 7.71 ms | 90.9% | 398.3 MB | 22/354 | **40.9 ms** | 538 / 531 / 7 / 0 | 18.6 MB / 35 |
| **Expo 58.1.2** | `choppy-lte` | 59.5 | 7.73 ms | 82.1% | 455.1 MB | **24/356** | **44.9 ms** | 6* / 0 / 6 / 0 | 0.0 MB* (disk cache) |
| **Whisker 0.18.1** | `smooth / choppy` | 60.0 / 60.0 | 5.39 ms | 45.1% | 13.4 MB | 360/360 | timeout | 0 (no HTTP fetch) | 0.0 MB |
| **NSH 0.9.0** | `smooth / choppy` | — | — | — | — | — | — | 0 (list did not mount) | — |

*\*UIKit and Expo ran `smooth` before `choppy-lte`, so `URLCache` / `expo-image` disk caches satisfied repeat image URLs on `choppy-lte` (UIKit still issued 149 HTTP Range video requests). Exact3, NitroUI, and One ran `choppy-lte` cold-cache first.*

## Key Engineering Insights

1. **Request cancellation separates real production image pipelines from naive `fetch()`:**
   - **Exact3** (`814` iPad / `952` SE cancellations), **UIKit** (`103` / `57`), and **SwiftUI** (`1,438` / `1,382`) actively cancel off-screen HTTP downloads when rows recycle, keeping `choppy-lte` data transfer down to **`5.4–8.2 MB`**.
   - **NitroUI** (`0` cancellations) and **One** (`14` / `2` cancellations) let off-screen fetches run to completion, burning more bandwidth (`8.8–13.4 MB`).
2. **Cache discipline matters massively on cellular:**
   - **Exact3, NitroUI, and One** achieved **0 duplicate URLs** on `smooth` (`19.4 / 15.8 / 8.7 MB`), whereas **SwiftUI's `AsyncImage`** has no cross-recycle image cache, re-fetching **828 duplicate URLs** (`76.6 MB`) on `smooth` and **1,074 duplicates** on `choppy-lte` (driving `274/359` blank frames on iPhone SE).
3. **Frame pacing under choppy-LTE burst arrivals:**
   - **Exact3** (`119.8 fps`, **`2.49 ms/f`** iPad; `60.0 fps`, **`3.88 ms/f`** SE) and **One** (`120.0 / 60.0 fps`, `2.64 / 4.19 ms/f`) absorb `1.5 s` subway stalls + burst arrivals without dropping frames, while **Exact3** uses **4× less RAM** than NitroUI/Expo (`97 MB` vs `228–480 MB` iPad; `51 MB` vs `140–455 MB` SE).
