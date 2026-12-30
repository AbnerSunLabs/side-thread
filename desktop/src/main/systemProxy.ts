/**
 * 从 Electron（macOS 系统代理设置）解析并同步代理环境变量给主进程网络请求（axios）。
 * 从访达/应用程序目录启动的 macOS 桌面应用不会继承终端里的 HTTPS_PROXY，
 * 此模块按需把系统代理同步到主进程，同时保留本地与微信读书直连。
 */

const DIRECT_HOSTS = ["127.0.0.1", "localhost", "weread.qq.com", "i.weread.qq.com"];

/**
 * 解析 Chromium/Electron session.resolveProxy() 返回的 PAC 风格字符串，
 * 例如 "PROXY 127.0.0.1:7890; DIRECT" 或 "HTTPS proxy.local:8443"。
 */
export function parseResolvedProxyUrl(proxyString: string): string | null {
  if (!proxyString || typeof proxyString !== "string") return null;
  const entries = proxyString
    .split(";")
    .map(part => part.trim())
    .filter(Boolean);

  for (const entry of entries) {
    if (/^DIRECT$/i.test(entry)) return null;
    const match = entry.match(/^(PROXY|HTTP|HTTPS)\s+([^\s;]+)$/i);
    if (!match) continue;
    const scheme = match[1].toUpperCase() === "HTTPS" ? "https" : "http";
    const hostPort = match[2].trim();
    if (!hostPort || /[\r\n\0]/.test(hostPort)) continue;
    return `${scheme}://${hostPort}`;
  }
  return null;
}

function mergeNoProxy(existing: string | undefined): string {
  const items = new Set(
    String(existing || "")
      .split(",")
      .map(s => s.trim())
      .filter(Boolean),
  );
  for (const host of DIRECT_HOSTS) {
    items.add(host);
  }
  return Array.from(items).join(",");
}

export class SystemProxyBridge {
  private readonly hadExternalProxy: boolean;
  private lastInjectedProxy: string | null = null;

  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {
    // 若用户从终端显式注入了代理变量，则完全尊重外部环境变量，不覆盖
    this.hadExternalProxy = Boolean(
      env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy,
    );
  }

  public async syncFromResolver(
    resolveProxy: (url: string) => Promise<string>,
    probeUrl = "https://x.com",
  ): Promise<string | null> {
    if (this.hadExternalProxy) {
      return this.env.HTTPS_PROXY || this.env.https_proxy || null;
    }

    try {
      const raw = await resolveProxy(probeUrl);
      const parsed = parseResolvedProxyUrl(raw);
      if (parsed) {
        this.env.HTTPS_PROXY = parsed;
        this.env.HTTP_PROXY = parsed;
        this.env.NO_PROXY = mergeNoProxy(this.env.NO_PROXY);
        this.lastInjectedProxy = parsed;
        return parsed;
      }

      // 系统代理已关闭：清掉之前由本模块自动写入的环境变量
      if (this.lastInjectedProxy) {
        if (this.env.HTTPS_PROXY === this.lastInjectedProxy) delete this.env.HTTPS_PROXY;
        if (this.env.HTTP_PROXY === this.lastInjectedProxy) delete this.env.HTTP_PROXY;
        this.lastInjectedProxy = null;
      }
      return null;
    } catch {
      return this.lastInjectedProxy;
    }
  }
}
