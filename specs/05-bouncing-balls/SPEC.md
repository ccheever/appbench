# App 05 — Bouncing Balls (`05-bouncing-balls`)

Reactive per-frame UI view-tree mutation stress test modeled on the classic bouncing-balls benchmark. Measures how each framework handles updating `N` independent circular UI views every display frame (`60 Hz` / `120 Hz`) across variable ball counts (`N = 100, 250, 500, 1000, 2000`).

## Purpose

Unlike virtualized list scrolling (`03-heavy-list`), where only a handful of rows enter/exit per frame, `05-bouncing-balls` mutates the position of **every visible view on every frame**. It directly stresses:

- Reactive state reconciliation / view-tree diffing per frame
- Layout / transform propagation across `N` sibling views
- Main-thread frame budget (`8.33 ms` at 120 Hz, `16.67 ms` at 60 Hz)
- CPU usage (`%`), memory footprint (`MiB`), and missed frames

## Rules (No Canvas Cheating)

1. **Real UI views only:** Every ball MUST be an individual UI view (`UIView`, SwiftUI `Circle`/view, Exact3 `box`, React Native `<View>`, NitroUI `<View>`, NSH `<View>`, One `<div>`, Whisker `view`) positioned inside the arena container. Drawing all balls onto a single 2D/GPU canvas or Metal surface is **not** allowed for this benchmark (GPU rendering is measured separately in `06-graphics-cubes`).
2. **Identical deterministic physics:**
   - Arena occupies the full viewport below a 48 pt top status bar (showing ball count `N` and quick-select buttons `100 / 250 / 500 / 1000 / 2000`).
   - Deterministic PRNG (Mulberry32 / LCG with seed `49975`):
     - `next()`: `s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296`
   - For ball `i` in `0 ..< N`:
     - Diameter `d = 28 + floor(next() * 24)` (`28..51 pt`, radius `14..25.5 pt`)
     - Initial `x = next() * (arenaW - d)`, `y = next() * (arenaH - d)`
     - Initial speed `spd = 90 + next() * 170` (`90..260 pt/s`), angle `ang = next() * 2 * PI`
     - `vx = cos(ang) * spd`, `vy = sin(ang) * spd`
     - Color from 8-color vibrant palette: `["#EF476F", "#F78C6B", "#FFD166", "#06D6A0", "#118AB2", "#8338EC", "#FF5CA8", "#3A86FF"]` (`palette[i % 8]`)
   - Per frame (`dt` clamped to `<= 0.033 s`, or fixed `1/60` if timer-driven):
     - `x += vx * dt`, `y += vy * dt`
     - Wall bounce: if `x < 0` -> `x = 0, vx = abs(vx)`; if `x > arenaW - d` -> `x = arenaW - d, vx = -abs(vx)`; same for `y` and `arenaH - d`.
3. **Variable `N`:**
   - Default `N = 250`.
   - Reads `BENCH_BALLS` environment variable on launch when present (e.g. `100`, `250`, `500`, `1000`, `2000`).
   - Top bar also provides interactive preset buttons (`100`, `250`, `500`, `1000`, `2000`) for manual inspection.

## Test IDs

- `arena` — Full-screen bouncing-balls arena container.
- `ball-0` — First circular ball view inside `arena`.

## Measurement Protocol

Uses the shared `probe.dylib` in `BENCH_SCENARIO=still` mode (`BENCH_SAMPLE=0`, `BENCH_DELAY=3`):
- 3 s warm-up, then 10 s measured `CADisplayLink` capture.
- Sweep `BENCH_BALLS` across `100`, `250`, `500`, `1000` (and `2000` for frameworks maintaining `>= 30 fps` at `1000`).
- Metrics recorded per `(device, framework, N)`:
  - `fps` (effective achieved frame rate)
  - `missedFrames` (frames with `dt > 1.5 * targetFrameMs`)
  - `busyMs` (mean main-thread busy time per frame)
  - `procCpuPct` (total process CPU %, `cpuMsPerSec / 10`)
  - `mainCpuPct` (main-thread CPU %, `mainCpuMsPerSec / 10`)
  - `peakMemMiB` / `endMemMiB` (`phys_footprint`)
