# App 04 — Extra Heavy Feed (`04-extra-heavy`)

Heterogeneous 3,000-row virtualized feed benchmark adapted from Exact2's `bench/extra-heavy` specification, combining **19 distinct row kinds** in a single ~1.4 M pt vertical scroll view:

- **Rich media & graphics:** high-res `photo` (1600 px JPEGs), `thumbs` (photo grids), `shader` (live GPU shader over photo), `canvas` (custom 2D drawings), `svg` (vector charts & illustrations), `video` (muted autoplay H.264 `.mp4`), `motion` (animated GIF/WebP/Lottie), `glass` (translucent glass over photos), `carousel` (nested horizontal photo strips)
- **Rich text & typography:** `markdown` (formatted headings, lists, blockquotes), `code` (syntax-styled blocks), `intl` (Arabic RTL, CJK, Devanagari, Thai, emoji), `typeface` (10 bundled `.ttf` fonts), `live` (1 Hz ticking counters & rings), `thread` (dynamic-height expandable replies)
- **Embedded native surfaces:** `map` (map region preview), `webview` (embedded HTML cards)
- **Nested virtualized lists (extreme stress test):**
  - `filmstrip` (500 rows, every 6th row): horizontal virtualized strip of 2,000 thumbnails
  - `inbox` (250 rows, every 12th row): 400 pt vertical virtualized list of 1,000 messages

## Capability Transparency

Frameworks implement every row kind supported by their native runtime primitives. Any unsupported native surface (e.g., native MapKit, WKWebView, Lottie, or custom GPU shader) is rendered as a faithful structured placeholder with identical height and clearly documented in the results table (`kindsNative / 19`).

## Test IDs

- `xheavy-feed` — Primary 3,000-row 19-kind virtualized feed scroll view.

## Measurement Protocol

Uses `probe.dylib` on both 120 Hz M1 iPad Pro and 60 Hz A13 iPhone SE Red:
- `fling` (`sample=0`, `sample=4` for blank frames) — 24 s ±1k..24k pt/s
- `ladder` (`sample=0`, `sample=4`) — 28 s ±3k..96k pt/s
- `jump` (`sample=1`) — 10 absolute random jumps across the 3,000-row feed
- `rest` (`sample=0`) — 10 s idle live-tick cost
