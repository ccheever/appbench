import { app, BrowserWindow, Menu } from "electron";
import { join } from "node:path";

const fixtureBaseUrl = process.env.APPBENCH_FIXTURE_BASE_URL ?? "http://127.0.0.1:4747";
const runNonce = process.env.APPBENCH_RUN_NONCE ?? "dev-local";
const MAX_WINDOWS = 3;

function createWindow() {
  if (BrowserWindow.getAllWindows().length >= MAX_WINDOWS) return;
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    minWidth: 520,
    minHeight: 420,
    title: "PocketLaunch",
    webPreferences: {
      preload: join(import.meta.dirname, "preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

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
