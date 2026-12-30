import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import {
  app,
  BrowserWindow,
  ipcMain,
  protocol,
  safeStorage,
  screen,
  shell,
  WebContentsView,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from "electron";
import {
  createElectronCipherAdapter,
  DesktopStore,
  validateWereadCookie,
  validateXCredential,
  type DesktopAppId,
  type DesktopTheme,
  type WindowBounds,
} from "./secretStore";
import {
  BOOTSTRAP_SCRIPT_PATH,
  buildBootstrapScript,
  getMimeType,
  getWebviewCsp,
  injectDesktopHtml,
  resolveStaticAssetPath,
  THEME_STYLE_PATH,
} from "./protocol";
import { openWereadLoginWindow, openXLoginWindow } from "./authWindow";
import { installAppMenu } from "./menu";
import { WereadDesktopService, type WebviewMessage } from "../services/wereadService";
import { XDesktopService } from "../services/xService";
import { downloadXImageWithSaveDialog } from "../services/imageDownload";

const RAIL_WIDTH = 48;
const TOPBAR_HEIGHT = 38;
const PROTOCOL_SCHEME = "touchfish";

const WEREAD_ALLOWED_COMMANDS = new Set([
  "TOGGLE_SHOW_IMG",
  "SAVE_FONT_SIZE",
  "WEREAD_SAVE_SCROLL_POSITION",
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
]);

const X_ALLOWED_COMMANDS = new Set([
  "TOGGLE_SHOW_IMG",
  "SAVE_FONT_SIZE",
  "SAVE_SCROLL_POSITION",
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

app.setName("TouchFish");

protocol.registerSchemesAsPrivileged([
  {
    scheme: PROTOCOL_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function clampWindowBoundsToDisplays(bounds: WindowBounds): WindowBounds {
  const displays = screen.getAllDisplays();
  if (bounds.x === undefined || bounds.y === undefined || displays.length === 0) {
    return bounds;
  }

  const fitsAny = displays.some(({ workArea }) => {
    const overlapX =
      Math.min(bounds.x! + bounds.width, workArea.x + workArea.width) -
      Math.max(bounds.x!, workArea.x);
    const overlapY =
      Math.min(bounds.y! + bounds.height, workArea.y + workArea.height) -
      Math.max(bounds.y!, workArea.y);
    return overlapX >= 120 && overlapY >= 120;
  });

  if (fitsAny) return bounds;
  const primary = screen.getPrimaryDisplay().workArea;
  return {
    width: Math.min(bounds.width, primary.width),
    height: Math.min(bounds.height, primary.height),
    x: primary.x + Math.max(0, Math.round((primary.width - bounds.width) / 2)),
    y: primary.y + Math.max(0, Math.round((primary.height - bounds.height) / 2)),
  };
}

class TouchFishDesktopApp {
  private store!: DesktopStore;
  private mainWindow: BrowserWindow | null = null;
  private wereadView: WebContentsView | null = null;
  private xView: WebContentsView | null = null;
  private wereadService!: WereadDesktopService;
  private xService!: XDesktopService;
  private modalOpen = false;
  private themeCss = "";
  private boundsSaveTimer: NodeJS.Timeout | null = null;
  private lastAuthNotifyAt: Record<DesktopAppId, number> = { weread: 0, x: 0 };
  private authGeneration: Record<DesktopAppId, number> = { weread: 0, x: 0 };
  private activeLoginWindow: Record<DesktopAppId, BrowserWindow | null> = {
    weread: null,
    x: null,
  };
  private loginInProgress: Record<DesktopAppId, boolean> = {
    weread: false,
    x: false,
  };
  // 按文档代次控制页面 IPC 资格：切号前同步吊销旧文档，仅新加载的 epoch 文档可通行
  private viewAuthEpoch: Record<DesktopAppId, number> = { weread: 1, x: 1 };
  private viewAuthorized: Record<DesktopAppId, boolean> = { weread: false, x: false };
  private isQuitting = false;

  private get distRoot(): string {
    return __dirname;
  }

  private getAppStaticRoot(target: DesktopAppId): string {
    return path.join(this.distRoot, "webviews", target);
  }

  private getShellHtmlPath(): string {
    return path.join(this.distRoot, "shell", "index.html");
  }

  private getShellFileUrl(): string {
    return pathToFileURL(this.getShellHtmlPath()).href;
  }

  private getViewUrl(target: DesktopAppId, epoch: number): string {
    return `${PROTOCOL_SCHEME}://${target}/index.html?epoch=${epoch}`;
  }

  private isFrameAuthorizedForApp(target: DesktopAppId, frameUrl: string): boolean {
    if (!this.viewAuthorized[target]) return false;
    try {
      const parsed = new URL(frameUrl);
      if (parsed.protocol !== `${PROTOCOL_SCHEME}:` || parsed.hostname !== target) {
        return false;
      }
      return parsed.searchParams.get("epoch") === String(this.viewAuthEpoch[target]);
    } catch {
      return false;
    }
  }

  private getSnapshot() {
    const prefs = this.store.getPreferences();
    return {
      theme: prefs.theme,
      activeApp: prefs.activeApp,
      showImg: prefs.showImg,
      fontSize: prefs.fontSize,
      alwaysOnTop: prefs.alwaysOnTop,
      modalOpen: this.modalOpen,
      auth: this.store.getAuthStatus(),
      appVersion: app.getVersion(),
    };
  }

  private broadcastSnapshot() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    this.mainWindow.webContents.send("touchfish:shell:snapshot", this.getSnapshot());
  }

  private notifyShell(text: string, level: "info" | "error" = "info", authApp?: DesktopAppId) {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    this.mainWindow.webContents.send("touchfish:shell:notify", {
      text,
      level,
      authApp,
    });
  }

  private notifyAuthRequired(target: DesktopAppId, reason?: string) {
    const now = Date.now();
    if (now - this.lastAuthNotifyAt[target] < 3000) return;
    this.lastAuthNotifyAt[target] = now;
    const label = target === "weread" ? "微信读书" : "X";
    this.notifyShell(reason || `请先登录${label}`, "error", target);
  }

  private sendToView(target: DesktopAppId, message: WebviewMessage) {
    const view = target === "weread" ? this.wereadView : this.xView;
    if (!view || view.webContents.isDestroyed()) return;
    view.webContents.send("touchfish:webview:reply", message);
  }

  /**
   * 切号/登出前同步吊销旧文档 IPC 资格并递增 epoch，返回新 epoch 供后续重载使用。
   */
  private revokeViewAuthSynchronously(target: DesktopAppId): number {
    this.viewAuthorized[target] = false;
    this.viewAuthEpoch[target] += 1;
    return this.viewAuthEpoch[target];
  }

  private async reloadViewWithFreshEpoch(target: DesktopAppId, epoch: number): Promise<boolean> {
    if (this.viewAuthEpoch[target] !== epoch) return false;
    this.store.setScrollPosition(target, 0);
    const view = target === "weread" ? this.wereadView : this.xView;
    if (!view || view.webContents.isDestroyed()) return false;
    try {
      await view.webContents.session.clearStorageData({
        origin: `${PROTOCOL_SCHEME}://${target}`,
        storages: ["localstorage"],
      });
    } catch {
      // 忽略清理前端本地状态失败
    }
    if (view.webContents.isDestroyed() || this.viewAuthEpoch[target] !== epoch) {
      return false;
    }
    try {
      await view.webContents.loadURL(this.getViewUrl(target, epoch));
      return true;
    } catch {
      if (this.viewAuthEpoch[target] === epoch) {
        this.notifyShell("凭据已保存，但页面刷新失败，请按 ⌘R 手动刷新", "error");
      }
      return false;
    }
  }

  private syncRecoveredSiblingService(
    changedTarget: DesktopAppId,
    hadSiblingAuthBefore: boolean,
  ) {
    if (hadSiblingAuthBefore) return;
    if (changedTarget === "x") {
      const recoveredWeread = this.store.getWereadCookie();
      if (recoveredWeread) {
        const nextEpoch = this.revokeViewAuthSynchronously("weread");
        this.wereadService.syncCookie(recoveredWeread);
        void this.reloadViewWithFreshEpoch("weread", nextEpoch);
      }
    } else {
      const recoveredX = this.store.getXRawCredential();
      if (recoveredX) {
        const nextEpoch = this.revokeViewAuthSynchronously("x");
        this.xService.notifyCredentialChanged();
        void this.reloadViewWithFreshEpoch("x", nextEpoch);
      }
    }
  }

  private closeActiveLoginWindow(target: DesktopAppId) {
    const win = this.activeLoginWindow[target];
    this.activeLoginWindow[target] = null;
    if (win && !win.isDestroyed()) {
      win.close();
    }
  }

  private registerProtocol() {
    protocol.handle(PROTOCOL_SCHEME, async (request) => {
      try {
        const parsed = new URL(request.url);
        const host = parsed.hostname;
        if (host !== "weread" && host !== "x") {
          return new Response("Not Found", { status: 404 });
        }

        if (parsed.pathname === BOOTSTRAP_SCRIPT_PATH) {
          const prefs = this.store.getPreferences();
          const script = buildBootstrapScript({
            showImg: prefs.showImg,
            fontSize: prefs.fontSize,
            theme: prefs.theme,
          });
          return new Response(script, {
            status: 200,
            headers: {
              "content-type": "application/javascript; charset=utf-8",
              "cache-control": "no-store",
            },
          });
        }

        if (parsed.pathname === THEME_STYLE_PATH) {
          return new Response(this.themeCss, {
            status: 200,
            headers: {
              "content-type": "text/css; charset=utf-8",
              "cache-control": "no-store",
            },
          });
        }

        const rootDir = this.getAppStaticRoot(host);
        const resolved = resolveStaticAssetPath(rootDir, parsed.pathname);
        if (!resolved) {
          return new Response("Not Found", { status: 404 });
        }

        const mime = getMimeType(resolved);
        if (path.basename(resolved).toLowerCase() === "index.html") {
          const prefs = this.store.getPreferences();
          const rawHtml = fs.readFileSync(resolved, "utf-8");
          const html = injectDesktopHtml(rawHtml, {
            theme: prefs.theme,
          });
          return new Response(html, {
            status: 200,
            headers: {
              "content-type": mime,
              "content-security-policy": getWebviewCsp(host),
              "cache-control": "no-store",
            },
          });
        }

        const buffer = fs.readFileSync(resolved);
        return new Response(buffer, {
          status: 200,
          headers: { "content-type": mime },
        });
      } catch {
        return new Response("Internal Error", { status: 500 });
      }
    });
  }

  private createWebview(target: DesktopAppId): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        preload: path.join(this.distRoot, "preload-webview.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        devTools: !app.isPackaged,
      },
    });

    view.setBackgroundColor(
      this.store.getPreferences().theme === "light" ? "#ffffff" : "#1a1c22",
    );

    view.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });

    view.webContents.on("will-navigate", (event, url) => {
      if (url.startsWith(`${PROTOCOL_SCHEME}://${target}/`)) return;
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
    });

    view.webContents.on("will-redirect", (event, url) => {
      if (url.startsWith(`${PROTOCOL_SCHEME}://${target}/`)) return;
      event.preventDefault();
    });

    view.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
      if (target === "weread" && isMainFrame && !isInPlace) {
        void this.wereadService.stopSession();
      }
    });

    // 仅当导航提交的新文档携带当前 viewAuthEpoch 时，才授予消息通行资格
    view.webContents.on("did-navigate", (_event, url) => {
      try {
        const parsed = new URL(url);
        const committedEpoch = parsed.searchParams.get("epoch");
        this.viewAuthorized[target] =
          parsed.protocol === `${PROTOCOL_SCHEME}:` &&
          parsed.hostname === target &&
          committedEpoch === String(this.viewAuthEpoch[target]);
      } catch {
        this.viewAuthorized[target] = false;
      }
    });

    view.webContents.on("did-finish-load", () => {
      const prefs = this.store.getPreferences();
      this.sendToView(target, {
        command: "TOUCHFISH_SET_THEME",
        payload: prefs.theme,
      });
      this.sendToView(target, {
        command: "SET_CONFIG",
        payload: { fontSize: prefs.fontSize, showImg: prefs.showImg },
      });
      const savedScroll = prefs.scrollPositions[target] || 0;
      if (savedScroll > 0) {
        this.sendToView(target, {
          command:
            target === "weread" ? "WEREAD_RESTORE_SCROLL_POSITION" : "RESTORE_SCROLL_POSITION",
          payload: savedScroll,
        });
      }
    });

    const initialEpoch = this.viewAuthEpoch[target];
    this.viewAuthorized[target] = false;
    void view.webContents.loadURL(this.getViewUrl(target, initialEpoch)).catch(() => {});
    return view;
  }

  private updateViewLayout() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    const [width, height] = this.mainWindow.getContentSize();
    const bounds = {
      x: RAIL_WIDTH,
      y: TOPBAR_HEIGHT,
      width: Math.max(0, width - RAIL_WIDTH),
      height: Math.max(0, height - TOPBAR_HEIGHT),
    };

    const active = this.store.getPreferences().activeApp;
    const showWeread = !this.modalOpen && active === "weread";
    const showX = !this.modalOpen && active === "x";

    if (this.wereadView && !this.wereadView.webContents.isDestroyed()) {
      this.wereadView.setBounds(bounds);
      this.wereadView.setVisible(showWeread);
    }
    if (this.xView && !this.xView.webContents.isDestroyed()) {
      this.xView.setBounds(bounds);
      this.xView.setVisible(showX);
    }

    const windowVisible =
      this.mainWindow.isVisible() && !this.mainWindow.isMinimized();
    this.wereadService.setVisible(showWeread && windowVisible);
  }

  private scheduleSaveBounds() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    if (this.boundsSaveTimer) clearTimeout(this.boundsSaveTimer);
    this.boundsSaveTimer = setTimeout(() => {
      if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
      if (this.mainWindow.isMinimized() || this.mainWindow.isFullScreen()) return;
      const b = this.mainWindow.getBounds();
      this.store.updatePreferences({
        windowBounds: {
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
        },
      });
    }, 300);
  }

  private switchApp(target: DesktopAppId) {
    this.store.updatePreferences({ activeApp: target });
    this.modalOpen = false;
    this.updateViewLayout();
    this.broadcastSnapshot();
  }

  private setTheme(theme: DesktopTheme) {
    this.store.updatePreferences({ theme });
    const bg = theme === "light" ? "#ffffff" : "#1a1c22";
    this.mainWindow?.setBackgroundColor(bg);
    this.wereadView?.setBackgroundColor(bg);
    this.xView?.setBackgroundColor(bg);
    this.sendToView("weread", { command: "TOUCHFISH_SET_THEME", payload: theme });
    this.sendToView("x", { command: "TOUCHFISH_SET_THEME", payload: theme });
    this.broadcastSnapshot();
  }

  private setShowImg(showImg: boolean) {
    this.store.updatePreferences({ showImg });
    const xEpoch = this.viewAuthEpoch.x;
    this.xView?.webContents.loadURL(this.getViewUrl("x", xEpoch)).catch(() => {});
    this.broadcastSnapshot();
  }

  private setFontSize(fontSize: number) {
    const prefs = this.store.updatePreferences({ fontSize });
    this.sendToView("weread", {
      command: "SET_CONFIG",
      payload: { fontSize: prefs.fontSize },
    });
    this.sendToView("x", {
      command: "SET_CONFIG",
      payload: { fontSize: prefs.fontSize },
    });
    this.broadcastSnapshot();
  }

  private setAlwaysOnTop(alwaysOnTop: boolean) {
    const prefs = this.store.updatePreferences({ alwaysOnTop });
    this.mainWindow?.setAlwaysOnTop(prefs.alwaysOnTop, "floating");
    this.broadcastSnapshot();
  }

  private reloadActiveView() {
    const active = this.store.getPreferences().activeApp;
    if (active === "weread") {
      void this.wereadService.stopSession();
    }
    const view = active === "weread" ? this.wereadView : this.xView;
    const epoch = this.viewAuthEpoch[active];
    view?.webContents.loadURL(this.getViewUrl(active, epoch)).catch(() => {});
  }

  private async openLogin(target: DesktopAppId) {
    const existing = this.activeLoginWindow[target];
    if (existing && !existing.isDestroyed()) {
      existing.focus();
      return { ok: false, canceled: true };
    }
    // 登录收尾（清理旧存储并重载视图）尚未完成前禁止同服务并发开新登录
    if (this.loginInProgress[target]) {
      return { ok: false, canceled: true };
    }

    this.loginInProgress[target] = true;
    this.authGeneration[target] += 1;
    const expectedGen = this.authGeneration[target];
    let committedEpoch: number | null = null;

    const windowOpts = {
      parent: this.mainWindow,
      onWindowCreated: (win: BrowserWindow) => {
        this.activeLoginWindow[target] = win;
      },
      onWindowClosed: () => {
        if (this.authGeneration[target] === expectedGen) {
          this.activeLoginWindow[target] = null;
        }
      },
    };

    try {
      if (target === "weread") {
        const result = await openWereadLoginWindow(windowOpts, (cookie) => {
          if (this.authGeneration.weread !== expectedGen) return false;
          const hadXBefore = Boolean(this.store.getXRawCredential());
          const prevAuthorized = this.viewAuthorized.weread;
          // 切凭据前先同步吊销旧视图 IPC 资格，避免旧页面在重载前调用新账号
          const nextEpoch = this.revokeViewAuthSynchronously("weread");
          try {
            this.store.setWereadCookie(cookie);
          } catch (error) {
            // 写盘失败时完整回退文档代次与授权状态，避免旧账号页面失去通信资格
            this.viewAuthEpoch.weread -= 1;
            this.viewAuthorized.weread = prevAuthorized;
            throw error;
          }
          this.wereadService.syncCookie(cookie);
          this.syncRecoveredSiblingService("weread", hadXBefore);
          committedEpoch = nextEpoch;
          return true;
        });

        // 仅当本次提交的代次仍是当前最新有效代次时才执行收尾副作用
        if (result.ok && committedEpoch !== null && this.viewAuthEpoch.weread === committedEpoch) {
          this.modalOpen = false;
          this.updateViewLayout();
          this.broadcastSnapshot();
          const reloaded = await this.reloadViewWithFreshEpoch("weread", committedEpoch);
          if (reloaded && this.viewAuthEpoch.weread === committedEpoch) {
            this.notifyShell("微信读书登录成功");
          }
        } else if (result.error && this.authGeneration.weread === expectedGen) {
          this.notifyShell(result.error, "error");
        }
        return result;
      }

      const result = await openXLoginWindow(windowOpts, (cookie, authorization) => {
        if (this.authGeneration.x !== expectedGen) return false;
        const hadWereadBefore = Boolean(this.store.getWereadCookie());
        const prevAuthorized = this.viewAuthorized.x;
        const nextEpoch = this.revokeViewAuthSynchronously("x");
        try {
          this.store.setXCredential(cookie, authorization);
        } catch (error) {
          this.viewAuthEpoch.x -= 1;
          this.viewAuthorized.x = prevAuthorized;
          throw error;
        }
        this.xService.notifyCredentialChanged();
        this.syncRecoveredSiblingService("x", hadWereadBefore);
        committedEpoch = nextEpoch;
        return true;
      });

      if (result.ok && committedEpoch !== null && this.viewAuthEpoch.x === committedEpoch) {
        this.modalOpen = false;
        this.updateViewLayout();
        this.broadcastSnapshot();
        const reloaded = await this.reloadViewWithFreshEpoch("x", committedEpoch);
        if (reloaded && this.viewAuthEpoch.x === committedEpoch) {
          this.notifyShell("X 登录成功");
        }
      } else if (result.error && this.authGeneration.x === expectedGen) {
        this.notifyShell(result.error, "error");
      }
      return result;
    } finally {
      this.loginInProgress[target] = false;
    }
  }

  private assertShellSender(event: IpcMainInvokeEvent) {
    if (!this.mainWindow || event.sender !== this.mainWindow.webContents) {
      throw new Error("未授权的进程间调用来源");
    }
    const frameUrl = event.senderFrame?.url || "";
    const expectedUrl = this.getShellFileUrl();
    if (!frameUrl || frameUrl.split(/[?#]/)[0] !== expectedUrl) {
      throw new Error("未授权的页面来源");
    }
  }

  private registerIpc() {
    ipcMain.handle("touchfish:shell:get-snapshot", (event) => {
      this.assertShellSender(event);
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:switch-app", (event, target: unknown) => {
      this.assertShellSender(event);
      if (target !== "weread" && target !== "x") {
        throw new Error("不支持的应用标识");
      }
      this.switchApp(target);
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:set-theme", (event, theme: unknown) => {
      this.assertShellSender(event);
      this.setTheme(theme === "light" ? "light" : "dark");
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:set-show-img", (event, showImg: unknown) => {
      this.assertShellSender(event);
      this.setShowImg(Boolean(showImg));
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:set-font-size", (event, fontSize: unknown) => {
      this.assertShellSender(event);
      this.setFontSize(Number(fontSize));
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:set-always-on-top", (event, alwaysOnTop: unknown) => {
      this.assertShellSender(event);
      this.setAlwaysOnTop(Boolean(alwaysOnTop));
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:set-modal-open", (event, open: unknown) => {
      this.assertShellSender(event);
      this.modalOpen = Boolean(open);
      this.updateViewLayout();
      return this.getSnapshot();
    });

    ipcMain.handle("touchfish:shell:reload-active", (event) => {
      this.assertShellSender(event);
      this.reloadActiveView();
    });

    ipcMain.handle("touchfish:shell:open-login", async (event, target: unknown) => {
      this.assertShellSender(event);
      if (target !== "weread" && target !== "x") {
        return { ok: false, error: "不支持的应用标识" };
      }
      return this.openLogin(target);
    });

    ipcMain.handle("touchfish:shell:save-manual-weread", async (event, cookie: unknown) => {
      this.assertShellSender(event);
      const raw = typeof cookie === "string" ? cookie.trim() : "";
      const validation = validateWereadCookie(raw);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      this.authGeneration.weread += 1;
      this.closeActiveLoginWindow("weread");
      const hadXBefore = Boolean(this.store.getXRawCredential());
      const prevAuthorized = this.viewAuthorized.weread;
      const nextEpoch = this.revokeViewAuthSynchronously("weread");
      try {
        this.store.setWereadCookie(raw);
      } catch (error) {
        this.viewAuthEpoch.weread -= 1;
        this.viewAuthorized.weread = prevAuthorized;
        const msg =
          error instanceof Error && /钥匙串|覆盖/.test(error.message)
            ? error.message
            : "保存微信读书凭据失败，请确认系统钥匙串可用";
        return { ok: false, error: msg };
      }

      this.wereadService.syncCookie(raw);
      this.syncRecoveredSiblingService("weread", hadXBefore);
      this.modalOpen = false;
      this.updateViewLayout();
      this.broadcastSnapshot();
      await this.reloadViewWithFreshEpoch("weread", nextEpoch);
      this.notifyShell("微信读书凭据已加密保存");
      return { ok: true };
    });

    ipcMain.handle("touchfish:shell:save-manual-x", async (event, payload: unknown) => {
      this.assertShellSender(event);
      const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      const cookie = typeof record.cookie === "string" ? record.cookie.trim() : "";
      const authorization =
        typeof record.authorization === "string" ? record.authorization.trim() : "";

      const validation = validateXCredential(cookie, authorization);
      if (!validation.ok) {
        return { ok: false, error: validation.error };
      }

      this.authGeneration.x += 1;
      this.closeActiveLoginWindow("x");
      const hadWereadBefore = Boolean(this.store.getWereadCookie());
      const prevAuthorized = this.viewAuthorized.x;
      const nextEpoch = this.revokeViewAuthSynchronously("x");
      try {
        this.store.setXCredential(cookie, authorization);
      } catch (error) {
        this.viewAuthEpoch.x -= 1;
        this.viewAuthorized.x = prevAuthorized;
        const msg =
          error instanceof Error && /钥匙串|覆盖/.test(error.message)
            ? error.message
            : "保存 X 凭据失败，请确认系统钥匙串可用";
        return { ok: false, error: msg };
      }

      this.xService.notifyCredentialChanged();
      this.syncRecoveredSiblingService("x", hadWereadBefore);
      this.modalOpen = false;
      this.updateViewLayout();
      this.broadcastSnapshot();
      await this.reloadViewWithFreshEpoch("x", nextEpoch);
      this.notifyShell("X 凭据已加密保存");
      return { ok: true };
    });

    ipcMain.handle("touchfish:shell:clear-auth", async (event, target: unknown) => {
      this.assertShellSender(event);
      if (target !== "weread" && target !== "x") {
        return { ok: false, error: "不支持的应用标识" };
      }

      this.authGeneration[target] += 1;
      this.closeActiveLoginWindow(target);
      const hadSiblingBefore =
        target === "weread"
          ? Boolean(this.store.getXRawCredential())
          : Boolean(this.store.getWereadCookie());
      const prevAuthorized = this.viewAuthorized[target];
      const nextEpoch = this.revokeViewAuthSynchronously(target);
      try {
        if (target === "weread") {
          this.store.clearWereadCredential();
        } else {
          this.store.clearXCredential();
        }
      } catch {
        this.viewAuthEpoch[target] -= 1;
        this.viewAuthorized[target] = prevAuthorized;
        return {
          ok: false,
          error: "清除账号凭据失败，请确认系统钥匙串可用后重试",
        };
      }

      this.syncRecoveredSiblingService(target, hadSiblingBefore);

      if (target === "weread") {
        this.wereadService.syncCookie("");
        await this.reloadViewWithFreshEpoch("weread", nextEpoch);
        this.notifyShell("已清除微信读书登录状态");
      } else {
        this.xService.notifyCredentialChanged();
        await this.reloadViewWithFreshEpoch("x", nextEpoch);
        this.notifyShell("已清除 X 登录状态");
      }

      this.broadcastSnapshot();
      return { ok: true, snapshot: this.getSnapshot() };
    });

    ipcMain.on("touchfish:webview:message", (event: IpcMainEvent, message: WebviewMessage) => {
      if (!message || typeof message.command !== "string") return;

      let sourceApp: DesktopAppId | null = null;
      if (this.wereadView && event.sender === this.wereadView.webContents) {
        sourceApp = "weread";
      } else if (this.xView && event.sender === this.xView.webContents) {
        sourceApp = "x";
      }
      if (!sourceApp) return;

      // 仅允许持有当前有效文档 epoch 的页面调用主进程接口，彻底杜绝旧页面跨号操作
      const frameUrl = event.senderFrame?.url || "";
      if (!this.isFrameAuthorizedForApp(sourceApp, frameUrl)) return;

      const allowlist =
        sourceApp === "weread" ? WEREAD_ALLOWED_COMMANDS : X_ALLOWED_COMMANDS;
      if (!allowlist.has(message.command)) return;

      if (message.command === "TOGGLE_SHOW_IMG") {
        const next = Boolean(message.payload);
        this.store.updatePreferences({ showImg: next });
        this.notifyShell(`图片已设置为${next ? "显示" : "隐藏"}`);
        this.broadcastSnapshot();
        return;
      }
      if (message.command === "SAVE_FONT_SIZE") {
        const prefs = this.store.updatePreferences({ fontSize: Number(message.payload) });
        if (sourceApp === "x") {
          this.sendToView("weread", {
            command: "SET_CONFIG",
            payload: { fontSize: prefs.fontSize },
          });
        } else {
          this.sendToView("x", {
            command: "SET_CONFIG",
            payload: { fontSize: prefs.fontSize },
          });
        }
        this.broadcastSnapshot();
        return;
      }
      if (
        message.command === "WEREAD_SAVE_SCROLL_POSITION" ||
        message.command === "SAVE_SCROLL_POSITION"
      ) {
        this.store.setScrollPosition(sourceApp, Number(message.payload) || 0);
        return;
      }

      if (sourceApp === "weread") {
        void this.wereadService.handleMessage(message);
      } else {
        void this.xService.handleMessage(message);
      }
    });
  }

  private createMainWindow() {
    const prefs = this.store.getPreferences();
    const bounds = clampWindowBoundsToDisplays(prefs.windowBounds);
    const bg = prefs.theme === "light" ? "#ffffff" : "#1a1c22";

    this.modalOpen = false;
    this.mainWindow = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      minWidth: 360,
      minHeight: 520,
      title: "TouchFish",
      backgroundColor: bg,
      titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
      trafficLightPosition: process.platform === "darwin" ? { x: 12, y: 11 } : undefined,
      alwaysOnTop: prefs.alwaysOnTop,
      show: false,
      webPreferences: {
        preload: path.join(this.distRoot, "preload-shell.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        navigateOnDragDrop: false,
        devTools: !app.isPackaged,
      },
    });

    const shellUrl = this.getShellFileUrl();
    this.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
    });
    this.mainWindow.webContents.on("will-navigate", (event, url) => {
      if (url.split(/[?#]/)[0] !== shellUrl) {
        event.preventDefault();
      }
    });
    this.mainWindow.webContents.on("will-redirect", (event, url) => {
      if (url.split(/[?#]/)[0] !== shellUrl) {
        event.preventDefault();
      }
    });

    this.wereadView = this.createWebview("weread");
    this.xView = this.createWebview("x");
    this.mainWindow.contentView.addChildView(this.wereadView);
    this.mainWindow.contentView.addChildView(this.xView);

    this.mainWindow.on("resize", () => {
      this.updateViewLayout();
      this.scheduleSaveBounds();
    });
    this.mainWindow.on("move", () => this.scheduleSaveBounds());
    this.mainWindow.on("minimize", () => this.wereadService.setVisible(false));
    this.mainWindow.on("restore", () => this.updateViewLayout());
    this.mainWindow.on("hide", () => this.wereadService.setVisible(false));
    this.mainWindow.on("show", () => this.updateViewLayout());

    this.mainWindow.on("closed", () => {
      this.modalOpen = false;
      this.viewAuthorized.weread = false;
      this.viewAuthorized.x = false;
      void this.wereadService.dispose();
      if (this.wereadView && !this.wereadView.webContents.isDestroyed()) {
        this.wereadView.webContents.close();
      }
      if (this.xView && !this.xView.webContents.isDestroyed()) {
        this.xView.webContents.close();
      }
      this.wereadView = null;
      this.xView = null;
      this.mainWindow = null;
    });

    this.mainWindow.once("ready-to-show", () => {
      this.updateViewLayout();
      this.mainWindow?.show();
    });

    void this.mainWindow.loadFile(this.getShellHtmlPath());
  }

  public start() {
    const gotLock = app.requestSingleInstanceLock();
    if (!gotLock) {
      app.quit();
      return;
    }

    app.on("second-instance", () => {
      if (!this.mainWindow) {
        this.createMainWindow();
        return;
      }
      if (this.mainWindow.isMinimized()) this.mainWindow.restore();
      this.mainWindow.show();
      this.mainWindow.focus();
    });

    app.whenReady().then(() => {
      const cipher = createElectronCipherAdapter(safeStorage);
      this.store = new DesktopStore(app.getPath("userData"), cipher);
      this.themeCss = fs.readFileSync(
        path.join(this.distRoot, "shell", "webview-theme.css"),
        "utf-8",
      );

      this.wereadService = new WereadDesktopService({
        getCookie: () => this.store.getWereadCookie(),
        setCookie: (cookie) => {
          this.store.setWereadCookie(cookie);
          this.broadcastSnapshot();
        },
        postMessage: (msg) => this.sendToView("weread", msg),
        notify: (text, level) => this.notifyShell(text, level),
        onAuthRequired: (reason) => this.notifyAuthRequired("weread", reason),
      });

      this.xService = new XDesktopService({
        getRawCredential: () => this.store.getXRawCredential(),
        postMessage: (msg) => this.sendToView("x", msg),
        notify: (text, level) => this.notifyShell(text, level),
        onAuthRequired: (reason) => this.notifyAuthRequired("x", reason),
        downloadImage: async (opts) => {
          const savedName = await downloadXImageWithSaveDialog(this.mainWindow, opts);
          if (savedName) {
            this.notifyShell(`X 图片已保存：${savedName}`);
          }
        },
      });

      this.registerProtocol();
      this.registerIpc();
      this.createMainWindow();

      installAppMenu({
        switchApp: (target) => this.switchApp(target),
        toggleTheme: () =>
          this.setTheme(this.store.getPreferences().theme === "light" ? "dark" : "light"),
        toggleAlwaysOnTop: () =>
          this.setAlwaysOnTop(!this.store.getPreferences().alwaysOnTop),
        reloadActive: () => this.reloadActiveView(),
        adjustFontSize: (delta) =>
          this.setFontSize(this.store.getPreferences().fontSize + delta),
        openSettings: (focusApp) => {
          this.mainWindow?.webContents.send("touchfish:shell:open-settings", focusApp);
        },
        openLogin: (target) => {
          void this.openLogin(target);
        },
      });

      if (this.store.hasCredentialLoadError()) {
        this.notifyShell("无法解密已有账号凭据，请检查系统钥匙串授权", "error");
      }

      app.on("activate", () => {
        if (!this.mainWindow) {
          this.createMainWindow();
        } else {
          this.mainWindow.show();
          this.mainWindow.focus();
        }
      });
    });

    app.on("before-quit", (event) => {
      if (this.isQuitting) return;
      this.isQuitting = true;
      if (this.wereadService) {
        event.preventDefault();
        Promise.race([
          this.wereadService.dispose(),
          new Promise<void>(resolve => setTimeout(resolve, 2000)),
        ])
          .catch(() => {})
          .finally(() => {
            app.quit();
          });
      }
    });

    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") {
        app.quit();
      }
    });
  }
}

new TouchFishDesktopApp().start();
