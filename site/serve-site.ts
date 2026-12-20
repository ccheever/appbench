#!/usr/bin/env bun
import { existsSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";

const DIST = resolve(import.meta.dir, "dist");
const port = Number.parseInt(process.env.APPBENCH_SITE_PORT ?? "4848", 10);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
};

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    if (!rel) rel = "index.html";
    let target = join(DIST, rel);
    if (!existsSync(target) || statSync(target).isDirectory()) {
      target = join(DIST, "index.html");
    }
    if (!existsSync(target)) return new Response("Run `bun run site:build` first", { status: 404 });
    return new Response(Bun.file(target), {
      headers: { "content-type": MIME[extname(target)] ?? "application/octet-stream" },
    });
  },
});

console.log(`[appbench-site] serving ${DIST} at http://127.0.0.1:${server.port}`);
