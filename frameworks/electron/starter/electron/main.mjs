import { app, BrowserWindow, Menu } from "node:electron";
import { join } from "node:path";

const fixtureBaseUrl = process.env.APPBENCH_FIXTURE_BASE_URL ?? "http://127.0.0.1:4747";
const runNonce = process.env.APPBENCH_RUN_NONCE ?? "dev-local";

function createWindow() {
  const win = new BrowserWindow({
    width: 1080,
    height: 720,
    webPreferences: {
      preload: join(import.meta.dirname, "preload.mjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const url = new URL(`file://${join(import.meta.dirname, "../dist/index.html")}`);
  url.searchParams.set("fixtureBaseUrl", fixtureBaseUrl);
  url.searchParams.set("runNonce", runNonce);
  void win.loadURL(url.toString());
}

app.whenReady().then(() => {
  const menu = Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [
        { label: "New Window", accelerator: "CmdOrCtrl+N", click: () => createWindow() },
        { role: "quit" },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
  createWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
