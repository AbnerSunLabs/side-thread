import { BrowserWindow, session, type Cookie } from "electron";

export interface LoginResult {
  ok: boolean;
  canceled?: boolean;
  error?: string;
}

export interface LoginWindowOptions {
  parent: BrowserWindow | null;
  onWindowCreated?: (win: BrowserWindow) => void;
  onWindowClosed?: () => void;
}

export function serializeCookies(cookies: Cookie[]): string {
  const seen = new Map<string, string>();
  for (const c of cookies) {
    if (!c.name) continue;
    seen.set(c.name, c.value);
  }
  return Array.from(seen.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

/**
 * 精确白名单校验：普通项仅匹配完全一致的主机名；以 `*.` 开头的项匹配子域，
 * 避免放行父域时把子框架专用域误暴露给主文档。
 */
export function isAllowedLoginUrl(rawUrl: string, allowedPatterns: string[]): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return allowedPatterns.some((pattern) => {
      const normalized = pattern.toLowerCase();
      if (normalized.startsWith("*.")) {
        const suffix = normalized.slice(1); // ".example.com"
        return host.endsWith(suffix) && host.length > suffix.length;
      }
      return host === normalized;
    });
  } catch {
    return false;
  }
}

export function hasRequiredWereadCookies(cookies: Pick<Cookie, "name" | "value">[]): boolean {
  const hasVid = cookies.some(c => c.name === "wr_vid" && Boolean(c.value));
  const hasSkey = cookies.some(c => c.name === "wr_skey" && Boolean(c.value));
  return hasVid && hasSkey;
}

export function hasRequiredXCookies(cookies: Pick<Cookie, "name" | "value">[]): boolean {
  const hasAuthToken = cookies.some(c => c.name === "auth_token" && Boolean(c.value));
  const hasCt0 = cookies.some(c => c.name === "ct0" && Boolean(c.value));
  return hasAuthToken && hasCt0;
}

function buildStandardChromeUserAgent(rawUa: string): string {
  // 去掉 Electron/TouchFish 标识，避免 X 与 Google 登录页误判为不安全内嵌浏览器
  return rawUa
    .replace(/\s*Electron\/[^\s]+/gi, "")
    .replace(/\s*TouchFish\/[^\s]+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function lockDownLoginSession(loginSession: Electron.Session) {
  // 第三方登录页默认拒绝一切权限申请与文件下载
  loginSession.setPermissionCheckHandler(() => false);
  loginSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  loginSession.on("will-download", (_event, item) => {
    item.cancel();
  });
  const cleanUa = buildStandardChromeUserAgent(loginSession.getUserAgent());
  if (cleanUa) {
    loginSession.setUserAgent(cleanUa);
  }
}

function attachNavigationGuards(
  win: BrowserWindow,
  allowedMainHosts: string[],
  allowedFrameHosts: string[],
) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedLoginUrl(url, allowedMainHosts)) {
      win.loadURL(url).catch(() => {});
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedLoginUrl(url, allowedMainHosts)) {
      event.preventDefault();
    }
  });

  win.webContents.on("will-redirect", (event, url, _isInPlace, isMainFrame) => {
    const hosts = isMainFrame ? allowedMainHosts : allowedFrameHosts;
    if (!isAllowedLoginUrl(url, hosts)) {
      event.preventDefault();
    }
  });

  win.webContents.on("will-frame-navigate", (event) => {
    const targetUrl = event.url;
    if (!targetUrl || targetUrl === "about:blank") return;
    if (!isAllowedLoginUrl(targetUrl, allowedFrameHosts)) {
      event.preventDefault();
    }
  });

  // 禁止第三方登录页通过 beforeunload 阻断用户关闭登录窗
  win.webContents.on("will-prevent-unload", (event) => {
    event.preventDefault();
  });
}

/**
 * 内置微信读书官方网页登录窗：使用内存会话（不落明文 Cookie 到磁盘），
 * 扫码登录拿到 wr_vid + wr_skey 后自动关闭并回传 Cookie。
 */
