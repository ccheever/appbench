# App #3: Heavy List (`03-heavy-list`) — Frozen Benchmark Spec

**App ID:** `03-heavy-list`
**Spec Version:** `1.0.0`
**Wave:** 2 (iOS Physical Hardware 120 Hz + 60 Hz & Web)
**Primary Stress Axes:** 10,000 variable-height rich social/messaging feed rows (`110–650 pt`), 104 distinct bundled JPEGs decoded & downsampled off the main thread, 120 Hz ProMotion fling smoothness (`±1k..24k pt/s`), speed-ladder breakdown ceiling (`±3k..96k pt/s`), random teleport jump settle latency, main-thread vs. full-process CPU efficiency, physical memory footprint (`phys_footprint`), and zero blanking.

---

## 1. Determinism & Anti-Cheat Contract

Every conforming build MUST:
1. Bundle the deterministic 10,000-message feed (`messages.json`, seed `49975`) and all 104 distinct JPEGs (`avatar-00..19.jpg`, `photo-00..59.jpg`, `link-00..23.jpg`) directly inside the Release app bundle — zero network variance during scroll measurement.
2. Render all 10,000 messages in index order (`m0` at top) using the framework's idiomatic virtualized list primitive (`UI.VirtualList` in One, `<List>` in NSH, `List` in Whisker, `<List>` + `ListDataSource` in NitroUI, `UICollectionView` in UIKit, `List` + `ForEach` in SwiftUI, `@expo/ui` `List` or `LegendList` in Expo, `list virtualized=true` in Exact3).
3. Expose exactly one primary vertical `UIScrollView` (on iOS) spanning the feed viewport so the external `CADisplayLink` scroll probe (`probe.dylib`) drives every framework identically.
4. Never skip optional card subtrees, shrink image decode resolution below target display points × screen scale, or substitute cheap dummy views. Any genuine framework capability gap MUST be documented explicitly in the port's `README.md`.

---

## 2. Screen & Row Specification

### 2.1 Top Header Bar (fixed above list, 48 pt)
- Left: `"Heavy list"` (`17 pt` semibold `#000000`)
- Right: `"10000 messages"` (`13 pt` regular `#8E8E93`)
- Bottom border: `0.5 pt` `#E5E5EA` hairline; white `#FFFFFF` background.

### 2.2 Virtualized List (`testId="messages"`, 10,000 rows)
Each row (`testId="row-<id>"`, starting with `row-m0`) has `12 pt` vertical padding, `16 pt` horizontal padding, white `#FFFFFF` background, a `0.5 pt` `#E5E5EA` hairline inset `68 pt` from the left, and a horizontal layout:
1. **Avatar (left, `40×40 pt`):** Circle (`borderRadius = 20`), `object-fit: cover`, `#E5E5EA` placeholder, downsampled off-main from bundled JPEG.
2. **Content column (flex 1, `12 pt` gap from avatar):**
   - **Header row:** Author name (`15 pt` semibold `#000000`, single-line ellipsis) + `6 pt` gap + relative time (`"3m ago"` / `"2h ago"` / `"4d ago"`, `13 pt` `#8E8E93`, `nowrap`).
   - **Optional Quote card (`1,451 / 10,000` rows):** `6 pt` top margin, `#F2F2F7` background, `8 pt` radius, `8 pt` padding, `3 pt` `#C7C7CC` left accent border; author (`13 pt` semibold `#3C3C43`) + excerpt (`13 pt` `#3C3C43`, 2-line clamp with ellipsis).
   - **Body text (all rows):** `6 pt` top margin, `16 pt` `#000000` multi-line wrapped message body (including multilingual/emoji runs).
   - **Optional Photo grid (`2,219 / 10,000` rows):** `8 pt` top margin, `12 pt` rounded clipped container, `#E5E5EA` placeholder, `cover` crop:
     - 1 photo: full column width × `200 pt` (or aspect capped at `320 pt`)
     - 2+ photos: side-by-side `4 pt` gap (`160 pt` height per tile)
   - **Optional Link card (`1,194 / 10,000` rows):** `8 pt` top margin, `0.5 pt` `#D1D1D6` border, `12 pt` radius, clipped; full-width `140 pt` thumbnail image + `10 pt` padded metadata: site (`12 pt` `#8E8E93`), title (`15 pt` semibold `#000000`, 2-line clamp), description (`13 pt` `#3C3C43`, 2-line clamp).
   - **Optional Reaction chips (`3,484 / 10,000` rows):** `8 pt` top margin, wrapping row (`6 pt` gap), pill buttons (`28 pt` height, `10 pt` horizontal padding, `14 pt` radius, `#F2F2F7` fill, `14 pt` emoji + `13 pt` semibold `#3C3C43` count). Tapping a chip increments its count in app state (`m.id:emoji`) without resetting scroll position.

---

## 3. Physical-Hardware Probe Protocol (iOS)

Every Release `.app` bundle is signed with the shared development profile, embeds `Frameworks/probe.dylib` (`CADisplayLink` external black-box probe), and executes identical scripted sweeps on physical hardware at `Nominal` thermal state (`thermal == 0`):
- **`fling` (`sample=0`):** 2 s constant-speed sweeps at `±1k, ±3k, ±6k, ±12k, ±24k pt/s` (24 s total). Captures FPS, late frames/s, max frame time, main run-loop `busy ms/f`, process CPU (`ms/s`), main-thread CPU (`ms/s`), and `phys_footprint` peak/end MB.
- **`fling-b` (`sample=4`):** Quarter-scale pixel blank-band sampling across the full 24 s sweep (`blankFrames / sampledFrames`).
- **`ladder` (`sample=0`):** Escalating `±3k, ±6k, ±12k, ±24k, ±48k, ±96k pt/s` sweep reporting breaking point (`fps < 110` on 120 Hz / `< 55` on 60 Hz).
- **`jump` (`sample=1`):** 10 instantaneous absolute jumps across the 10,000-row range, measuring median (`p50`) and worst (`max`) ms to first blank-free frame.
- **`rest` (`sample=0`):** 10 s settled idle measurement (CPU & memory floor).
