import * as fs from "fs";
import * as path from "path";
import type { DesktopAppId, DesktopTheme } from "./secretStore";

export const BOOTSTRAP_SCRIPT_PATH = "/__touchfish_bootstrap.js";
export const THEME_STYLE_PATH = "/__touchfish_theme.css";

/**
 * 按应用收敛的内容安全策略：
 * - script-src 'self' 禁止任何内联脚本与 eval
 * - connect-src 'none' / frame-src 'none' / object-src 'none' / form-action 'none'
 * - img-src / media-src 按应用白名单限制到官方图床与媒体域名，防止正文请求任意第三方 HTTPS
 */
export function getWebviewCsp(target: DesktopAppId): string {
  const imgSrc =
    target === "weread"
      ? "img-src 'self' https://*.weread.qq.com https://weread.qq.com https://*.qq.com https://qq.com https://*.qpic.cn https://qpic.cn https://*.gtimg.cn https://gtimg.cn https://*.qlogo.cn https://qlogo.cn https://*.image.myqcloud.com https://*.file.myqcloud.com https://*.myqcloud.com data: blob:"
      : target === "xiaoyuzhou"
        ? "img-src 'self' https: data: blob:"
        : "img-src 'self' https://*.twimg.com https://*.x.com https://*.twitter.com data: blob:";
  const mediaSrc =
    target === "weread"
      ? "media-src 'none'"
      : target === "xiaoyuzhou"
        ? "media-src 'self' https: blob:"
        : "media-src 'self' https://*.twimg.com https://*.x.com blob:";

  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    imgSrc,
    mediaSrc,
    "font-src 'self' data:",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

/**
 * 严格校验静态资源路径，阻断 ../ 越界、绝对路径逃逸、空字节与软链逃逸。
 */
export function resolveStaticAssetPath(rootDir: string, rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }

  if (decoded.includes("\0") || decoded.includes("\\")) {
    return null;
  }

  const trimmed = decoded.replace(/^\/+/, "");
  const relative = trimmed === "" ? "index.html" : trimmed;

  const segments = relative.split("/");
  if (segments.some(seg => seg === "..")) {
    return null;
  }

  let realRoot: string;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    return null;
  }

  const candidate = path.resolve(realRoot, relative);
  if (candidate !== realRoot && !candidate.startsWith(`${realRoot}${path.sep}`)) {
    return null;
  }

  try {
    const stat = fs.statSync(candidate);
    if (!stat.isFile()) return null;
    const realCandidate = fs.realpathSync(candidate);
    if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${path.sep}`)) {
      return null;
    }
    return realCandidate;
  } catch {
    return null;
  }
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

export function buildBootstrapScript(options: {
  showImg: boolean;
  fontSize: number;
  theme: DesktopTheme;
}): string {
  return [
    `window.showImg = ${safeJsonForScript(options.showImg)};`,
    `window.fontSize = ${safeJsonForScript(options.fontSize)};`,
    `window.__touchfishTheme = ${safeJsonForScript(options.theme)};`,
    `(function(){`,
    `  var apply = function(theme){`,
    `    var kind = theme === "light" ? "vscode-light" : "vscode-dark";`,
    `    if (document.body) {`,
    `      document.body.setAttribute("data-vscode-theme-kind", kind);`,
    `      document.body.setAttribute("data-theme", theme === "light" ? "light" : "dark");`,
    `    }`,
    `  };`,
    `  if (document.readyState === "loading") {`,
    `    document.addEventListener("DOMContentLoaded", function(){ apply(window.__touchfishTheme); }, { once: true });`,
    `  } else {`,
    `    apply(window.__touchfishTheme);`,
    `  }`,
    `  window.addEventListener("message", function(ev){`,
    `    if (ev.origin !== window.location.origin) return;`,
    `    if (ev.data && ev.data.command === "TOUCHFISH_SET_THEME") {`,
    `      window.__touchfishTheme = ev.data.payload === "light" ? "light" : "dark";`,
    `      apply(window.__touchfishTheme);`,
    `    }`,
    `  });`,
    `})();`,
  ].join("\n");
}

export function injectDesktopHtml(
  html: string,
  options: {
    theme: DesktopTheme;
  },
): string {
  const themeKind = options.theme === "light" ? "vscode-light" : "vscode-dark";
  const headInject = [
    `<meta name="referrer" content="no-referrer" />`,
    `<link rel="stylesheet" href="${THEME_STYLE_PATH}" />`,
    `<script src="${BOOTSTRAP_SCRIPT_PATH}"></script>`,
  ].join("\n");

  let result = html;
  if (result.includes("</head>")) {
    result = result.replace("</head>", `${headInject}\n</head>`);
  } else {
    result = `${headInject}\n${result}`;
  }

  result = result.replace(
    /<body([^>]*)>/i,
    `<body$1 data-vscode-theme-kind="${themeKind}" data-theme="${options.theme}">`,
  );

  return result;
}
