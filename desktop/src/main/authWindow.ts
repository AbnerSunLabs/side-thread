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

export function isAllowedLoginUrl(rawUrl: string, allowedHosts: string[]): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some(domain => host === domain || host.endsWith(`.${domain}`));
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

function lockDownLoginSession(loginSession: Electron.Session) {
  // 第三方登录页默认拒绝一切权限申请（摄像头、定位、通知、剪贴板等）
  loginSession.setPermissionCheckHandler(() => false);
  loginSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
}

function attachNavigationGuards(
  win: BrowserWindow,
  allowedMainHosts: string[],
  allowedFrameHosts: string[],
) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedLoginUrl(url, allowedMainHosts)) {
      void win.loadURL(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedLoginUrl(url, allowedMainHosts)) {
      event.preventDefault();
    }
  });

  // 服务端 3xx 重定向同样必须复检白名单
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

    const finish = async (result: LoginResult) => {
      if (settled) return;
      settled = true;
      options.onWindowClosed?.();
      try {
        await loginSession.clearStorageData();
      } catch {
        // 清理临时会话失败不影响流程
      }
      if (!win.isDestroyed()) {
        win.close();
      }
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

    const allowedMainHosts = ["weread.qq.com", "open.weixin.qq.com", "wx.qq.com"];
    const allowedFrameHosts = [...allowedMainHosts, "res.wx.qq.com", "lp.open.weixin.qq.com"];
    attachNavigationGuards(win, allowedMainHosts, allowedFrameHosts);

    const checkCookies = async () => {
      if (settled || checking || win.isDestroyed()) return;
      checking = true;
      try {
        const cookies = await loginSession.cookies.get({ url: "https://weread.qq.com" });
        if (settled || win.isDestroyed()) return;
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
          error: "保存微信读书凭据失败，请确认系统钥匙串可用后重试",
        });
      } finally {
        checking = false;
      }
    };

    loginSession.cookies.on("changed", () => {
      void checkCookies();
    });
    win.webContents.on("did-finish-load", () => {
      void checkCookies();
    });
    win.webContents.on("did-fail-load", (_event, errorCode, _desc, _url, isMainFrame) => {
      // -3 (ERR_ABORTED) 常见于正常跳转取消，不视为网络失败
      if (isMainFrame && errorCode !== -3) {
        void finish({
          ok: false,
          error: "微信读书登录页加载失败，请检查网络后重试",
        });
      }
    });
    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    win.loadURL("https://weread.qq.com/").catch(() => {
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
    let capturedAuth = "";

    const finish = async (result: LoginResult) => {
      if (settled) return;
      settled = true;
      options.onWindowClosed?.();
      try {
        loginSession.webRequest.onBeforeSendHeaders(null);
        await loginSession.clearStorageData();
      } catch {
        // 清理临时会话失败不影响流程
      }
      if (!win.isDestroyed()) {
        win.close();
      }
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
      "twitter.com",
      "accounts.google.com",
      "appleid.apple.com",
    ];
    const allowedFrameHosts = [
      ...allowedMainHosts,
      "arkoselabs.com",
      "funcaptcha.com",
      "challenges.cloudflare.com",
    ];
    attachNavigationGuards(win, allowedMainHosts, allowedFrameHosts);

    const checkReady = async () => {
      if (settled || checking || !capturedAuth || win.isDestroyed()) return;
      checking = true;
      try {
        // 仅读取实际请求域 https://x.com 的权威 Cookie，避免跨域同名字段互相覆盖
        const xCookies = await loginSession.cookies.get({ url: "https://x.com" });
        if (settled || win.isDestroyed()) return;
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
          error: "保存 X 凭据失败，请确认系统钥匙串可用后重试",
        });
      } finally {
        checking = false;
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
      if (isMainFrame && errorCode !== -3) {
        void finish({
          ok: false,
          error: "X 登录页加载失败，请检查网络或代理后重试",
        });
      }
    });

    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    win.loadURL("https://x.com/i/flow/login").catch(() => {
      void finish({
        ok: false,
        error: "X 登录页加载失败，请检查网络或代理后重试",
      });
    });
  });
}
