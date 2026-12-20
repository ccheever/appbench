# Contributing to AppBench

We welcome contributions from framework authors, performance engineers, and community experts — especially **Framework Manifest confirmations**, **Starter Template audits**, and **Tier 4 (`maintainer-ref` / `community-ref`) reference implementations**.

## Developer Certificate of Origin (DCO)

AppBench uses the **Developer Certificate of Origin (DCO 1.1)** instead of a CLA. Every commit must include a `Signed-off-by` line (`git commit -s`):

```text
Signed-off-by: Your Name <you@example.com>
```

## Submitting a Tier 4 Reference Implementation

1. Target a `tracked` framework in `frameworks/<id>/framework.json` using its **exact pinned public release version**.
2. Place your implementation in `apps/<app>/<framework>/maintainer-ref/` (if authored or endorsed by the framework's maintainers) or `apps/<app>/<framework>/community-ref/`.
3. Include `SUBMISSION.json` with contributor affiliation, license confirmation, self-reported author-hours, and build command.
4. Confirm your build obeys all Tier 4 guardrails in [`METHODOLOGY.md`](./METHODOLOGY.md#tier-4-hard-guardrails):
   - Uses only public, App Store / Play Store compliant APIs on the pinned public SDK release.
   - Single binary runs *all* metrics for that cell.
   - Passes both the public spec and rotated season parameters against `fixture-server`.
   - Achieves `≥ 90%` correctness (100% P0 journeys) and `≥` the framework's Tier 3 correctness score.
5. **Review SLA:** AppBench maintainers review Tier 4 PRs within **14 calendar days**. Any rejection cites the exact failing automated or rubric gate.

## Onboarding or Updating a Framework

1. Open a PR adding or updating `frameworks/<id>/framework.json` with canonical repo URL, package/SDK ID, license SPDX + benchmark-clause verification, and supported platforms.
2. Provide a **Release-plumbing-only** starter template under `frameworks/<id>/starter/` (signing, bundle ID, CLI Release build, `fixture-server` URL injection, root test ID — zero pre-wired UI idioms or caches).
3. Request `CODEOWNERS` entry for `frameworks/<id>/` and `apps/*/<id>/maintainer-ref/**`.

## Reporting Methodology Issues

Open a GitHub issue tagged `methodology-dispute` citing the specific run ID, framework, and receipt artifact. All rulings and corrections are logged publicly in `METHODOLOGY.md`.
