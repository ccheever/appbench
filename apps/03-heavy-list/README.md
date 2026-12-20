# App #3: Heavy List (`03-heavy-list`) — Physical iOS Device Results (2026-12-10)

All 8 frameworks rendered the same 10,000-row variable-height rich social feed + 104 distinct bundled JPEGs (seed `49975`, zero network) as Release arm64 iOS `.app` bundles driven identically by the external `CADisplayLink` scroll probe (`probe.dylib`) at `thermal = 0`. Both timing (`sample=0`) and quarter-scale pixel blank-band checks (`sample=4`) were run across `fling` (`±1k–24k pt/s`), `ladder` (`±3k–96k pt/s`), `jump` (10 random jumps), and `rest` (10 s idle) on **both** a 120 Hz M1 iPad Pro and a constrained 60 Hz A13 iPhone SE (2nd gen, Red).

Raw JSON receipts: [03-heavy-list-physical-ios.json](../../results/2026-12-10/03-heavy-list-physical-ios.json).

## 120 Hz M1 iPad Pro (`maxFps = 120`, thermal `0`)

| Framework | Fling FPS | Busy/f | Fling Proc / Main CPU | Fling Peak / End RAM | Fling Blanks | Ladder Proc / Main CPU | Ladder Peak RAM | 48k / 96k FPS | Ladder Blanks | Ladder Break | Jump p50 (max) | Rest Main | Bundle |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|
| **Exact3 (Wave 3K, Worker + RowRaster)** | **120.0** | **0.67 ms** | 346 / **84 ms/s** | **65.4 / 53.2 MB** | **`0/719`** | 549 / **103 ms/s** | **65.9 MB** | **119.9 / 119.5** | **`0/840`** | **`none`** | **10.4 ms** (`18`) | 15.1 ms/s | 21.8 MB |
| **NSH 0.9.0 (`<List>`)** | **119.9** | 1.05 ms | 366 / 127 ms/s | 143.1 / 104.6 MB | **`0/712`** | 820 / 194 ms/s | 240.8 MB | **119.9 / 119.9** | **`0/816`** | **`none`** | 35.5 ms (`70`) | 15.8 ms/s | 69.5 MB |
| **One 3.2.4 (`UI.VirtualList`)** | **120.0** | 1.70 ms | 325 / 204 ms/s | 142.9 / 103.4 MB | **`0/706`** | 686 / 334 ms/s | 194.6 MB | **119.9 / 118.2** | **`0/819`** | **`none`** | 227.0 ms (`711`) | 13.2 ms/s | 91.9 MB |
| **UIKit (`UICollectionView`)** | **119.9** | 1.68 ms | **250** / 204 ms/s | 148.0 / 86.6 MB | **`0/719`** | **368** / 303 ms/s | 177.3 MB | **119.5** / 110.4 | **`0/826`** | **`none`** | 25.3 ms (`67`) | 16.4 ms/s | **15.5 MB** |
| **Expo 58.1.2 (`LegendList` + `expo-image`)** | 112.5 | 3.06 ms | 607 / 348 ms/s | 234.6 / 225.7 MB | `2/681` | 946 / 530 ms/s | 301.5 MB | 66.4 / 55.6 | `104/663` | `3k` (107 fps) | 64.0 ms (`94`) | 15.6 ms/s | 47.9 MB |
| **Whisker 0.18.1 (`List` + `whisker-image`)** | 108.4 | 3.70 ms | 596 / 402 ms/s | 161.2 / 102.9 MB | `4/635` | 1002 / 595 ms/s | 178.5 MB | 38.0 / 14.6 | `38/557` | `12k` (86 fps) | 148.1 ms (`218`) | **12.4 ms/s** | 19.3 MB |
| **SwiftUI (`List` + `ForEach`)** | 92.4 | 4.38 ms | 438 / 406 ms/s | 143.3 / 72.1 MB | `0/574` | 645 / 598 ms/s | 179.2 MB | 19.5 / 15.9 | `0/501` | `3k` (102 fps) | 84.5 ms (`147`) | 16.0 ms/s | 15.7 MB |
| **NitroUI 0.5.0 (`<List>` + Static Hermes)** | 79.7 | 5.97 ms | 500 / 477 ms/s | 160.0 / 143.4 MB | `0/501` | 699 / 663 ms/s | 257.0 MB | 29.3 / 14.1 | `0/419` | `6k` (61 fps) | 178.3 ms (`332`) | 15.5 ms/s | 36.1 MB |

## 60 Hz iPhone SE Red (A13, `maxFps = 60`, thermal `0`)

The slower A13 CPU and tighter memory budget sharply separate the fastest 4 frameworks when pushed to `48k–96k pt/s` with pixel blank sampling (`ladder-b`): **Exact3** and **UIKit** are the **only two frameworks** with **zero blank frames** all the way through `±96,000 pt/s`, while Exact3 uses **2.5×–2.7× less main-thread CPU** and **2.7× faster jump latency** than UIKit.

