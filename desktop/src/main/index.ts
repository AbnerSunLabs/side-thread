import * as fs from "fs";
import * as path from "path";
import { pathToFileURL } from "url";
import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeTheme,
  net,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  WebContentsView,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from "electron";
import {
  createElectronCipherAdapter,
  DesktopStore,
  parseCurlForXCredential,
  validateXCredential,
  type DesktopAppId,
  type DesktopTheme,
  type WindowBounds,
} from "./secretStore";
import { SystemProxyBridge } from "./systemProxy";
import {
  BOOTSTRAP_SCRIPT_PATH,
  buildBootstrapScript,
  getMimeType,
  getWebviewCsp,
  injectDesktopHtml,
  resolveStaticAssetPath,
  THEME_STYLE_PATH,
} from "./protocol";
import {
  openWereadLoginWindow,
  openXLoginWindow,
  openXiaoyuzhouLoginWindow,
} from "./authWindow";
import { installAppMenu } from "./menu";
import { WereadDesktopService, type WebviewMessage } from "../services/wereadService";
import { XDesktopService } from "../services/xService";
import { XiaoyuzhouDesktopService } from "../services/xiaoyuzhouService";
import { downloadXImageWithSaveDialog } from "../services/imageDownload";
import { completeXiaoyuzhouWebLogin } from "../../../src/api/xiaoyuzhou";
import { getDeviceId } from "../../../src/api/xiaoyuzhouShared";

const TOPBAR_HEIGHT = 48;
const CANVAS_INSET = 8;
const CANVAS_RADIUS = 12;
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

const XIAOYUZHOU_ALLOWED_COMMANDS = new Set([
  "TOGGLE_SHOW_IMG",
  "SAVE_FONT_SIZE",
  "SET_FONTSIZE",
  "XIAOYUZHOU_SAVE_SCROLL_POSITION",
  "XIAOYUZHOU_CREATE_LOGIN_QR",
  "XIAOYUZHOU_POLL_LOGIN_QR",
  "XIAOYUZHOU_OPEN_WEB_LOGIN",
  "XIAOYUZHOU_SEND_CODE",
  "XIAOYUZHOU_LOGIN_WITH_SMS",
  "XIAOYUZHOU_GET_USER_INFO",
  "XIAOYUZHOU_LOGOUT",
  "XIAOYUZHOU_GET_DISCOVERY_FEED",
  "XIAOYUZHOU_GET_INBOX_LIST",
  "XIAOYUZHOU_GET_PILOT_DISCOVERY_LIST",
  "XIAOYUZHOU_GET_TOP_LIST",
  "XIAOYUZHOU_SEARCH_PODCASTS",
  "XIAOYUZHOU_GET_PODCAST_DETAIL",
  "XIAOYUZHOU_GET_EPISODE_LIST",
  "XIAOYUZHOU_GET_EPISODE_DETAIL",
  "XIAOYUZHOU_GET_SUBSCRIPTIONS",
  "XIAOYUZHOU_GET_EPISODE_TRANSCRIPT",
  "XIAOYUZHOU_UPDATE_SUBSCRIPTION",
  "XIAOYUZHOU_UPDATE_PLAYING_STATUS",
]);

function appLabel(target: DesktopAppId): string {
  if (target === "weread") return "微信读书";
  if (target === "xiaoyuzhou") return "小宇宙";
  return "X";
}

