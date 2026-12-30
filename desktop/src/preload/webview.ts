import { contextBridge, ipcRenderer } from "electron";

const ALLOWED_WEBVIEW_COMMANDS = new Set([
  // 通用
  "TOGGLE_SHOW_IMG",
  "SAVE_FONT_SIZE",
  "SAVE_SCROLL_POSITION",
  "WEREAD_SAVE_SCROLL_POSITION",
  // 微信读书
  "WEREAD_GET_SHELF",
  "WEREAD_OPEN_BOOK",
  "WEREAD_GET_CHAPTER",
  "WEREAD_GET_CATALOG",
  "WEREAD_GET_PROGRESS",
  "WEREAD_GET_UNDERLINES",
  "WEREAD_GET_BEST_THOUGHTS",
  "WEREAD_LIKE_THOUGHT",
  "WEREAD_ADD_THOUGHT",
  "WEREAD_ADD_UNDERLINE",
  "WEREAD_REMOVE_UNDERLINE",
  "WEREAD_READ_SESSION_START",
  "WEREAD_READ_SESSION_SKIPPED",
  "WEREAD_READ_SESSION_STOP",
  "WEREAD_READ_ACTIVITY",
  // X
  "GETDATA",
  "GET_MY_USER_INFO",
  "GET_TRANSLATION",
  "GETCOMMENT",
  "GETUSERBLOG",
  "GETLONGTEXT",
  "GETUSERBYNAME",
  "GETSEARCH",
  "GETFOLLOW",
  "GETCANCELFOLLOW",
  "GETSETLIKE",
  "GETCANCELLIKE",
  "GETCREATECOMMENTS",
  "GETCREATEREPOST",
  "GETFOLLOWING",
  "GETUPLOADIMGURL",
  "GETNEWBLOGRESULT",
  "X_DOWNLOAD_IMAGE",
]);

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
    if (window.location.protocol !== "touchfish:") return;
    if (!message || typeof message !== "object") return;
    const record = message as Record<string, unknown>;
    if (typeof record.command !== "string" || !ALLOWED_WEBVIEW_COMMANDS.has(record.command)) {
      return;
    }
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
  if (window.location.protocol !== "touchfish:") return;
  window.postMessage(message, window.location.origin);
});

contextBridge.exposeInMainWorld("acquireVsCodeApi", () => vsCodeApiShim);
