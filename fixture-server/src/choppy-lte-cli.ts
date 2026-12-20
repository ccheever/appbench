#!/usr/bin/env bun
import { startShopChoppyServer, type ShopProfile } from "./choppy-lte";

const port = Number(process.env.SHOP_PORT ?? 8891);
const publicBaseUrl = process.env.SHOP_BASE_URL ?? `http://127.0.0.1:${port}`;
const mediaDir = process.env.SHOP_MEDIA_DIR ?? "fixture-server/extra-heavy/data/images";
const videoDir = process.env.SHOP_VIDEO_DIR ?? "fixture-server/extra-heavy/data/video";
const initialProfile = (process.env.SHOP_PROFILE as ShopProfile) ?? "smooth";

const srv = startShopChoppyServer({
  port,
  hostname: "0.0.0.0",
  publicBaseUrl,
  mediaDir,
  videoDir,
  initialProfile,
});

console.log(`Shop Choppy-LTE server listening on 0.0.0.0:${srv.port} (public=${publicBaseUrl}, profile=${initialProfile})`);