function isDesktopAppId(value: unknown): value is DesktopAppId {
  return value === "weread" || value === "xiaoyuzhou" || value === "x";
}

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
  private xiaoyuzhouView: WebContentsView | null = null;
  private xView: WebContentsView | null = null;
  private wereadService!: WereadDesktopService;
  private xiaoyuzhouService!: XiaoyuzhouDesktopService;
  private xService!: XDesktopService;
  private modalOpen = false;
  private themeCss = "";
  private boundsSaveTimer: NodeJS.Timeout | null = null;
  private lastAuthNotifyAt: Record<DesktopAppId, number> = { weread: 0, xiaoyuzhou: 0, x: 0 };
  private authGeneration: Record<DesktopAppId, number> = { weread: 0, xiaoyuzhou: 0, x: 0 };
  private activeLoginWindow: Record<DesktopAppId, BrowserWindow | null> = {
    weread: null,
    xiaoyuzhou: null,
    x: null,
  };
  private loginInProgress: Record<DesktopAppId, boolean> = {
    weread: false,
    xiaoyuzhou: false,
    x: false,
  };
  // 按文档代次控制页面 IPC 资格：切号前同步吊销旧文档，仅新加载的 epoch 文档可通行
  private viewAuthEpoch: Record<DesktopAppId, number> = { weread: 1, xiaoyuzhou: 1, x: 1 };
  private viewAuthorized: Record<DesktopAppId, boolean> = {
    weread: false,
    xiaoyuzhou: false,
    x: false,
  };
  // 按导航序号区分同代次内的替代导航（如 ⌘R / 切换图片），避免旧导航中止误报刷新失败
  private viewNavSeq: Record<DesktopAppId, number> = { weread: 0, xiaoyuzhou: 0, x: 0 };
  private readonly proxyBridge = new SystemProxyBridge();
  private isQuitting = false;

  private async syncSystemProxy(): Promise<void> {
    await this.proxyBridge.syncFromResolver(url => session.defaultSession.resolveProxy(url));
  }

  private notifyReloadFailed(target: DesktopAppId, actionLabel: string) {
    const label = appLabel(target);
    const isActive =
      this.store.getPreferences().activeApp === target && !this.modalOpen;
    const hint = isActive ? "请按 ⌘R 手动刷新" : `请切换到${label}后按 ⌘R 手动刷新`;
    this.notifyShell(`${label}${actionLabel}，页面未自动刷新，${hint}`, "error");
  }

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
    this.notifyShell(reason || `请先登录${appLabel(target)}`, "error", target);
  }

  private getView(target: DesktopAppId): WebContentsView | null {
    if (target === "weread") return this.wereadView;
    if (target === "xiaoyuzhou") return this.xiaoyuzhouView;
    return this.xView;
  }

  private sendToView(target: DesktopAppId, message: WebviewMessage) {
    const view = this.getView(target);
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

  private async reloadViewWithFreshEpoch(
    target: DesktopAppId,
    epoch: number,
  ): Promise<"ok" | "superseded" | "failed"> {
    if (this.viewAuthEpoch[target] !== epoch) return "superseded";
    const navSeq = ++this.viewNavSeq[target];
    this.store.setScrollPosition(target, 0);
    const view = this.getView(target);
    if (!view || view.webContents.isDestroyed()) return "superseded";
    try {
      await view.webContents.session.clearStorageData({
        origin: `${PROTOCOL_SCHEME}://${target}`,
        storages: ["localstorage"],
      });
    } catch {
      // 忽略清理前端本地状态失败
    }
    if (
      view.webContents.isDestroyed() ||
      this.viewAuthEpoch[target] !== epoch ||
      this.viewNavSeq[target] !== navSeq
    ) {
      return "superseded";
    }
    try {
      await view.webContents.loadURL(this.getViewUrl(target, epoch));
      if (this.viewAuthEpoch[target] !== epoch || this.viewNavSeq[target] !== navSeq) {
        return "superseded";
      }
      return "ok";
    } catch {
      if (this.viewAuthEpoch[target] !== epoch || this.viewNavSeq[target] !== navSeq) {
        return "superseded";
      }
      return "failed";
    }
  }

  private syncRecoveredSiblingService(
    changedTarget: DesktopAppId,
    hadSiblingAuthBefore: boolean,
  ) {
    if (hadSiblingAuthBefore) return;
    const recover = (target: DesktopAppId, apply: () => void) => {
      const nextEpoch = this.revokeViewAuthSynchronously(target);
      apply();
      void this.reloadViewWithFreshEpoch(target, nextEpoch).then(status => {
        if (status === "failed" && this.viewAuthEpoch[target] === nextEpoch) {
          this.notifyReloadFailed(target, "登录状态已恢复");
        }
      });
    };
    if (changedTarget !== "weread") {
      const recoveredWeread = this.store.getWereadCookie();
      if (recoveredWeread) recover("weread", () => this.wereadService.syncCookie(recoveredWeread));
    }
    if (changedTarget !== "xiaoyuzhou") {
      const recoveredXyz = this.store.getXiaoyuzhouAuthState().credential;
      if (recoveredXyz) recover("xiaoyuzhou", () => this.xiaoyuzhouService.syncAuthState());
    }
    if (changedTarget !== "x") {
      const recoveredX = this.store.getXRawCredential();
      if (recoveredX) recover("x", () => this.xService.notifyCredentialChanged());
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
        if (host !== "weread" && host !== "xiaoyuzhou" && host !== "x") {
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

        const rootDir = this.getAppStaticRoot(host as DesktopAppId);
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
              "content-security-policy": getWebviewCsp(host as DesktopAppId),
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
      this.store.getPreferences().theme === "light" ? "#ffffff" : "#16181e",
    );
    if (typeof view.setBorderRadius === "function") {
      view.setBorderRadius(CANVAS_RADIUS);
    }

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
            target === "weread"
              ? "WEREAD_RESTORE_SCROLL_POSITION"
              : target === "xiaoyuzhou"
                ? "XIAOYUZHOU_RESTORE_SCROLL_POSITION"
                : "RESTORE_SCROLL_POSITION",
          payload: savedScroll,
        });
      }
      if (target === "xiaoyuzhou") {
        this.xiaoyuzhouService.syncAuthState();
      }
    });

    const initialEpoch = this.viewAuthEpoch[target];
    this.viewAuthorized[target] = false;
    this.viewNavSeq[target] += 1;
    void view.webContents.loadURL(this.getViewUrl(target, initialEpoch)).catch(() => {});
    return view;
  }

  private updateViewLayout() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
    const [width, height] = this.mainWindow.getContentSize();
    const bounds = {
      x: CANVAS_INSET,
      y: TOPBAR_HEIGHT,
      width: Math.max(0, width - CANVAS_INSET * 2),
      height: Math.max(0, height - TOPBAR_HEIGHT - CANVAS_INSET),
    };

    const active = this.store.getPreferences().activeApp;
    const showWeread = !this.modalOpen && active === "weread";
    const showXiaoyuzhou = !this.modalOpen && active === "xiaoyuzhou";
    const showX = !this.modalOpen && active === "x";

    if (this.wereadView && !this.wereadView.webContents.isDestroyed()) {
      this.wereadView.setBounds(bounds);
      this.wereadView.setVisible(showWeread);
    }
    // 切标签只改可见性，不销毁小宇宙视图，保证后台继续播客
    if (this.xiaoyuzhouView && !this.xiaoyuzhouView.webContents.isDestroyed()) {
      this.xiaoyuzhouView.setBounds(bounds);
      this.xiaoyuzhouView.setVisible(showXiaoyuzhou);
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
    nativeTheme.themeSource = theme;
    const bg = theme === "light" ? "#ffffff" : "#16181e";
    if (process.platform !== "darwin") {
      this.mainWindow?.setBackgroundColor(bg);
    }
    this.wereadView?.setBackgroundColor(bg);
    this.xiaoyuzhouView?.setBackgroundColor(bg);
    this.xView?.setBackgroundColor(bg);
    this.sendToView("weread", { command: "TOUCHFISH_SET_THEME", payload: theme });
    this.sendToView("xiaoyuzhou", { command: "TOUCHFISH_SET_THEME", payload: theme });
    this.sendToView("x", { command: "TOUCHFISH_SET_THEME", payload: theme });
    this.broadcastSnapshot();
  }

  private setShowImg(showImg: boolean) {
    this.store.updatePreferences({ showImg });
    this.sendToView("weread", { command: "SET_CONFIG", payload: { showImg } });
    this.sendToView("xiaoyuzhou", { command: "SET_CONFIG", payload: { showImg } });
    const xEpoch = this.viewAuthEpoch.x;
    this.viewNavSeq.x += 1;
    this.xView?.webContents.loadURL(this.getViewUrl("x", xEpoch)).catch(() => {});
    this.broadcastSnapshot();
  }

  private setFontSize(fontSize: number) {
    const prefs = this.store.updatePreferences({ fontSize });
    this.sendToView("weread", {
      command: "SET_CONFIG",
      payload: { fontSize: prefs.fontSize },
    });
    this.sendToView("xiaoyuzhou", {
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
    const view = this.getView(active);
    const epoch = this.viewAuthEpoch[active];
    this.viewNavSeq[active] += 1;
    view?.webContents.loadURL(this.getViewUrl(active, epoch)).catch(() => {});
  }

  private async openLogin(target: DesktopAppId, fromMenu = false) {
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
          const status = await this.reloadViewWithFreshEpoch("weread", committedEpoch);
          if (status === "ok" && this.viewAuthEpoch.weread === committedEpoch) {
            this.notifyShell("微信读书登录成功");
          } else if (status === "failed" && this.viewAuthEpoch.weread === committedEpoch) {
            this.notifyReloadFailed("weread", "登录成功");
          }
          return result;
        }
        // 已过期的网页登录结果必须在返回边界静默取消，不得覆盖后续操作反馈
        if (this.authGeneration.weread !== expectedGen) {
          return { ok: false, canceled: true };
        }
        if (result.error && fromMenu) {
          this.notifyShell(result.error, "error");
        }
        return result;
      }

      if (target === "xiaoyuzhou") {
        const result = await openXiaoyuzhouLoginWindow(windowOpts, async (rawCredential) => {
          if (this.authGeneration.xiaoyuzhou !== expectedGen) return false;
          await this.syncSystemProxy();
          const completed = await completeXiaoyuzhouWebLogin(rawCredential);
          if (this.authGeneration.xiaoyuzhou !== expectedGen) return false;
          const hadSiblingBefore = Boolean(
            this.store.getWereadCookie() || this.store.getXRawCredential(),
          );
          const prevAuthorized = this.viewAuthorized.xiaoyuzhou;
          const nextEpoch = this.revokeViewAuthSynchronously("xiaoyuzhou");
          const deviceId = getDeviceId(completed.credential.refreshToken);
          try {
            this.store.setXiaoyuzhouAuthState(
              completed.credential,
              completed.userInfo,
              deviceId,
            );
          } catch (error) {
            this.viewAuthEpoch.xiaoyuzhou -= 1;
            this.viewAuthorized.xiaoyuzhou = prevAuthorized;
            throw error;
          }
          this.xiaoyuzhouService.resetAccountEpoch();
          this.xiaoyuzhouService.syncAuthState();
          this.syncRecoveredSiblingService("xiaoyuzhou", hadSiblingBefore);
          committedEpoch = nextEpoch;
          return true;
        });

        if (
          result.ok &&
          committedEpoch !== null &&
          this.viewAuthEpoch.xiaoyuzhou === committedEpoch
        ) {
          this.modalOpen = false;
          this.updateViewLayout();
          this.broadcastSnapshot();
          const status = await this.reloadViewWithFreshEpoch("xiaoyuzhou", committedEpoch);
          if (status === "ok" && this.viewAuthEpoch.xiaoyuzhou === committedEpoch) {
            this.notifyShell("小宇宙登录成功");
          } else if (status === "failed" && this.viewAuthEpoch.xiaoyuzhou === committedEpoch) {
            this.notifyReloadFailed("xiaoyuzhou", "登录成功");
          }
          return result;
        }
        if (this.authGeneration.xiaoyuzhou !== expectedGen) {
          return { ok: false, canceled: true };
        }
        if (result.error && fromMenu) {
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
        const status = await this.reloadViewWithFreshEpoch("x", committedEpoch);
        if (status === "ok" && this.viewAuthEpoch.x === committedEpoch) {
          this.notifyShell("X 登录成功");
        } else if (status === "failed" && this.viewAuthEpoch.x === committedEpoch) {
          this.notifyReloadFailed("x", "登录成功");
        }
        return result;
      }
      if (this.authGeneration.x !== expectedGen) {
        return { ok: false, canceled: true };
      }
      if (result.error && fromMenu) {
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
      if (!isDesktopAppId(target)) {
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

    ipcMain.handle("touchfish:shell:open-quick-menu", (event, pos?: unknown) => {
      this.assertShellSender(event);
      if (!this.mainWindow || this.mainWindow.isDestroyed()) return;
      const prefs = this.store.getPreferences();
      const record = pos && typeof pos === "object" ? (pos as Record<string, unknown>) : {};
      const x = typeof record.x === "number" && Number.isFinite(record.x) ? Math.round(record.x) : undefined;
      const y = typeof record.y === "number" && Number.isFinite(record.y) ? Math.round(record.y) : undefined;

      // 使用 macOS 原生毛玻璃弹出菜单，天然浮于 WebContentsView 之上且零遮挡
      const quickMenu = Menu.buildFromTemplate([
        {
          label: "刷新",
          accelerator: "CmdOrCtrl+R",
          click: () => {
            this.reloadActiveView();
            this.notifyShell("已刷新");
          },
        },
        { type: "separator" },
        {
          label: "深色外观",
          type: "radio",
          checked: prefs.theme === "dark",
          click: () => this.setTheme("dark"),
        },
        {
          label: "浅色外观",
          type: "radio",
          checked: prefs.theme === "light",
          click: () => this.setTheme("light"),
        },
        { type: "separator" },
        {
          label: "显示图片",
          type: "checkbox",
          checked: prefs.showImg,
          click: (item) => this.setShowImg(item.checked),
        },
        {
          label: `加大字号（当前 ${prefs.fontSize}）`,
          enabled: prefs.fontSize < 24,
          click: () => this.setFontSize(prefs.fontSize + 1),
        },
        {
          label: "减小字号",
          enabled: prefs.fontSize > 12,
          click: () => this.setFontSize(prefs.fontSize - 1),
        },
        {
          label: "窗口置顶",
          type: "checkbox",
          checked: prefs.alwaysOnTop,
          click: (item) => {
            this.setAlwaysOnTop(item.checked);
            this.notifyShell(item.checked ? "已置顶" : "已取消置顶");
          },
        },
        { type: "separator" },
        {
          label: "设置…",
          accelerator: "CmdOrCtrl+,",
          click: () => {
            this.mainWindow?.webContents.send("touchfish:shell:open-settings");
          },
        },
      ]);

      quickMenu.popup({
        window: this.mainWindow,
        ...(x !== undefined && y !== undefined ? { x, y } : {}),
      });
    });

    ipcMain.handle("touchfish:shell:open-login", async (event, target: unknown) => {
      this.assertShellSender(event);
      if (!isDesktopAppId(target)) {
        return { ok: false, error: "不支持的应用标识" };
      }
      return this.openLogin(target);
    });

    ipcMain.handle("touchfish:shell:save-manual-x", async (event, payload: unknown) => {
      this.assertShellSender(event);
      const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      let cookie = typeof record.cookie === "string" ? record.cookie.trim() : "";
      let authorization =
        typeof record.authorization === "string" ? record.authorization.trim() : "";

      // 支持直接粘贴浏览器「Copy as cURL」一键提取 Cookie 与 Authorization
      const curlCandidate =
        typeof record.curlText === "string" && record.curlText.trim()
          ? record.curlText.trim()
          : /^curl\s+/i.test(cookie)
            ? cookie
            : "";
      if (curlCandidate) {
        const parsed = parseCurlForXCredential(curlCandidate);
        if (!parsed) {
          return {
            ok: false,
            error:
              "未在 cURL 中识别到完整的 Cookie 与 Authorization，请确认复制的是已登录的 X 接口请求",
          };
        }
        cookie = parsed.cookie;
        authorization = parsed.authorization;
      }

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
          error instanceof Error && /钥匙串|影响其他账号/.test(error.message)
            ? error.message
            : "无法保存 X 登录信息，请检查系统钥匙串权限后重试";
        return { ok: false, error: msg };
      }

      this.xService.notifyCredentialChanged();
      this.syncRecoveredSiblingService("x", hadWereadBefore);
      this.modalOpen = false;
      this.updateViewLayout();
      this.broadcastSnapshot();
      const status = await this.reloadViewWithFreshEpoch("x", nextEpoch);
      if (status === "ok" && this.viewAuthEpoch.x === nextEpoch) {
        this.notifyShell("X 登录成功");
      } else if (status === "failed" && this.viewAuthEpoch.x === nextEpoch) {
        this.notifyReloadFailed("x", "登录信息已保存");
      }
      return { ok: true };
    });

    ipcMain.handle("touchfish:shell:clear-auth", async (event, target: unknown) => {
      this.assertShellSender(event);
      if (!isDesktopAppId(target)) {
        return { ok: false, error: "不支持的应用标识" };
      }

      this.authGeneration[target] += 1;
      this.closeActiveLoginWindow(target);
      const hadSiblingBefore =
        target === "weread"
          ? Boolean(this.store.getXRawCredential() || this.store.getXiaoyuzhouAuthState().credential)
          : target === "x"
            ? Boolean(this.store.getWereadCookie() || this.store.getXiaoyuzhouAuthState().credential)
            : Boolean(this.store.getWereadCookie() || this.store.getXRawCredential());
      const prevAuthorized = this.viewAuthorized[target];
      const nextEpoch = this.revokeViewAuthSynchronously(target);
      try {
        if (target === "weread") {
          this.store.clearWereadCredential();
        } else if (target === "xiaoyuzhou") {
          this.store.clearXiaoyuzhouCredential();
        } else {
          this.store.clearXCredential();
        }
      } catch {
        this.viewAuthEpoch[target] -= 1;
        this.viewAuthorized[target] = prevAuthorized;
        return {
          ok: false,
          error: "退出登录失败，请检查系统钥匙串权限后重试",
        };
      }

      this.syncRecoveredSiblingService(target, hadSiblingBefore);

      if (target === "weread") {
        this.wereadService.syncCookie("");
      } else if (target === "xiaoyuzhou") {
        this.xiaoyuzhouService.syncClearedAuth();
      } else {
        this.xService.notifyCredentialChanged();
      }
      // 先同步设置面板状态，再等待视图重载
      this.broadcastSnapshot();

      const status = await this.reloadViewWithFreshEpoch(target, nextEpoch);
      const label = appLabel(target);
      if (status === "ok" && this.viewAuthEpoch[target] === nextEpoch) {
        this.notifyShell(`已退出${label}`);
      } else if (status === "failed" && this.viewAuthEpoch[target] === nextEpoch) {
        this.notifyReloadFailed(target, "已退出登录");
      }

      return { ok: true, snapshot: this.getSnapshot() };
    });

    ipcMain.on("touchfish:webview:message", (event: IpcMainEvent, message: WebviewMessage) => {
      if (!message || typeof message.command !== "string") return;

      let sourceApp: DesktopAppId | null = null;
      if (this.wereadView && event.sender === this.wereadView.webContents) {
        sourceApp = "weread";
      } else if (this.xiaoyuzhouView && event.sender === this.xiaoyuzhouView.webContents) {
        sourceApp = "xiaoyuzhou";
      } else if (this.xView && event.sender === this.xView.webContents) {
        sourceApp = "x";
      }
      if (!sourceApp) return;

      // 仅允许持有当前有效文档 epoch 的页面调用主进程接口，彻底杜绝旧页面跨号操作
      const frameUrl = event.senderFrame?.url || "";
      if (!this.isFrameAuthorizedForApp(sourceApp, frameUrl)) return;

      const allowlist =
        sourceApp === "weread"
          ? WEREAD_ALLOWED_COMMANDS
          : sourceApp === "xiaoyuzhou"
            ? XIAOYUZHOU_ALLOWED_COMMANDS
            : X_ALLOWED_COMMANDS;
      if (!allowlist.has(message.command)) return;

      if (message.command === "TOGGLE_SHOW_IMG") {
        const next = Boolean(message.payload);
        this.store.updatePreferences({ showImg: next });
        this.notifyShell(next ? "已显示图片" : "已隐藏图片");
        this.broadcastSnapshot();
        return;
      }
      if (message.command === "SAVE_FONT_SIZE" || message.command === "SET_FONTSIZE") {
        const prefs = this.store.updatePreferences({ fontSize: Number(message.payload) });
        (["weread", "xiaoyuzhou", "x"] as DesktopAppId[]).forEach((appId) => {
          if (appId === sourceApp) return;
          this.sendToView(appId, {
            command: "SET_CONFIG",
            payload: { fontSize: prefs.fontSize },
          });
        });
        this.broadcastSnapshot();
        return;
      }
      if (
        message.command === "WEREAD_SAVE_SCROLL_POSITION" ||
        message.command === "SAVE_SCROLL_POSITION" ||
        message.command === "XIAOYUZHOU_SAVE_SCROLL_POSITION"
      ) {
        this.store.setScrollPosition(sourceApp, Number(message.payload) || 0);
        return;
      }

      if (sourceApp === "weread") {
        void this.wereadService.handleMessage(message);
      } else if (sourceApp === "xiaoyuzhou") {
        void this.xiaoyuzhouService.handleMessage(message);
      } else {
        void this.xService.handleMessage(message);
      }
    });
  }

  private focusOrCreateMainWindow() {
    if (!this.store) return;
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      if (this.mainWindow.isMinimized()) this.mainWindow.restore();
      this.mainWindow.show();
      this.mainWindow.focus();
      if (process.platform === "darwin") {
        app.focus({ steal: true });
      }
      return;
    }
    this.createMainWindow();
  }

  private createMainWindow() {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.focusOrCreateMainWindow();
      return;
    }
    const prefs = this.store.getPreferences();
    const bounds = clampWindowBoundsToDisplays(prefs.windowBounds);
    const isMac = process.platform === "darwin";
    nativeTheme.themeSource = prefs.theme;
    const bg = isMac ? "#00000000" : prefs.theme === "light" ? "#ffffff" : "#16181e";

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
      ...(isMac
        ? {
            vibrancy: "under-window" as const,
            visualEffectState: "active" as const,
          }
        : {}),
      titleBarStyle: isMac ? "hiddenInset" : "default",
      trafficLightPosition: isMac ? { x: 14, y: 17 } : undefined,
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
    this.xiaoyuzhouView = this.createWebview("xiaoyuzhou");
    this.xView = this.createWebview("x");
    this.mainWindow.contentView.addChildView(this.wereadView);
    this.mainWindow.contentView.addChildView(this.xiaoyuzhouView);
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
      this.viewAuthorized.xiaoyuzhou = false;
      this.viewAuthorized.x = false;
      void this.wereadService.dispose();
      this.xiaoyuzhouService.pause();
      if (this.wereadView && !this.wereadView.webContents.isDestroyed()) {
        this.wereadView.webContents.close();
      }
      if (this.xiaoyuzhouView && !this.xiaoyuzhouView.webContents.isDestroyed()) {
        this.xiaoyuzhouView.webContents.close();
      }
      if (this.xView && !this.xView.webContents.isDestroyed()) {
        this.xView.webContents.close();
      }
      this.wereadView = null;
      this.xiaoyuzhouView = null;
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
      // 单实例锁未拿到时立即退出，避免 macOS 程序坞闪出第二个图标
      app.exit(0);
      return;
    }

    app.on("second-instance", () => {
      this.focusOrCreateMainWindow();
    });

    app.whenReady().then(async () => {
      // 启动时先同步 macOS 系统代理设置，确保从访达/应用程序直接启动也能正常访问 X
      await this.syncSystemProxy();
      // 让主进程内全局 fetch（如 x-client-transaction-id）走 Chromium 网络栈以自动继承 macOS 系统代理，
      // 并使用独立无持久化会话与 omit 凭据，避免带出任何浏览器 Cookie
      const fetchSession = session.fromPartition("touchfish-net-fetch");
      globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
        fetchSession.fetch(
          input as Parameters<typeof net.fetch>[0],
          { ...(init || {}), credentials: "omit" } as Parameters<typeof net.fetch>[1],
        )) as typeof fetch;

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

      this.xiaoyuzhouService = new XiaoyuzhouDesktopService({
        getAuthState: () => this.store.getXiaoyuzhouAuthState(),
        saveAuthState: (credential, userInfo, deviceId) => {
          this.store.setXiaoyuzhouAuthState(credential, userInfo, deviceId);
          this.broadcastSnapshot();
        },
        clearAuthState: () => {
          this.store.clearXiaoyuzhouCredential();
          this.broadcastSnapshot();
        },
        postMessage: (msg) => this.sendToView("xiaoyuzhou", msg),
        notify: (text, level) => this.notifyShell(text, level),
        onAuthRequired: (reason) => this.notifyAuthRequired("xiaoyuzhou", reason),
        onAuthChanged: () => this.broadcastSnapshot(),
        onWebviewLogout: () => {
          const nextEpoch = this.revokeViewAuthSynchronously("xiaoyuzhou");
          void this.reloadViewWithFreshEpoch("xiaoyuzhou", nextEpoch);
        },
        onOpenWebLogin: () => this.openLogin("xiaoyuzhou"),
        beforeRequest: () => this.syncSystemProxy(),
      });

      this.xService = new XDesktopService({
        getRawCredential: () => this.store.getXRawCredential(),
        postMessage: (msg) => this.sendToView("x", msg),
        notify: (text, level) => this.notifyShell(text, level),
        onAuthRequired: (reason) => this.notifyAuthRequired("x", reason),
        beforeRequest: () => this.syncSystemProxy(),
        downloadImage: async (opts) => {
          await this.syncSystemProxy();
          const savedName = await downloadXImageWithSaveDialog(this.mainWindow, opts);
          if (savedName) {
            this.notifyShell(`图片已保存：${savedName}`);
          }
        },
      });

      this.registerProtocol();
      this.registerIpc();

      // 开发态运行时同步将 Dock 图标切为客户端新版图标（打包态由 TouchFish.icns 接管）
      if (!app.isPackaged && process.platform === "darwin") {
        const devIconPath = path.resolve(__dirname, "..", "assets", "icon.png");
        if (fs.existsSync(devIconPath)) {
          app.dock?.setIcon(devIconPath);
        }
      }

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
          if (target === "xiaoyuzhou") {
            this.mainWindow?.webContents.send("touchfish:shell:open-settings", "xiaoyuzhou");
            return;
          }
          void this.openLogin(target, true);
        },
        xiaoyuzhouPlayPause: () => this.xiaoyuzhouService.sendPlayPauseCommand(),
        xiaoyuzhouNextEpisode: () => this.xiaoyuzhouService.sendNextEpisodeCommand(),
      });

      if (this.store.hasCredentialLoadError()) {
        this.notifyShell("无法读取登录信息，请检查钥匙串权限", "error");
      }

      app.on("activate", () => {
        this.focusOrCreateMainWindow();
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
