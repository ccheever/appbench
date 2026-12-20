#!/usr/bin/env bun
import { resolve } from "node:path";
import { startFixtureServer, type NetworkProfileName } from "./server";
import type { SeasonFixtureConfig } from "./generators";

const seasonId = process.env.APPBENCH_SEASON ?? "v2026.Q4";
const port = Number.parseInt(process.env.APPBENCH_FIXTURE_PORT ?? "4747", 10);
const hostname = process.env.APPBENCH_FIXTURE_HOST ?? "127.0.0.1";
const profile = (process.env.APPBENCH_NET_PROFILE ?? "none") as NetworkProfileName;

const seasonPath = resolve(import.meta.dir, `../../seasons/${seasonId}.json`);
const raw = await Bun.file(seasonPath).json();

const seasonConfig: SeasonFixtureConfig = {
  seasonId: raw.seasonId,
  catalogSeed: raw.rotatedParameters.catalogSeed,
  fixedClockIso: raw.rotatedParameters.fixedClockIso,
  everCart: raw.rotatedParameters.everCart,
  pocketLaunch: raw.rotatedParameters.pocketLaunch,
};

const handle = startFixtureServer({
  port,
  hostname,
  seasonConfig,
  defaultProfile: profile,
});

console.log(
  `[appbench-fixture-server] listening on ${handle.baseUrl} (season=${seasonConfig.seasonId}, profile=${profile})`,
);

process.on("SIGINT", () => {
  handle.stop();
  process.exit(0);
});
