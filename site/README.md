# Results website

Run `bun run site:build` to generate `site/dist/`. The main page uses the five dated iOS files. The pilot uses `results/latest.json`. Each deployment rebuilds both pages from the same commit.

Run `bun site/verify-site.ts` with Chrome installed, or set `APPBENCH_CHROMIUM_PATH` to a Chromium executable. The check serves the build on a local port, opens both device views and each workload, compares the downloads with the source JSON and checks the pilot filters, plots and receipt viewer. Set `APPBENCH_TEST_URL` to the deployed site URL with a trailing slash to check the live site.
