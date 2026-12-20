import { app, BrowserWindow, Menu, ipcMain, nativeTheme } from "electron";
import { join } from "node:path";

const fixtureBaseUrl = (process.env.APPBENCH_FIXTURE_BASE_URL ?? "http://127.0.0.1:4747").replace(/\/$/, "");
const runNonce = process.env.APPBENCH_RUN_NONCE ?? "dev-local";
const MAX_WINDOWS = 3;
const prefetch = new Map();

function fetchStatus() {
  return fetch(`${fixtureBaseUrl}/api/v1/pocket/status`, {
    headers: { "X-AppBench-Run-Nonce": runNonce, Accept: "application/json" },
    cache: "no-store",
  })
    .then(async (r) => ({ ok: r.ok, status: r.status, data: r.ok ? await r.json() : null }))
    .catch((e) => ({ ok: false, status: 0, data: null, error: String(e?.message ?? e) }));
}

ipcMain.handle("pl:status", (e, initial) => {
  const id = e.sender.id;
  if (initial && prefetch.has(id)) {
    const p = prefetch.get(id);
    prefetch.delete(id);
    return p;
  }
  return fetchStatus();
});

function createWindow() {
  if (BrowserWindow.getAllWindows().length >= MAX_WINDOWS) return;
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 520,
    minHeight: 420,
    title: "PocketLaunch",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#111318" : "#f5f6f8",
    webPreferences: {
      preload: join(import.meta.dirname, "preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  const id = win.webContents.id;
  prefetch.set(id, fetchStatus());
  win.on("closed", () => prefetch.delete(id));

  const url = new URL(`file://${join(import.meta.dirname, "../dist/index.html")}`);
  url.searchParams.set("fixtureBaseUrl", fixtureBaseUrl);
  url.searchParams.set("runNonce", runNonce);
  void win.loadURL(url.toString());
}

app.whenReady().then(() => {
  const menu = Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    {
      label: "File",
      submenu: [
        { label: "New Window", accelerator: "CmdOrCtrl+N", click: () => createWindow() },
        { role: "close" },
        { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
  ]);
  Menu.setApplicationMenu(menu);
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
