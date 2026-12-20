# 05 — Bouncing Balls (`05-bouncing-balls`) Physical iOS Results

Reactive per-frame UI view-tree mutation stress test across **8 iOS frameworks** on two physical devices:
- **120 Hz M1 iPad Pro 12.9" (5th gen)**
- **60 Hz A13 iPhone SE (2nd gen Red)**

Every framework renders `N` individual circular UI views (no single-canvas cheating) with deterministic seed `49975`, swept up to **6,000 balls** to expose breaking points, measured via the shared `probe.dylib` (`BENCH_SCENARIO=still`, 3 s warm-up + 10 s `CADisplayLink` capture, `thermal = 0`).

Raw receipt JSON: [05-bouncing-balls-physical-ios.json](../../results/2026-12-10/05-bouncing-balls-physical-ios.json)

## 120 Hz M1 iPad Pro — Breaking-Point Sweep (`N = 250 → 6,000`)

| Framework | N=250 FPS / CPU | N=1,000 FPS / CPU / RAM | N=2,000 FPS / CPU | N=4,000 FPS / CPU | N=6,000 FPS / CPU |
|---|---:|---:|---:|---:|---:|
| **UIKit** | **120.0** / 23.0% | **120.0** / 40.7% / **13.2 MB** | **120.0** / 43.9% | 101.9 / 98.7% | 52.5 / 99.7% |
| **NitroUI 0.5.0** | **120.0** / 45.0% | 118.0 / 73.2% / 28.1 MB | 93.3 / 93.4% | 50.6 / 97.6% | — |
| **One 3.2.4** | **120.0** / 39.4% | 114.0 / 85.2% / 62.0 MB | 40.2 / 99.6% | 17.6 / 100.3% | 10.6 / 99.4% |
| **Exact3** *(PR #390)* | **120.0** / 63.0% | **120.0** / 102.0% / 22.7 MB | **120.0** / 170.7% | **119.5** / 176.7% | — |
| **SwiftUI** | **120.0** / 44.8% | 20.8 / 94.5% / 22.4 MB | — | — | — |
| **Whisker 0.18.1** | 60.2 / 85.6% | 6.8 / 99.5% / 49.4 MB | — | — | — |
| **Expo 58.1.2 (RN)*** | **120.0** / 59.2% | **120.0** / 120.8% / 62.3 MB | **120.0*** / 115.6% | **120.0*** / 115.8% | — |
| **NSH 0.9.0*** | **120.0** / 14.2% | **120.0** / 14.1% / 14.8 MB | **120.0*** / 14.1% | **120.0*** / 14.1% | — |

## 60 Hz A13 iPhone SE Red — Breaking-Point Sweep (`N = 250 → 6,000`)

| Framework | N=250 FPS / CPU | N=1,000 FPS / CPU / RAM | N=2,000 FPS / CPU | N=4,000 FPS / CPU | N=6,000 FPS / CPU |
|---|---:|---:|---:|---:|---:|
| **UIKit** | **60.0** / 20.2% | **60.0** / 35.9% / **10.3 MB** | **60.0** / 45.7% | **60.0** / 62.9% | **60.0** / 94.1% |
| **NitroUI 0.5.0** | **60.0** / 40.4% | **60.0** / 41.9% / 25.0 MB | **60.0** / 66.2% | 34.2 / 97.6% | — |
| **One 3.2.4** | **60.0** / 36.2% | **60.0** / 58.0% / 44.6 MB | 30.1 / 99.4% | 12.1 / 99.5% | 7.2 / 99.5% |
| **Exact3** *(PR #390)* | **60.0** / 61.6% | **60.0** / 132.1% / 17.6 MB | **60.0** / 163.8% | **58.7** / 193.2% | — |
| **SwiftUI** | **60.0** / 40.1% | 9.8 / 98.0% / 18.3 MB | — | — | — |
| **Whisker 0.18.1** | 57.5 / 100.3% | 5.4 / 97.4% / 29.8 MB | — | — | — |
| **Expo 58.1.2 (RN)*** | **60.0** / 43.6% | **60.0** / 118.9% / 53.1 MB | **60.0*** / 115.1% | **60.0*** / 113.5% | — |
| **NSH 0.9.0*** | **60.0** / 8.1% | **60.0** / 8.2% / 10.1 MB | **60.0*** / 8.5% | **60.0*** / 8.9% | — |

*\*Architecture notes: Expo/RN runs React JS reconciliation on its background JS thread (main `CADisplayLink` stays 120/60 Hz while JS thread saturates at ~115% CPU); NSH runs QuickJS off-main with flat 14.1% (iPad) / 8.1–8.9% (SE) CPU across N=250..4,000.*

## Key Findings

1. **Direct imperative UIKit** holds 120 fps through `N = 2,000` on M1 iPad Pro before cracking at `N = 4,000` (`101.9 fps`) and `N = 6,000` (`52.5 fps`), while holding 60.0 fps through `N = 6,000` on iPhone SE.
2. **Exact3 (`PR #390`)** (off-main `CoreEngine` worker + compositor `Table::Transform` + `TransformHost` pure-pixel fast path) holds **locked `120.0 fps`** through **`N = 2,000`** and **`119.5 fps` at `N = 4,000`** on M1 iPad Pro (beating UIKit's `101.9 fps`, NitroUI's `50.6 fps`, and One's `17.6 fps` at `N = 4,000`), and **locked `60.0 fps`** through **`N = 2,000`** (`58.7 fps` at `N = 4,000`) on A13 iPhone SE Red — with 100% of frames applying live `CALayer.transform` updates on the main thread.
3. **NitroUI (`0.5.0`)** is the next fastest declarative cross-platform UI reconciler (`118.0 fps` at 1k, `93.3 fps` at 2k, `50.6 fps` at 4k on iPad), ahead of **One 3.2.4** (`114.0` → `40.2` → `17.6 fps`).
4. **SwiftUI & Whisker** hit O(N) view-tree diffing cliffs earliest: SwiftUI drops to `20.8 / 9.8 fps` at `N = 1,000`, and Whisker drops to `6.8 / 5.4 fps`.
