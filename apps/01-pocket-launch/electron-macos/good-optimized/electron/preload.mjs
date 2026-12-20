import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("__APPBENCH_ENV__", {
  fixtureBaseUrl: process.env.APPBENCH_FIXTURE_BASE_URL ?? "http://127.0.0.1:4747",
  runNonce: process.env.APPBENCH_RUN_NONCE ?? "dev-local",
  fetchStatus: (initial) => ipcRenderer.invoke("pl:status", Boolean(initial)),
});
