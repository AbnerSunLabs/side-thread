import * as fs from "fs";
import * as path from "path";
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
  type DesktopAppId,
  type DesktopTheme,
  type WindowBounds,
} from "./secretStore";
import { getMimeType, injectDesktopHtml, resolveStaticAssetPath } from "./protocol";
import { openWereadLoginWindow, openXLoginWindow } from "./authWindow";
import { installAppMenu } from "./menu";
import {
  sanitizeErrorMessage,
  WereadDesktopService,
  type WebviewMessage,
} from "../services/wereadService";
import { buildXCredentialFromRaw, XDesktopService } from "../services/xService";
import { downloadXImageWithSaveDialog } from "../services/imageDownload";

const RAIL_WIDTH = 48;
const TOPBAR_HEIGHT = 38;
const PROTOCOL_SCHEME = "touchfish";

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

  private get distRoot(): string {
    // 打包和开发态均在 desktop/dist/main.js 下运行
    return __dirname;
  }

  private getAppStaticRoot(target: DesktopAppId): string {
    return path.join(this.distRoot, "webviews", target);
  }

  private getShellHtmlPath(): string {
    return path.join(this.distRoot, "shell", "index.html");
  }

  private getSnapshot() {
    const prefs = this.store.getPreferences();
    return {
      theme: prefs.theme,
      activeApp: prefs.activeApp,
      showImg: prefs.showImg,
      fontSize: prefs.fontSize,
      alwaysOnTop: prefs.alwaysOnTop,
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

  private registerProtocol() {
    protocol.handle(PROTOCOL_SCHEME, async (request) => {
      try {
        const parsed = new URL(request.url);
        const host = parsed.hostname;
        if (host !== "weread" && host !== "x") {
          return new Response("Not Found", { status: 404 });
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
            showImg: prefs.showImg,
            fontSize: prefs.fontSize,
            theme: prefs.theme,
            themeCss: this.themeCss,
          });
          return new Response(html, {
            status: 200,
            headers: {
              "content-type": mime,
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

    void view.webContents.loadURL(`${PROTOCOL_SCHEME}://${target}/index.html`);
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

    if (this.wereadView) {
      this.wereadView.setBounds(bounds);
      this.wereadView.setVisible(showWeread);
    }
    if (this.xView) {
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
    // X 前端通过 window.showImg 初始化，切无图模式刷新 X 视图可立刻生效
    this.xView?.webContents.reload();
    this.broadcastSnapshot();
  }

  private setFontSize(fontSize: number) {
    const prefs = this.store.updatePreferences({ fontSize });
    this.sendToView("weread", {
      command: "SET_CONFIG",
      payload: { fontSize: prefs.fontSize },
    });
    this.xView?.webContents.executeJavaScript(
      `window.fontSize = ${prefs.fontSize}; document.documentElement.style.setProperty('--app-font-size', '${prefs.fontSize}px');`,
    ).catch(() => {});
    this.broadcastSnapshot();
  }

  private setAlwaysOnTop(alwaysOnTop: boolean) {
    const prefs = this.store.updatePreferences({ alwaysOnTop });
    this.mainWindow?.setAlwaysOnTop(prefs.alwaysOnTop, "floating");
    this.broadcastSnapshot();
  }

  private reloadActiveView() {
    const active = this.store.getPreferences().activeApp;
    const view = active === "weread" ? this.wereadView : this.xView;
    view?.webContents.reload();
  }

  private async openLogin(target: DesktopAppId) {
    if (target === "weread") {
      const result = await openWereadLoginWindow(this.mainWindow, (cookie) => {
        this.store.setWereadCookie(cookie);
        this.wereadService.syncCookie(cookie);
      });
      if (result.ok) {
        this.broadcastSnapshot();
        this.notifyShell("微信读书登录成功");
        this.wereadView?.webContents.reload();
      } else if (result.error) {
        this.notifyShell(sanitizeErrorMessage(result.error, "微信读书登录失败"), "error");
      }
      return result;
    }

    const result = await openXLoginWindow(this.mainWindow, (cookie, authorization) => {
      this.store.setXCredential(cookie, authorization);
      this.xService.notifyCredentialChanged();
    });
    if (result.ok) {
      this.broadcastSnapshot();
      this.notifyShell("X 登录成功");
      this.xView?.webContents.reload();
    } else if (result.error) {
      this.notifyShell(sanitizeErrorMessage(result.error, "X 登录失败"), "error");
    }
    return result;
  }

  private assertShellSender(event: IpcMainInvokeEvent) {
    if (!this.mainWindow || event.sender !== this.mainWindow.webContents) {
      throw new Error("未授权的进程间调用来源");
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

    ipcMain.handle("touchfish:shell:save-manual-weread", (event, cookie: unknown) => {
      this.assertShellSender(event);
      const raw = typeof cookie === "string" ? cookie.trim() : "";
      if (!raw) {
        return { ok: false, error: "请输入有效的微信读书 Cookie" };
      }
      try {
        this.store.setWereadCookie(raw);
        this.wereadService.syncCookie(raw);
        this.broadcastSnapshot();
        this.wereadView?.webContents.reload();
        this.notifyShell("微信读书凭据已加密保存");
        return { ok: true };
      } catch (error) {
        return { ok: false, error: sanitizeErrorMessage(error, "保存失败") };
      }
    });

    ipcMain.handle("touchfish:shell:save-manual-x", (event, payload: unknown) => {
      this.assertShellSender(event);
      const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      const cookie = typeof record.cookie === "string" ? record.cookie.trim() : "";
      const authorization =
        typeof record.authorization === "string" ? record.authorization.trim() : "";

      if (!buildXCredentialFromRaw({ cookie, authorization })) {
        return {
          ok: false,
          error: "X 凭据无效：Cookie 需包含 ct0 字段，且需填写 Authorization",
        };
      }
      try {
        this.store.setXCredential(cookie, authorization);
        this.xService.notifyCredentialChanged();
        this.broadcastSnapshot();
        this.xView?.webContents.reload();
        this.notifyShell("X 凭据已加密保存");
        return { ok: true };
      } catch (error) {
        return { ok: false, error: sanitizeErrorMessage(error, "保存失败") };
      }
    });

    ipcMain.handle("touchfish:shell:clear-auth", (event, target: unknown) => {
      this.assertShellSender(event);
      if (target === "weread") {
        this.store.clearWereadCredential();
        this.wereadService.syncCookie("");
        this.wereadView?.webContents.reload();
        this.notifyShell("已清除微信读书登录状态");
      } else if (target === "x") {
        this.store.clearXCredential();
        this.xService.notifyCredentialChanged();
        this.xView?.webContents.reload();
        this.notifyShell("已清除 X 登录状态");
      }
      this.broadcastSnapshot();
      return this.getSnapshot();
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

      // 通用命令由宿主统一处理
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
          this.xView?.webContents.executeJavaScript(
            `window.fontSize = ${prefs.fontSize}; document.documentElement.style.setProperty('--app-font-size', '${prefs.fontSize}px');`,
          ).catch(() => {});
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
        devTools: !app.isPackaged,
      },
    });

    this.mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
      return { action: "deny" };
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
      void this.wereadService.dispose();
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
      if (!this.mainWindow) return;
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

      app.on("activate", () => {
        if (!this.mainWindow) {
          this.createMainWindow();
        } else {
          this.mainWindow.show();
          this.mainWindow.focus();
        }
      });
    });

    app.on("before-quit", () => {
      void this.wereadService?.dispose();
    });

    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") {
        app.quit();
      }
    });
  }
}

new TouchFishDesktopApp().start();
