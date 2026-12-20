# AppBench

[**Explore the results**](https://ccheever.github.io/appbench/) · [Web and macOS pilot](https://ccheever.github.io/appbench/pilot.html) · [Download measurements](results/) · [How to contribute](CONTRIBUTING.md)

AppBench compares implementations of the same applications across frameworks. Exact sponsors and operates the project. The December 2026 results are exploratory measurements of specific builds. Some use development versions. They do not establish a ranking of current releases.

## Physical iOS results

The December 10 run measured eight implementations on an M1 iPad Pro at 120 Hz and an A13 iPhone SE at 60 Hz. Select a workload, then switch devices to compare the same test.

| Workload | What changes | Evidence |
| --- | --- | --- |
| [Heavy List](https://ccheever.github.io/appbench/#b03/ipad) | Scroll and jump through 10,000 messages with 104 bundled photos. | [Apps](apps/03-heavy-list/) · [Spec](specs/03-heavy-list/SPEC.md) · [JSON](results/2026-12-10/03-heavy-list-physical-ios.json) |
| [Extra Heavy](https://ccheever.github.io/appbench/#b04/ipad) | Scroll a 3,000-row feed with 19 kinds of content. | [Apps](apps/04-extra-heavy/) · [Spec](specs/04-extra-heavy/SPEC.md) · [JSON](results/2026-12-10/04-extra-heavy-physical-ios.json) |
| [Bouncing Balls](https://ccheever.github.io/appbench/#b05/ipad) | Move up to 6,000 individual views every frame. | [Apps](apps/05-bouncing-balls/) · [Spec](specs/05-bouncing-balls/SPEC.md) · [JSON](results/2026-12-10/05-bouncing-balls-physical-ios.json) |
| [Graphics Cubes](https://ccheever.github.io/appbench/#b06/ipad) | Rotate up to 250,000 cubes. Compare implementations within a rendering tier. | [Apps](apps/06-graphics-cubes/) · [Spec](specs/06-graphics-cubes/SPEC.md) · [JSON](results/2026-12-10/06-graphics-cubes-physical-ios.json) |
| [Shop Choppy-LTE](https://ccheever.github.io/appbench/#b07/ipad) | Browse 500 products over smooth and impaired HTTP connections. | [Apps](apps/07-shop-choppy-lte/) · [Spec](specs/07-shop-choppy-lte/SPEC.md) · [JSON](results/2026-12-10/07-shop-choppy-lte-physical-ios.json) |

**How to read FPS.** The probe counts main-thread display callbacks. When work runs on another thread, callbacks can keep pace while visible content falls behind. Read frame rate alongside blank samples, CPU and memory. Check the implementation notes for substituted views and differences in workload coverage.

## Web and macOS pilot

[01 Pocket Launch](specs/01-pocket-launch/SPEC.md) and [02 Ever Cart](specs/02-ever-cart/SPEC.md) cover startup, loading, authoring and correctness. The [pilot archive](results/latest.json) contains 96 observations across web and macOS. Compare within a platform and authoring tier. The [season methodology](METHODOLOGY.md) describes the requirements for formal competition. This pilot and the iOS tests predate full qualification.

## Run locally

Use Bun 1.4.5 or later. The site builds from checked-in results without contacting a benchmark device or model provider.

```sh
bun install --frozen-lockfile
bun run validate
bun run typecheck
bun test
bun run site:build
bun run site:serve
```

Open [the local dashboard](http://127.0.0.1:4848/). See [site verification](site/) and [measurement instructions](harnesses/) for browser checks, fixture preparation and the iOS probe. The source snapshot includes the benchmark apps and shared tooling. Some ports require external SDKs, generated host projects, assets and local signing. The original device setup and build orchestration are not bundled.

## Licenses

AppBench code is available under [MIT](LICENSE-MIT) or [Apache 2.0](LICENSE-APACHE). The [results](results/) are available under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The iOS probe, list fixture generators and associated build helpers come from [Exact](https://github.com/expo/exact/tree/a3c3170bc5fadf910d883e1959493c0b7d20b15f/bench) under its [MIT license](LICENSE-EXACT). Inter has its [own license](fixture-server/extra-heavy/Inter-LICENSE). Third-party components retain their respective licenses.
