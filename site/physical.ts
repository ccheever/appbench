import { copyFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const devices = { ipad: "ipad-pro-m1-120hz", se: "iphone-se-2-60hz" };

// Heavy List predates the shared framework IDs and reports CPU in ms/s.
function heavyList(rows: any[]) {
  return Object.fromEntries(Object.entries(devices).map(([device, key]) => {
    const results = rows.map(row => {
      const m = row[key];
      return [row.frameworkId.split("-")[0], {
        fps: m.flingFps, maxDt: m.maxFrameMs, busy: m.busyMsPerFrame,
        cpu: Math.round(m.procCpuMsPerSec) / 10, mainCpu: Math.round(m.mainCpuMsPerSec) / 10,
        mem: m.memPeakMb, flingBlanks: m.flingBlankFrames, flingTotal: m.flingSampledFrames,
        ladderBlanks: m.ladderBlankFrames, ladderTotal: m.ladderSampledFrames, jumpP50: m.jumpP50Ms,
      }];
    });
    return [device, Object.fromEntries(results)];
  }));
}

export function buildPhysical(dist: string) {
  const date = "2026-12-10";
  const dir = join(import.meta.dir, "../results", date);
  const frameworks = JSON.parse(readFileSync(join(import.meta.dir, "frameworks.json"), "utf8"));
  const benchmarks: Record<string, unknown> = {};
  const files: Record<string, string> = {};
  for (const file of readdirSync(dir).filter(f => f.endsWith("-physical-ios.json")).sort()) {
    const run = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const app = run.appId ?? run.benchmark;
    const tab = "b" + app.slice(0, 2);
    if (file !== app + "-physical-ios.json" || run.date !== date || tab in files) {
      throw new Error("Unexpected receipt " + file);
    }
    const data = tab === "b03" ? heavyList(run.results) : run.devices;
    for (const device of Object.keys(devices)) {
      const rows = tab === "b03" ? data[device] : data[device].frameworks;
      for (const { id } of frameworks) {
        if (!rows[id]) throw new Error(`Missing ${id} for ${device} in ${file}`);
      }
    }
    files[tab] = file;
    benchmarks[tab] = data;
    copyFileSync(join(dir, file), join(dist, file));
  }
  if (Object.keys(files).join() !== "b03,b04,b05,b06,b07") throw new Error("Incomplete physical results");
  const template = readFileSync(join(import.meta.dir, "physical.html"), "utf8");
  const payload = JSON.stringify({ frameworks, files, ...benchmarks }).replaceAll("<", "\\u003c");
  writeFileSync(join(dist, "index.html"), template.replace("/* DATA */", () => payload));
}
