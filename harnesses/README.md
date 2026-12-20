# Measuring the applications

The physical iOS runs used release builds and a common display-link probe. This repository includes the [probe source](ios/probe/probe.m) from Exact’s public release. The original results do not identify the precise probe binary. Use the dated measurements to inspect those runs and record the probe revision when making new ones.

## Build an example

On an Apple silicon Mac with Xcode and the iOS SDK, run these commands from the repository root.

```sh
bash harnesses/ios/probe/build.sh
bash apps/05-bouncing-balls/uikit-ios/bench/build.sh
```

The first command builds device and simulator libraries. The second builds an unsigned UIKit device app. For a measurement build, embed the device library as `Frameworks/probe.dylib` in your test target, link it with the app, and sign both with your development identity. Use the same settings across ports.

Set `BENCH_OUT` to a filename under the app’s Documents directory. Select `BENCH_SCENARIO=still` for animation, `fling` for scrolling, `ladder` for the speed sweep, or `jump` for settling time. Use `BENCH_SAMPLE=0` for timing and run a separate pass with `4` for blank bands or `1` for jumps. Follow each [specification](../specs/) for the workload and record the device, OS, thermal state and app revision. Collect the JSON output after each run.

## Prepare list fixtures

Use Python with Pillow 11.3.0. Extra Heavy also uses Xcode, the Metal toolchain and third-party fonts and animation sources. Run the steps for the workload you need.

```sh
python3 fixture-server/heavy-list/gen.py
(cd fixture-server/heavy-list/data && shasum -a 256 -c --quiet ../data.sha256)
bash apps/03-heavy-list/uikit-ios/bench/build.sh
```

```sh
bash fixture-server/extra-heavy/fetch-fonts.sh
bash fixture-server/extra-heavy/fetch-lottie.sh
python3 fixture-server/extra-heavy/gen.py
(cd fixture-server/extra-heavy/data && shasum -a 256 -c --quiet ../data.sha256)
```

For Shop, run `bun fixture-server/src/choppy-lte-cli.ts` after generating the Extra Heavy media. Set `SHOP_BASE_URL` to an address the device can reach and supply the same URL to the app. The server defaults to port 8891. Use `SHOP_PROFILE=smooth` or `SHOP_PROFILE=choppy-lte`.

## Pilot collectors

The [web](web/) and [macOS](macos/) collectors measure the pilot apps. Use `bun run fixture:serve` for their test data. The [iOS simulator collector](ios/ios-sim-collector.ts) is a diagnostic tool. Its output is excluded from published hardware results.