| Framework | Fling FPS | Busy/f | Fling Proc / Main CPU | Fling Peak / End RAM | Fling Blanks | Ladder Proc / Main CPU | Ladder Peak RAM | 48k / 96k FPS | Ladder Blanks | Ladder Break | Jump p50 (max) | Rest Main |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|
| **Exact3 (Wave 3J, Worker + RowRaster)** | **60.0** | **1.46 ms** | 328 / **91 ms/s** | **52.0** / 49.8 MB | **`0/360`** | 657 / **105 ms/s** | **51.2 MB** | **60.0 / 60.0** | **`0/420`** | **`none`** | **7.9 ms** (`10`) | 12.0 ms/s |
| **UIKit (`UICollectionView`)** | **60.0** | 3.75 ms | 286 / 226 ms/s | 57.4 / 45.9 MB | **`0/359`** | **358** / 286 ms/s | 65.2 MB | **60.0 / 60.0** | **`0/419`** | **`none`** | 21.4 ms (`38`) | **11.1 ms/s** |
| **One 3.2.4 (`UI.VirtualList`)** | **60.0** | 3.20 ms | 387 / 189 ms/s | 93.1 / 54.7 MB | **`0/359`** | 751 / 278 ms/s | 97.8 MB | **60.0 / 60.0** | `5/419` | `48k` (`1/30` blk) | 270.5 ms (`655`) | 11.5 ms/s |
| **NSH 0.9.0 (`<List>`)** | **60.0** | 2.36 ms | **280** / 144 ms/s | 75.2 / **36.3 MB** | **`0/360`** | 402 / 195 ms/s | 110.3 MB | **60.0 / 60.0** | `84/420` | `48k` (`11/30` blk) | 39.3 ms (`70`) | 11.8 ms/s |
| **Expo 58.1.2 (`LegendList` + `expo-image`)** | 59.9 | 5.04 ms | 606 / 302 ms/s | 163.0 / 155.1 MB | `1/359` | 986 / 494 ms/s | 236.5 MB | 55.9 / 50.0 | `104/404` | `24k` (`1/30` blk) | 37.7 ms (`90`) | 12.8 ms/s |
| **Whisker 0.18.1 (`List` + `whisker-image`)** | 58.8 | 6.17 ms | 395 / 361 ms/s | 53.0 / 38.5 MB | `2/356` | 602 / 546 ms/s | 54.8 MB | 41.2 / 29.7 | `49/367` | `24k` (`2/27` blk) | 82.0 ms (`137`) | 11.5 ms/s |
| **SwiftUI (`List` + `ForEach`)** | 53.3 | 8.21 ms | 470 / 436 ms/s | 52.1 / 45.0 MB | `0/325` | 657 / 615 ms/s | 56.5 MB | 20.0 / 19.0 | `0/306` | `3k` (51 fps) | 88.0 ms (`129`) | 14.4 ms/s |
| **NitroUI 0.5.0 (`<List>` + Static Hermes)** | 44.0 | 10.39 ms | 488 / 457 ms/s | 58.6 / 58.1 MB | `0/271` | 662 / 629 ms/s | 63.4 MB | 16.6 / 5.9 | `0/238` | `6k` (32 fps) | 144.2 ms (`220`) | 11.6 ms/s |

### Notes on Methodology & Separation

- **Breaking point criterion:** matches `analyze.py` — first speed in the ladder (`±3k → ±96k pt/s`) where timing FPS drops below `110` (`55` at 60 Hz) **or** any sampled frame in `ladder-b` (`sample=4`) shows a blank band (`>= 60 pt`).
- **Why iPhone SE Red separates the top tier:** on M1 iPad Pro, Exact3, NSH, One, and UIKit all hit `0` ladder blanks (`0/816–0/840`), though Exact3 leads strongly on main CPU (`84` fling / `103` ladder ms/s vs NSH `127/194`, One `204/334`, UIKit `204/303`), peak RAM (`65–66 MB` vs `143–241 MB`), and jump p50 (`10.0 ms` vs `25.3–227 ms`) with `0` dropped frames (`8.3 ms` max dt). On A13 iPhone SE Red, NSH's async row preparation falls behind at `48k` (`11/30`–`13/30` blanks) and goes `100%` blank (`30/30` both directions) at `96k`, and One drops `5` blanks across `48k–96k`, leaving **Exact3** (`91/105 ms/s` main CPU, `51 MB` peak RAM, `7.9 ms` jump) and **UIKit** (`226/286 ms/s` main CPU, `65 MB` peak RAM, `21.4 ms` jump) as the only two zero-blank frameworks through `±96,000 pt/s`.
- **`contentHeight` note:** Exact3 measures intrinsic row heights as rows visit (`~1.23M pt` iPad / `~1.25M pt` SE), whereas NSH/One/UIKit/Expo/Whisker/NitroUI retain `estimated-item-height=220`–`330` for unvisited rows (`~2.1M–3.7M pt`); all frameworks scroll the same `100%` target distance (`travelPt`) per speed leg.
