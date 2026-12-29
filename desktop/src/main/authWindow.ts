import { BrowserWindow, session, type Cookie } from "electron";

export interface LoginResult {
  ok: boolean;
  canceled?: boolean;
  error?: string;
}

function serializeCookies(cookies: Cookie[]): string {
  const seen = new Map<string, string>();
  for (const c of cookies) {
    if (!c.name) continue;
    seen.set(c.name, c.value);
  }
  return Array.from(seen.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function isAllowedLoginUrl(rawUrl: string, allowedHosts: string[]): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some(domain => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/**
 * 内置微信读书官方网页登录窗：使用内存会话（不落明文 Cookie 到磁盘），
 * 扫码登录拿到 wr_vid + wr_skey 后自动关闭并回传 Cookie。
 */
export async function openWereadLoginWindow(
  parent: BrowserWindow | null,
  onCaptured: (cookie: string) => void | Promise<void>,
): Promise<LoginResult> {
  const partition = `touchfish-login-weread-${Date.now()}`;
  const loginSession = session.fromPartition(partition, { cache: false });

  return new Promise<LoginResult>((resolve) => {
    let settled = false;
    let checking = false;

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
      resolve(result);
    };

    const win = new BrowserWindow({
      width: 480,
      height: 680,
      parent: parent || undefined,
      modal: false,
      title: "登录微信读书 — TouchFish",
      autoHideMenuBar: true,
      webPreferences: {
        session: loginSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    const allowedHosts = ["weread.qq.com", "qq.com", "wechat.com", "weixin.qq.com"];

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedLoginUrl(url, allowedHosts)) {
        void win.loadURL(url);
      }
      return { action: "deny" };
    });

    win.webContents.on("will-navigate", (event, url) => {
      if (!isAllowedLoginUrl(url, allowedHosts)) {
        event.preventDefault();
      }
    });

    const checkCookies = async () => {
      if (settled || checking) return;
      checking = true;
      try {
        const cookies = await loginSession.cookies.get({ url: "https://weread.qq.com" });
        const hasVid = cookies.some(c => c.name === "wr_vid" && Boolean(c.value));
        const hasSkey = cookies.some(c => c.name === "wr_skey" && Boolean(c.value));
        if (hasVid && hasSkey) {
          const serialized = serializeCookies(cookies);
          await onCaptured(serialized);
          await finish({ ok: true });
        }
      } catch (error) {
        await finish({
          ok: false,
          error: error instanceof Error ? error.message : "保存微信读书凭据失败",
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
    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    void win.loadURL("https://weread.qq.com/");
  });
}

/**
 * 内置 X 官方网页登录窗：通过 webRequest 捕获真实 Bearer Authorization 头，
 * 同时等待 auth_token 与 ct0 Cookie 齐全后自动保存并关闭。
 */
export async function openXLoginWindow(
  parent: BrowserWindow | null,
  onCaptured: (cookie: string, authorization: string) => void | Promise<void>,
): Promise<LoginResult> {
  const partition = `touchfish-login-x-${Date.now()}`;
  const loginSession = session.fromPartition(partition, { cache: false });

  return new Promise<LoginResult>((resolve) => {
    let settled = false;
    let checking = false;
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
      resolve(result);
    };

    const win = new BrowserWindow({
      width: 520,
      height: 740,
      parent: parent || undefined,
      modal: false,
      title: "登录 X — TouchFish",
      autoHideMenuBar: true,
      webPreferences: {
        session: loginSession,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    const allowedHosts = [
      "x.com",
      "twitter.com",
      "accounts.google.com",
      "appleid.apple.com",
      "arkoselabs.com",
      "funcaptcha.com",
      "challenges.cloudflare.com",
    ];

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedLoginUrl(url, allowedHosts)) {
        void win.loadURL(url);
      }
      return { action: "deny" };
    });

    win.webContents.on("will-navigate", (event, url) => {
      if (!isAllowedLoginUrl(url, allowedHosts)) {
        event.preventDefault();
      }
    });

    const checkReady = async () => {
      if (settled || checking || !capturedAuth) return;
      checking = true;
      try {
        const [xCookies, twCookies] = await Promise.all([
          loginSession.cookies.get({ url: "https://x.com" }),
          loginSession.cookies.get({ url: "https://twitter.com" }),
        ]);
        const merged = [...twCookies, ...xCookies];
        const hasAuthToken = merged.some(c => c.name === "auth_token" && Boolean(c.value));
        const hasCt0 = merged.some(c => c.name === "ct0" && Boolean(c.value));
        if (hasAuthToken && hasCt0) {
          const serialized = serializeCookies(merged);
          await onCaptured(serialized, capturedAuth);
          await finish({ ok: true });
        }
      } catch (error) {
        await finish({
          ok: false,
          error: error instanceof Error ? error.message : "保存 X 凭据失败",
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
          "https://api.twitter.com/*",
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

    win.on("closed", () => {
      void finish({ ok: false, canceled: true });
    });

    void win.loadURL("https://x.com/i/flow/login");
  });
}
