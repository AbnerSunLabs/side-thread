import * as fs from "fs";
import * as path from "path";
import type { DesktopTheme } from "./secretStore";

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

  // 拒绝任意 .. 路径段，避免绕过目录边界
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

export function injectDesktopHtml(
  html: string,
  options: {
    showImg: boolean;
    fontSize: number;
    theme: DesktopTheme;
    themeCss: string;
  },
): string {
  const themeKind = options.theme === "light" ? "vscode-light" : "vscode-dark";
  const bootstrap = [
    `<meta name="referrer" content="no-referrer" />`,
    `<style id="touchfish-theme-vars">${options.themeCss}</style>`,
    `<script>`,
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
    `    if (ev && ev.data && ev.data.command === "TOUCHFISH_SET_THEME") {`,
    `      window.__touchfishTheme = ev.data.payload === "light" ? "light" : "dark";`,
    `      apply(window.__touchfishTheme);`,
    `    }`,
    `  });`,
    `})();`,
    `</script>`,
  ].join("\n");

  let result = html;
  if (result.includes("</head>")) {
    result = result.replace("</head>", `${bootstrap}\n</head>`);
  } else {
    result = `${bootstrap}\n${result}`;
  }

  result = result.replace(
    /<body([^>]*)>/i,
    `<body$1 data-vscode-theme-kind="${themeKind}" data-theme="${options.theme}">`,
  );

  return result;
}
