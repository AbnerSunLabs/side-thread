/**
 * 微信读书章节 HTML 与 CSS 清洗器（主进程与前端共用）：
 * 1. 先解码 HTML 实体再清洗，防止 &lt;script&gt; 在前端 decodeChapterHtml 后复活；
 * 2. 剔除脚本、嵌入式标签、表单、内联事件与危险协议；
 * 3. 限制图片仅允许官方微信读书/腾讯图床域名或常见位图 data URI；
 * 4. 将章节样式严格限定在 `.weread-app .xhtml-content` 作用域内，禁止影响阅读器外围控件。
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

const ALLOWED_IMAGE_DOMAINS = [
  "weread.qq.com",
  "qq.com",
  "qpic.cn",
  "gtimg.cn",
];

const NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeHtmlEntitiesForSanitize(input: string): string {
  if (!input || !input.includes("&")) return input;
  let result = input;
  // 最多解两层嵌套实体，防双重编码绕过
  for (let pass = 0; pass < 2; pass += 1) {
    if (!result.includes("&lt;") && !result.includes("&#")) break;
    const decoded = result.replace(
      /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi,
      (match, hex?: string, dec?: string, named?: string) => {
        if (hex) {
          const code = Number.parseInt(hex, 16);
          return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
        }
        if (dec) {
          const code = Number.parseInt(dec, 10);
          return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
        }
        if (named) {
          const key = named.toLowerCase();
          if (key in NAMED_ENTITIES) return NAMED_ENTITIES[key];
        }
        return match;
      },
    );
    if (decoded === result) break;
    result = decoded;
  }
  return result;
}

function stripControlAndWhitespace(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) continue;
    const ch = input[i];
    if (/\s/.test(ch)) continue;
    out += ch;
  }
  return out;
}

export function isAllowedWeReadImageUrl(rawUrl: string): boolean {
  const cleaned = stripControlAndWhitespace(rawUrl);
  if (!cleaned) return false;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(cleaned)) {
    return true;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_IMAGE_DOMAINS.some(
      domain => host === domain || host.endsWith(`.${domain}`),
    );
  } catch {
    return false;
  }
}

export function isSafeChapterAttrUrl(raw: string, attrName: string): boolean {
  const cleaned = stripControlAndWhitespace(raw);
  if (!cleaned) return true;
  if (attrName === "src" || attrName === "poster") {
    return isAllowedWeReadImageUrl(cleaned);
  }
  const lower = cleaned.toLowerCase();
  if (lower.startsWith("#")) return true;
  if (lower.startsWith("https://") || lower.startsWith("http://")) return true;
  return false;
}

export function sanitizeChapterCss(rawCss: string, scopePrefix = ".weread-app .xhtml-content"): string {
  if (!rawCss) return "";
  let css = String(rawCss);

  css = css.replace(/<\/?style[^>]*>/gi, "");
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  // 移除所有 @ 规则（@import/@font-face/@keyframes/@media 等），防止绕过作用域或外链加载
  css = css.replace(/@[a-z-]+\b[^{;]*(?:\{[^{}]*\}|;)/gi, "");
  css = css.replace(/expression\s*\([^)]*\)/gi, "");
  css = css.replace(/(?:behavior|-moz-binding)\s*:[^;{}]*;?/gi, "");
  css = css.replace(/javascript\s*:/gi, "");
  css = css.replace(/url\s*\([^)]*\)/gi, "none");

  // 仅保留简单声明块，并强制将每个选择器限定在正文容器作用域内
  const scopedRules: string[] = [];
  const ruleRe = /([^{}@]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRe.exec(css)) !== null) {
    const rawSelectors = match[1].trim();
    const rawDecls = match[2].trim();
    if (!rawSelectors || !rawDecls) continue;

    // 过滤可覆盖阅读器外围控件的定位/层级/全局重置属性
    const safeDecls = rawDecls
      .split(";")
      .map(part => part.trim())
      .filter(Boolean)
      .filter(decl => {
        const prop = decl.split(":")[0]?.trim().toLowerCase() || "";
        if (!prop || !/^[a-z-]+$/.test(prop)) return false;
        if (
          prop === "position" ||
          prop === "z-index" ||
          prop === "pointer-events" ||
          prop === "all" ||
          prop === "content" ||
          prop === "behavior" ||
          prop === "-moz-binding"
        ) {
          return false;
        }
        return true;
      })
      .join("; ");

    if (!safeDecls) continue;

    const scopedSelectors = rawSelectors
      .split(",")
      .map(sel => sel.trim())
      .filter(Boolean)
      .map(sel => {
        // html / body / :root 映射到正文根容器，避免污染外层界面
        if (/^(?:html|body|:root)$/i.test(sel)) {
          return scopePrefix;
        }
        const cleanedSel = sel.replace(/^(?:html|body|:root)\s+/i, "");
        return `${scopePrefix} ${cleanedSel}`;
      });

    if (scopedSelectors.length > 0) {
      scopedRules.push(`${scopedSelectors.join(", ")} { ${safeDecls}; }`);
    }
  }

  return scopedRules.join("\n");
}

function sanitizeInlineStyle(rawStyle: string): string {
  const cleaned = rawStyle
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none");

  return cleaned
    .split(";")
    .map(part => part.trim())
    .filter(Boolean)
    .filter(decl => {
      const prop = decl.split(":")[0]?.trim().toLowerCase() || "";
      if (!prop || !/^[a-z-]+$/.test(prop)) return false;
      return (
        prop !== "position" &&
        prop !== "z-index" &&
        prop !== "pointer-events" &&
        prop !== "all" &&
        prop !== "content" &&
        prop !== "behavior" &&
        prop !== "-moz-binding"
      );
    })
    .join("; ");
}

export function sanitizeChapterHtml(rawHtml: string): string {
  if (!rawHtml) return "";
  // 先解码实体（如 &lt;script&gt;），保证清洗发生在最终 HTML 结构上
  let html = decodeHtmlEntitiesForSanitize(String(rawHtml));

  html = html.replace(/<!--[\s\S]*?-->/g, "");

  for (const tag of BLOCKED_CONTAINER_TAGS) {
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
    const openRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    const closeRe = new RegExp(`<\\/${tag}\\s*>`, "gi");
    html = html.replace(pairRe, "").replace(openRe, "").replace(closeRe, "");
  }

  for (const tag of BLOCKED_VOID_TAGS) {
    const re = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    html = html.replace(re, "");
  }

  html = html.replace(
    /<([a-zA-Z][a-zA-Z0-9:-]*)(\s[^>]*?)?(\/?)>/g,
    (full, tagName, attrs = "", selfClose = "") => {
      if (!attrs) return full;
      let safeAttrs = attrs;

      safeAttrs = safeAttrs.replace(
        /\s+(?:on[a-z0-9_-]+|srcdoc|formaction|srcset)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
        "",
      );

      safeAttrs = safeAttrs.replace(
        /\s+(href|src|xlink:href|poster|action)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
        (match: string, attr: string, dq?: string, sq?: string, bare?: string) => {
          const val = dq ?? sq ?? bare ?? "";
          if (isSafeChapterAttrUrl(val, attr.toLowerCase())) {
            return match;
          }
          return "";
        },
      );

      safeAttrs = safeAttrs.replace(
        /\s+style\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
        (_match: string, dq?: string, sq?: string) => {
          const rawStyle = dq ?? sq ?? "";
          const cleanStyle = sanitizeInlineStyle(rawStyle).replace(/"/g, "'");
          return cleanStyle ? ` style="${cleanStyle}"` : "";
        },
      );

      return `<${tagName}${safeAttrs}${selfClose}>`;
    },
  );

  return html;
}
