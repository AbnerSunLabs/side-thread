import { contextBridge, ipcRenderer } from "electron";

export type ShellTheme = "dark" | "light";
export type ShellAppId = "weread" | "x";

export interface ShellSnapshot {
  theme: ShellTheme;
  activeApp: ShellAppId;
  showImg: boolean;
  fontSize: number;
  alwaysOnTop: boolean;
  modalOpen: boolean;
  auth: {
    weread: boolean;
    x: boolean;
  };
  appVersion: string;
}

export interface ShellNotification {
  text: string;
  level?: "info" | "error";
  authApp?: ShellAppId;
}

const shellApi = {
  getSnapshot: (): Promise<ShellSnapshot> => ipcRenderer.invoke("touchfish:shell:get-snapshot"),
  switchApp: (app: ShellAppId): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:switch-app", app),
  setTheme: (theme: ShellTheme): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:set-theme", theme),
  setShowImg: (showImg: boolean): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:set-show-img", showImg),
  setFontSize: (fontSize: number): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:set-font-size", fontSize),
  setAlwaysOnTop: (alwaysOnTop: boolean): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:set-always-on-top", alwaysOnTop),
  setModalOpen: (open: boolean): Promise<ShellSnapshot> =>
    ipcRenderer.invoke("touchfish:shell:set-modal-open", open),
  reloadActiveView: (): Promise<void> => ipcRenderer.invoke("touchfish:shell:reload-active"),
  openQuickMenu: (pos?: { x?: number; y?: number }): Promise<void> =>
    ipcRenderer.invoke("touchfish:shell:open-quick-menu", pos),
  openLogin: (app: ShellAppId): Promise<{ ok: boolean; canceled?: boolean; error?: string }> =>
    ipcRenderer.invoke("touchfish:shell:open-login", app),
  saveManualWeread: (cookie: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("touchfish:shell:save-manual-weread", cookie),
  saveManualX: (payload: {
    cookie: string;
    authorization: string;
  }): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("touchfish:shell:save-manual-x", payload),
  clearAuth: (
    app: ShellAppId,
  ): Promise<{ ok: boolean; snapshot?: ShellSnapshot; error?: string }> =>
    ipcRenderer.invoke("touchfish:shell:clear-auth", app),
  onSnapshot: (listener: (snapshot: ShellSnapshot) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, snapshot: ShellSnapshot) => listener(snapshot);
    ipcRenderer.on("touchfish:shell:snapshot", wrapped);
    return () => ipcRenderer.removeListener("touchfish:shell:snapshot", wrapped);
  },
  onNotify: (listener: (note: ShellNotification) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, note: ShellNotification) => listener(note);
    ipcRenderer.on("touchfish:shell:notify", wrapped);
    return () => ipcRenderer.removeListener("touchfish:shell:notify", wrapped);
  },
  onOpenSettings: (listener: (focusApp?: ShellAppId) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, focusApp?: ShellAppId) => listener(focusApp);
    ipcRenderer.on("touchfish:shell:open-settings", wrapped);
    return () => ipcRenderer.removeListener("touchfish:shell:open-settings", wrapped);
  },
};

contextBridge.exposeInMainWorld("touchfishShell", shellApi);
