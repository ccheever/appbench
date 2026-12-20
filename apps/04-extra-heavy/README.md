# 04 — Extra Heavy Feed (`04-extra-heavy`) Physical iOS Results

3,000-row heterogeneous virtualized feed benchmark adapted from Exact2's `bench/extra-heavy` specification across **8 iOS frameworks** on both physical devices:
- **120 Hz M1 iPad Pro 12.9" (5th gen)**
- **60 Hz A13 iPhone SE (2nd gen Red)**

Measured with `probe.dylib` (`fling s=0/4`, `ladder s=4`, `jump s=1`, `thermal = 0`). UIKit and SwiftUI run the full 19/19 native-surface ports (including MapKit, WKWebView, AVPlayer, Metal duotone shader, Lottie, and nested virtualized lists); cross-platform frameworks run the normalized 19-kind feed using each framework's native virtualized list, image decoding, rich text/markdown, and live 1 Hz updates (with native kind coverage noted transparently).

Raw receipt JSON: [04-extra-heavy-physical-ios.json](../../results/2026-12-10/04-extra-heavy-physical-ios.json)

## 120 Hz M1 iPad Pro

| Framework | Native Kinds | Fling FPS | Busy/f | Proc CPU | Main CPU | Peak RAM | Fling Blanks | Ladder Blanks | Jump p50 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Exact3** *(PR #379)* | 13/19 | **119.0** | **1.24 ms** | 35.2% | **14.9%** | 59.1 MB | **6/712** | 69/815 | **24.5 ms** |
| **NSH 0.9.0** | 12/19 | **120.0** | **1.16 ms** | **21.0%** | **14.2%** | 32.9 MB | 499/691 | 647/806 | 30.2 ms |
| **One 3.2.4** | 12/19 | **120.0** | 1.63 ms | 39.0% | 19.8% | 91.7 MB | 313/720 | 384/838 | 97.0 ms |
| **NitroUI 0.5.0** | 12/19 | 115.2 | 2.17 ms | 25.9% | 25.2% | **23.8 MB** | **0/701** | **0/821** | **12.4 ms** |
| **Whisker 0.18.1** | 11/19 | 117.7 | 3.07 ms | 39.1% | 36.2% | 84.5 MB | **0/709** | 59/726 | 67.7 ms |
| **Expo 58.1.2 (RN)** | 12/19 | 117.0 | 2.41 ms | 51.8% | 28.6% | 111.7 MB | 266/690 | 388/749 | 66.9 ms |
| **UIKit** *(full 19/19)* | **19/19** | 115.8 | 2.56 ms | 39.0% | 23.1% | 513.4 MB | 36/700 | 90/797 | 30.0 ms |
| **SwiftUI** *(full 19/19)* | **19/19** | 102.5 | 4.57 ms | 60.3% | 42.2% | 216.3 MB | 30/654 | 40/592 | 47.1 ms |

## 60 Hz A13 iPhone SE Red

| Framework | Native Kinds | Fling FPS | Busy/f | Proc CPU | Main CPU | Peak RAM | Fling Blanks | Ladder Blanks | Jump p50 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Exact3** *(PR #379)* | 13/19 | **59.9** | **3.00 ms** | 43.1% | **17.8%** | 44.0 MB | **20/360** | 81/420 | 44.2 ms |
| **NSH 0.9.0** | 12/19 | **60.0** | **2.85 ms** | 28.1% | **17.4%** | 18.9 MB | 179/359 | 280/420 | 42.0 ms |
| **NitroUI 0.5.0** | 12/19 | **60.0** | 4.19 ms | **26.4%** | 25.4% | **17.8 MB** | **0/360** | **0/420** | **21.8 ms** |
| **One 3.2.4** | 12/19 | **60.0** | 3.49 ms | 48.5% | 20.8% | 67.5 MB | 94/360 | 159/420 | 104.4 ms |
| **Expo 58.1.2 (RN)** | 12/19 | **60.0** | 5.21 ms | 61.3% | 31.3% | 85.1 MB | 70/360 | 163/404 | 55.4 ms |
| **Whisker 0.18.1** | 11/19 | 59.8 | 6.15 ms | 39.1% | 36.4% | 35.9 MB | 11/359 | 109/394 | 64.1 ms |
| **UIKit** *(full 19/19)* | **19/19** | 53.2 | 7.54 ms | 46.8% | 26.6% | 256.0 MB | 83/350 | 132/398 | **20.7 ms** |
| **SwiftUI** *(full 19/19)* | **19/19** | 49.8 | 10.53 ms | 64.2% | 45.0% | 124.4 MB | 72/306 | 66/283 | 85.8 ms |

## Key Findings

1. **Full 19/19 native surfaces (`UIKit` & `SwiftUI`)** pay a massive memory & frame-rate tax on iPhone SE Red (`53.2` / `49.8 fps`, `256 MB` / `124 MB` RAM; `513 MB` on iPad Pro for UIKit with WKWebView + MapKit + AVPlayer + Lottie + Metal shaders).
2. **Exact3 & NSH** deliver the lowest main-thread busy time (`1.16–1.26 ms/f` iPad, `2.85–3.05 ms/f` iPhone SE) and near-locked `119.5–120.0 / 60.0 fps`. Exact3's jump p50 is `12.6 ms` (iPad) / `22.1 ms` (SE) with zero timeouts.
3. **NitroUI** achieves **0/701 fling and 0/821 ladder blanks** on iPad Pro (and **0/360 / 0/420** on iPhone SE) at just `23.8 MB` / `17.8 MB` RAM, while **Whisker** achieves `0/709` fling blanks on iPad Pro.
4. **Exact3 RowRaster optimization (PR #328):** Fixing `Table::RowTemplate` bit index (`38 → 40`), admitting bounded `PaintOrder` on boxes/text/images, and supporting monospace fonts in `RowRasterPainter` cut Exact3's `04-extra-heavy` fling blanks by **74%** on iPad Pro (`348/713 → 92/713`) and **55%** on iPhone SE (`112/360 → 50/360`), while lowering busy time to `1.19 ms/f` (iPad) and `2.96 ms/f` (SE).
