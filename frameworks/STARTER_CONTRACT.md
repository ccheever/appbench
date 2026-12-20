# AppBench Starter Templates (Release-Plumbing-Only Contract)

Every `tracked` framework starter lives at `frameworks/<id>/starter/` and obeys **METHODOLOGY.md §3**:

1. **Plumbing only:** Contains only project manifest, Release signing/build configuration, CLI build script, `APPBENCH_FIXTURE_BASE_URL` / `APPBENCH_RUN_NONCE` env injection, and a bare empty root container exposing the spec's root accessibility/test ID.
2. **Zero pre-wired idioms:** Must NOT pre-install or pre-wire image caches, virtualized list packages, router boilerplate, state stores, or performance tricks. Builder models (Tiers 1–3) and human experts (Tier 4) start from an even, auditable floor.
3. **Public audit before Season freeze:** Once verified to build a clean signed Release artifact from CLI and audited for plumbing-only neutrality, flip `"plumbingOnlyAudited": true` in `frameworks/<id>/framework.json`.