export async function openWereadLoginWindow(
  options: LoginWindowOptions,
  onCaptured: (cookie: string) => boolean | Promise<boolean>,
): Promise<LoginResult> {
  const partition = `touchfish-login-weread-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const loginSession = session.fromPartition(partition, { cache: false });
  lockDownLoginSession(loginSession);

  return new Promise<LoginResult>((resolve) => {
    let settled = false;
    let checking = false;
    let recheckPending = false;
    let closingByUser = false;

    const finish = async (result: LoginResult) => {
      if (settled) return;
      settled = true;
      try {
        await loginSession.clearStorageData();
      } catch {
        // 清理临时会话失败不影响流程
      }
      if (!win.isDestroyed()) {
        win.close();
      }
      options.onWindowClosed?.();
      resolve(result);
    };

    const win = new BrowserWindow({
      width: 480,
      height: 680,
      parent: options.parent || undefined,
      modal: false,
      title: "登录微信读书 — TouchFish",
      autoHideMenuBar: true,
      webPreferences: {
        session: loginSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        devTools: false,
      },
    });
    options.onWindowCreated?.(win);

    // 主文档与子框架白名单严格区分，主文档仅允许精确官方登录主机
    const allowedMainHosts = [
      "weread.qq.com",
      "open.weixin.qq.com",
      "wx.qq.com",
      "wx2.qq.com",
    ];
    const allowedFrameHosts = [
      ...allowedMainHosts,
      "res.wx.qq.com",
      "lp.open.weixin.qq.com",
      "*.weread.qq.com",
    ];
    attachNavigationGuards(win, allowedMainHosts, allowedFrameHosts);

    const checkCookies = async () => {
      if (settled || closingByUser || win.isDestroyed()) return;
      if (checking) {
        recheckPending = true;
        return;
      }
      checking = true;
      try {
        const cookies = await loginSession.cookies.get({ url: "https://weread.qq.com" });
        if (settled || closingByUser || win.isDestroyed()) return;
        if (hasRequiredWereadCookies(cookies)) {
          const serialized = serializeCookies(cookies);
          const committed = await onCaptured(serialized);
          if (committed) {
            await finish({ ok: true });
          } else {
            await finish({ ok: false, canceled: true });
          }
        }
      } catch {
        await finish({
          ok: false,
          error: "无法保存微信读书登录信息，请检查系统钥匙串权限后重试",
        });
      } finally {
        checking = false;
        if (recheckPending && !settled && !closingByUser && !win.isDestroyed()) {
          recheckPending = false;
          void checkCookies();
        }
      }
    };

    loginSession.cookies.on("changed", () => {
      void checkCookies();
    });
    win.webContents.on("did-finish-load", () => {
      void checkCookies();
    });
    win.webContents.on("did-fail-load", (_event, errorCode, _desc, _url, isMainFrame) => {
      if (settled || closingByUser || win.isDestroyed()) return;
      if (isMainFrame && errorCode !== -3) {
        void finish({
          ok: false,
          error: "微信读书登录页加载失败，请检查网络后重试",
        });
      }
    });
    win.on("close", () => {
      closingByUser = true;
    });
    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    win.loadURL("https://weread.qq.com/").catch(() => {
      if (settled || closingByUser || win.isDestroyed()) return;
      void finish({
        ok: false,
        error: "微信读书登录页加载失败，请检查网络后重试",
      });
    });
  });
}

/**
 * 内置 X 官方网页登录窗：通过 webRequest 捕获真实 Bearer Authorization 头，
 * 同时等待 x.com 域下 auth_token 与 ct0 Cookie 齐全后自动保存并关闭。
 */
export async function openXLoginWindow(
  options: LoginWindowOptions,
  onCaptured: (cookie: string, authorization: string) => boolean | Promise<boolean>,
): Promise<LoginResult> {
  const partition = `touchfish-login-x-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const loginSession = session.fromPartition(partition, { cache: false });
  lockDownLoginSession(loginSession);

  return new Promise<LoginResult>((resolve) => {
    let settled = false;
    let checking = false;
    let recheckPending = false;
    let closingByUser = false;
    let capturedAuth = "";

    const finish = async (result: LoginResult) => {
      if (settled) return;
      settled = true;
      try {
        loginSession.webRequest.onBeforeSendHeaders(null);
        await loginSession.clearStorageData();
      } catch {
        // 清理临时会话失败不影响流程
      }
      if (!win.isDestroyed()) {
        win.close();
      }
      options.onWindowClosed?.();
      resolve(result);
    };

    const win = new BrowserWindow({
      width: 520,
      height: 740,
      parent: options.parent || undefined,
      modal: false,
      title: "登录 X — TouchFish",
      autoHideMenuBar: true,
      webPreferences: {
        session: loginSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        devTools: false,
      },
    });
    options.onWindowCreated?.(win);

    const allowedMainHosts = [
      "x.com",
      "www.x.com",
      "twitter.com",
      "www.twitter.com",
      "accounts.google.com",
      "appleid.apple.com",
    ];
    const allowedFrameHosts = [
      ...allowedMainHosts,
      "*.x.com",
      "*.twitter.com",
      "*.arkoselabs.com",
      "*.funcaptcha.com",
      "challenges.cloudflare.com",
    ];
    attachNavigationGuards(win, allowedMainHosts, allowedFrameHosts);

    const checkReady = async () => {
      if (settled || closingByUser || !capturedAuth || win.isDestroyed()) return;
      if (checking) {
        recheckPending = true;
        return;
      }
      checking = true;
      try {
        const xCookies = await loginSession.cookies.get({ url: "https://x.com" });
        if (settled || closingByUser || win.isDestroyed()) return;
        if (hasRequiredXCookies(xCookies)) {
          const serialized = serializeCookies(xCookies);
          const committed = await onCaptured(serialized, capturedAuth);
          if (committed) {
            await finish({ ok: true });
          } else {
            await finish({ ok: false, canceled: true });
          }
        }
      } catch {
        await finish({
          ok: false,
          error: "无法保存 X 登录信息，请检查系统钥匙串权限后重试",
        });
      } finally {
        checking = false;
        if (recheckPending && !settled && !closingByUser && !win.isDestroyed()) {
          recheckPending = false;
          void checkReady();
        }
      }
    };

    loginSession.webRequest.onBeforeSendHeaders(
      {
        urls: [
          "https://x.com/i/api/*",
          "https://api.x.com/*",
        ],
      },
      (details, callback) => {
        const authHeader =
          details.requestHeaders["authorization"] ||
          details.requestHeaders["Authorization"];
        if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
          capturedAuth = authHeader;
          void checkReady();
        }
        callback({ requestHeaders: details.requestHeaders });
      },
    );

    loginSession.cookies.on("changed", () => {
      void checkReady();
    });

    win.webContents.on("did-fail-load", (_event, errorCode, _desc, _url, isMainFrame) => {
      if (settled || closingByUser || win.isDestroyed()) return;
      if (isMainFrame && errorCode !== -3) {
        void finish({
          ok: false,
          error: "X 登录页加载失败，请检查网络或代理后重试",
        });
      }
    });

    win.on("close", () => {
      closingByUser = true;
    });

    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    win.loadURL("https://x.com/i/flow/login").catch(() => {
      if (settled || closingByUser || win.isDestroyed()) return;
      void finish({
        ok: false,
        error: "X 登录页加载失败，请检查网络或代理后重试",
      });
    });
  });
}
