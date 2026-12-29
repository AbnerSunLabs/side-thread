import { contextBridge, ipcRenderer } from "electron";

let cachedState: unknown;
const STATE_STORAGE_KEY = "touchfish_webview_state";

try {
  const saved = window.localStorage.getItem(STATE_STORAGE_KEY);
  if (saved) cachedState = JSON.parse(saved);
} catch {
  cachedState = undefined;
}

const vsCodeApiShim = {
  postMessage(message: unknown) {
    if (!message || typeof message !== "object") return;
    const record = message as Record<string, unknown>;
    if (typeof record.command !== "string" || !record.command) return;
    ipcRenderer.send("touchfish:webview:message", {
      command: record.command,
      payload: record.payload,
      uuid: typeof record.uuid === "string" ? record.uuid : undefined,
    });
  },
  getState() {
    return cachedState;
  },
  setState<T>(newState: T): T {
    cachedState = newState;
    try {
      window.localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify(newState));
    } catch {
      // 忽略存储配额异常
    }
    return newState;
  },
};

ipcRenderer.on("touchfish:webview:reply", (_event, message: unknown) => {
  window.postMessage(message, window.location.origin);
});

contextBridge.exposeInMainWorld("acquireVsCodeApi", () => vsCodeApiShim);
