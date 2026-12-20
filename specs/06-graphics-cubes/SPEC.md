# App 06 — Graphics Cubes (`06-graphics-cubes`)

GPU / 3D graphics stress test rendering `N` rotating, perspective-projected, directional-lit 3D cubes arranged in a 3D lattice (`N = 250, 1000, 2500, 5000`).

## Purpose

Measures how each framework exposes hardware-accelerated 3D / GPU rendering on iOS (Metal, WebGPU, SceneKit, custom GPU surfaces, or 2D canvas fallbacks) under escalating instance/draw-call/triangle counts:

- **Tier `gpu-3d`:** Native hardware 3D rendering (Metal `MTKView`, Exact3 `game/3d` Metal `world`, One `one/game` WebGPU/Metal, Expo `expo-gl` / Skia, etc.) with real depth buffering and directional lighting (`12` triangles × `N` cubes = `3,000` to `60,000` triangles/frame).
- **Tier `2d-canvas` / `views`:** For frameworks without a built-in 3D GPU shader surface, renders projected lit 3D cube faces via the framework's native 2D canvas or view layer, clearly labeled by tier.

## Deterministic Scene

- Camera at `(0, 0, -camDist)` looking at origin, `fovY = 50°`, near `0.1`, far `500`.
- `N` unit cubes placed in a centered 3D cubic lattice (`side = ceil(cbrt(N))`, spacing `2.4`), each rotating continuously at deterministic per-cube angular velocity `wx = 0.6 + (i % 7) * 0.17`, `wy = 0.8 + (i % 5) * 0.21`.
- Directional key light `normalize(0.5, 0.8, -0.6)` + `0.25` ambient, 8-color vibrant palette (`palette[i % 8]`).
- Top 48 pt HUD overlay showing framework name, tier, active `N`, and quick-select buttons (`250 / 1000 / 2500 / 5000`).
- Reads `BENCH_CUBES` environment variable on launch (default `1000`).

## Test IDs

- `cubes-canvas` — Primary 3D rotating cubes viewport surface.

## Measurement Protocol

Uses `probe.dylib` in `BENCH_SCENARIO=still` mode (`BENCH_SAMPLE=0`, `BENCH_DELAY=3`) across `BENCH_CUBES = 250, 1000, 2500, 5000` on both M1 iPad Pro (120 Hz) and A13 iPhone SE Red (60 Hz).
