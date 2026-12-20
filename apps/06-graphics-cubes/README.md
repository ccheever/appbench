# 06 — Graphics Cubes (`06-graphics-cubes`) Physical iOS Results

GPU / 3D graphics breaking-point stress test across **8 iOS frameworks** on both physical devices:
- **120 Hz M1 iPad Pro 12.9" (5th gen)**
- **60 Hz A13 iPhone SE (2nd gen Red)**

Measures hardware-accelerated 3D instanced rendering (`gpu-3d` tier: up to **250,000 lit rotating cubes = 3,000,000 triangles/frame**) vs `2d-canvas` (NSH) and `views` (Whisker) fallbacks via `probe.dylib` (`BENCH_SCENARIO=still`, 3 s warm-up + 10 s `CADisplayLink` capture).

Raw receipt JSON: [06-graphics-cubes-physical-ios.json](../../results/2026-12-10/06-graphics-cubes-physical-ios.json)

## 120 Hz M1 iPad Pro — Breaking-Point Sweep (`N = 1,000 → 250,000` Cubes)

| Framework | Tier / Backend | N=1,000 FPS / CPU | N=5,000 FPS / CPU | N=25,000 FPS / CPU | N=100,000 FPS / CPU | N=250,000 FPS / CPU / RAM |
|---|---|---:|---:|---:|---:|---:|
| **UIKit** | `gpu-3d` (Metal `MTKView`) | **120.0** / 11.9% | **120.0** / 12.5% | **120.0** / 10.7% | **120.0** / 10.6% | **120.0** / **10.7%** / **121.3 MB** |
| **NitroUI 0.5.0** | `gpu-3d` (HybridView Metal) | **120.0** / 12.0% | **120.0** / 12.0% | **120.0** / 10.3% | **120.0** / 10.5% | **120.0** / **10.7%** / 125.9 MB |
| **SwiftUI** | `gpu-3d` (`MTKView` Metal) | **120.0** / 12.4% | **120.0** / 11.9% | **120.0** / 10.8% | **120.0** / 11.5% | **120.0** / 11.2% / 127.0 MB |
| **Exact3** | `gpu-3d` (`exact-apple-world` Metal) | **120.0** / 19.8% | **120.0** / 19.8% | **120.0** / 19.6% | **120.0** / 19.2% | **120.0** / 20.5% (2.2% main) / 476.7 MB |
| **One 3.2.4** | `gpu-3d` (`one/game` WebGPU/Metal) | **120.0** / 19.5% | **120.0** / 25.2% | **120.0** / 31.3% | **120.0** / 59.3% | 75.0 / 98.9% / 238.9 MB |
| **Expo 58.1.2** | `gpu-3d` (`expo-gl` GLES 3.0) | **120.0** / 12.8% | **120.0** / 10.7% | **120.0** / 10.7% | — | — |
| **NSH 0.9.0** | `2d-canvas` (`<Canvas>`) | 57.2 / 175.8% | 57.9 / 175.9% | — | — | — |
| **Whisker 0.18.1** | `views` (UI Views) | 4.2 / 99.0% | 0.3 / 100.0% | — | — | — |

## 60 Hz A13 iPhone SE Red — Breaking-Point Sweep (`N = 1,000 → 250,000` Cubes)

| Framework | Tier / Backend | N=1,000 FPS / CPU | N=5,000 FPS / CPU | N=25,000 FPS / CPU | N=100,000 FPS / CPU | N=250,000 FPS / CPU / RAM |
|---|---|---:|---:|---:|---:|---:|
| **UIKit** | `gpu-3d` (Metal `MTKView`) | **60.0** / 10.6% | **60.0** / 10.8% | **60.0** / 10.1% | **60.0** / 10.0% | **60.0** / **10.0%** / **39.5 MB** |
| **NitroUI 0.5.0** | `gpu-3d` (HybridView Metal) | **60.0** / 10.7% | **60.0** / 10.9% | **60.0** / 10.0% | **60.0** / 10.3% | **60.0** / 10.1% / 40.9 MB |
| **SwiftUI** | `gpu-3d` (`MTKView` Metal) | **60.0** / 11.3% | **60.0** / 10.8% | **60.0** / 10.6% | **60.0** / 10.8% | **60.0** / 11.0% / 41.6 MB |
| **Exact3** | `gpu-3d` (`exact-apple-world` Metal) | **60.0** / 16.8% | **60.0** / 20.0% | **60.0** / 16.6% | **60.0** / 20.0% | **60.0** / 18.2% (1.4% main) / 120.6 MB |
| **One 3.2.4** | `gpu-3d` (`one/game` WebGPU/Metal) | **60.0** / 22.5% | **60.0** / 31.8% | **60.0** / 45.6% | **60.0** / 99.1% | 22.2 / 99.8% / 148.6 MB |
| **Expo 58.1.2** | `gpu-3d` (`expo-gl` GLES 3.0) | **60.0** / 12.3% | **60.0** / 10.5% | **60.0** / 10.6% | — | — |
| **NSH 0.9.0** | `2d-canvas` (`<Canvas>`) | **60.0** / 98.9% | **60.0** / 98.8% | — | — | — |
| **Whisker 0.18.1** | `views` (UI Views) | 3.1 / 98.7% | 0.2 / 99.7% | — | — | — |

## Key Findings

1. **Direct Metal (`UIKit`, `SwiftUI`, `NitroUI HybridView`) and Exact3 (`exact-game-cubes-bench` via `exact-apple-world` / `exact-gpu-metal`)** all hold locked **120.0 fps** (M1 iPad Pro) and **60.0 fps** (A13 iPhone SE) all the way through **250,000 instanced lit 3D cubes (3,000,000 triangles/frame)**. Exact3's Rust+WGSL→baked-MSL world runs on a dedicated render thread with just **2.2% (iPad) / 1.4% (SE) main-thread CPU**.
2. **One 3.2.4 (`one/game` WebGPU/Metal)** holds locked 120/60 fps through **100,000 cubes** (`59.3%` iPad / `99.1%` SE CPU) and cracks at **250,000 cubes** (`75.0 fps` iPad / `22.2 fps` SE, 99% CPU).
3. **Expo (`expo-gl`)** holds locked 120/60 fps through `50,000` cubes (`10.7%` CPU).
4. **Without a 3D GPU surface**, CPU projection hits a wall early: **NSH's 2D `<Canvas>`** caps at `57.9 fps` (`175.9%` CPU) at `5,000` cubes on iPad, while **Whisker's UI Views** fall to `4.2 fps` at `1,000` cubes and `0.3 fps` at `5,000`.
