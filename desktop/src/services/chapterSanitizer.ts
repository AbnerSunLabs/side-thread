/**
 * 清洗微信读书章节 HTML 与 CSS，移除脚本、内联事件、危险协议与危险嵌入标签，
 * 保留正文文本与常规排版结构（段落、标题、图片、脚注链接等），不影响划线 range 计算。
 */

const BLOCKED_CONTAINER_TAGS = [
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "svg",
  "math",
  "noscript",
  "template",
  "textarea",
  "select",
  "button",
];

const BLOCKED_VOID_TAGS = [
  "base",
  "meta",
  "link",
  "input",
  "param",
  "source",
  "track",
];

function isSafeUrl(raw: string, attrName: string): boolean {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f\s]+/g, "").toLowerCase();
  if (!cleaned) return true;
  if (cleaned.startsWith("#") || cleaned.startsWith("/")) return true;
  if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) return true;
  // 仅图片 src 允许常见位图 data URI，禁止 svg/html
  if (
    attrName === "src" &&
    /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(cleaned)
  ) {
    return true;
  }
  return false;
}

export function sanitizeChapterHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  let html = String(rawHtml);

  // 移除注释（防止条件注释或畸形绕过）
  html = html.replace(/<!--[\s\S]*?-->/g, "");

  // 移除成对高危标签及其内部载荷
  for (const tag of BLOCKED_CONTAINER_TAGS) {
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
    const openRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    const closeRe = new RegExp(`<\\/${tag}\\s*>`, "gi");
    html = html.replace(pairRe, "").replace(openRe, "").replace(closeRe, "");
  }

  // 移除高危单标签
  for (const tag of BLOCKED_VOID_TAGS) {
    const re = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    html = html.replace(re, "");
  }

  // 清洗所有保留标签上的属性：移除 on* 事件处理器、危险 URL 与 srcdoc
  html = html.replace(/<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^>]*?)?(\/?)>/g, (full, tagName, attrs = "", selfClose = "") => {
    if (!attrs) return full;
    let safeAttrs = attrs;

    // 移除所有 on* 内联事件与 srcdoc / formaction
    safeAttrs = safeAttrs.replace(
      /\s+(?:on[a-z0-9_-]+|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
      "",
    );

    // 校验 href / src / xlink:href / poster / action
    safeAttrs = safeAttrs.replace(
      /\s+(href|src|xlink:href|poster|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (match: string, attr: string, dq?: string, sq?: string, bare?: string) => {
        const val = dq ?? sq ?? bare ?? "";
        if (isSafeUrl(val, attr.toLowerCase())) {
          return match;
        }
        return "";
      },
    );

    // 清洗内联 style 中的 expression / javascript / url()
    safeAttrs = safeAttrs.replace(
      /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (_match: string, dq?: string, sq?: string) => {
        const rawStyle = dq ?? sq ?? "";
        const cleanStyle = sanitizeChapterCss(rawStyle).replace(/"/g, "'");
        return cleanStyle ? ` style="${cleanStyle}"` : "";
      },
    );

    return `<${tagName}${safeAttrs}${selfClose}>`;
  });

  return html;
}

export function sanitizeChapterCss(rawCss: string): string {
  if (!rawCss) return "";
  let css = String(rawCss);

  // 禁止逃逸 </style> 标签
  css = css.replace(/<\/?style[^>]*>/gi, "");
  // 移除注释避免拆分关键词绕过
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // 移除 @import / @charset / @namespace
  css = css.replace(/@(?:import|charset|namespace)\b[^;]*;?/gi, "");
  // 移除旧式脚本表达式和行为绑定
  css = css.replace(/expression\s*\([^)]*\)/gi, "");
  css = css.replace(/(?:behavior|-moz-binding)\s*:[^;{}]*;?/gi, "");
  css = css.replace(/javascript\s*:/gi, "");
  // 移除所有 url(...) 外部资源引用，防止通过 CSS 外带数据或拉取非白名单内容
  css = css.replace(/url\s*\([^)]*\)/gi, "none");

  return css.trim();
}
