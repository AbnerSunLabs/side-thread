/**
 * 微信读书章节 HTML 与 CSS 清洗器（主进程与前端共用）：
 * 1. 先容错解码 HTML 实体再清洗，防止实体编码的脚本在前端 decodeChapterHtml 后复活；
 * 2. 剔除脚本、嵌入式标签、表单、内联事件与危险协议；
 * 3. 限制图片仅允许官方微信读书/腾讯图床与头像域名或常见位图 data URI；
 * 4. 用花括号深度解析完整剥离 @media/@supports 等条件块，再将普通样式幂等地限定在 `.weread-app .xhtml-content` 内。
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

export const ALLOWED_WEREAD_IMAGE_DOMAINS = [
  "weread.qq.com",
  "qq.com",
  "qpic.cn",
  "gtimg.cn",
  "qlogo.cn",
];

const NAMED_ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const BLOCKED_CSS_PROPS = new Set([
  "position",
  "z-index",
  "pointer-events",
  "all",
  "content",
  "behavior",
  "-moz-binding",
]);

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

function safeFromCodePoint(code: number): string {
  // 按 HTML 规范处理超界、零值与 UTF-16 代理区码点，绝不抛出 RangeError
  if (
    !Number.isFinite(code) ||
    code <= 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return "\uFFFD";
  }
  return String.fromCodePoint(code);
}

export function decodeHtmlEntitiesForSanitize(input: string): string {
  if (!input || !input.includes("&")) return input;
  let result = input;
  // 最多解两层嵌套实体，大小写不敏感匹配 &lt; / &#...;
  for (let pass = 0; pass < 2; pass += 1) {
    if (!/&(?:#|lt;)/i.test(result)) break;
    const decoded = result.replace(
      /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi,
      (match, hex?: string, dec?: string, named?: string) => {
        if (hex) {
          return safeFromCodePoint(Number.parseInt(hex, 16));
        }
        if (dec) {
          return safeFromCodePoint(Number.parseInt(dec, 10));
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
    return ALLOWED_WEREAD_IMAGE_DOMAINS.some(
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

/**
 * 按花括号深度完整剥离所有 @ 规则（包括带嵌套规则块的 @media / @supports / @keyframes），
 * 避免条件块内部规则泄漏为无条件全局规则。
 */
function stripCssAtRules(css: string): string {
  let out = "";
  let i = 0;
  const len = css.length;

  while (i < len) {
    if (css[i] === "@") {
      // 向前扫描到 ';' 或 '{'
      while (i < len && css[i] !== ";" && css[i] !== "{") {
        i += 1;
      }
      if (i < len && css[i] === ";") {
        i += 1;
        continue;
      }
      if (i < len && css[i] === "{") {
        let depth = 1;
        i += 1;
        while (i < len && depth > 0) {
          if (css[i] === "{") depth += 1;
          else if (css[i] === "}") depth -= 1;
          i += 1;
        }
        continue;
      }
      break;
    }
    out += css[i];
    i += 1;
  }
  return out;
}

export function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle) return "";
  const cleaned = String(rawStyle)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none");

  return cleaned
    .split(";")
    .map(part => part.trim())
    .filter(Boolean)
    .filter(decl => {
      const colonIdx = decl.indexOf(":");
      if (colonIdx <= 0) return false;
      const prop = decl.slice(0, colonIdx).trim().toLowerCase();
      if (!prop || !/^[a-z-]+$/.test(prop)) return false;
      return !BLOCKED_CSS_PROPS.has(prop);
    })
    .join("; ");
}

export function sanitizeChapterCss(
  rawCss: string,
  scopePrefix = ".weread-app .xhtml-content",
): string {
  if (!rawCss) return "";
  let css = String(rawCss);

  css = css.replace(/<\/?style[^>]*>/gi, "");
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  css = stripCssAtRules(css);
  css = css.replace(/expression\s*\([^)]*\)/gi, "");
  css = css.replace(/javascript\s*:/gi, "");
  css = css.replace(/url\s*\([^)]*\)/gi, "none");

  const normalizedPrefix = scopePrefix.trim();
  const scopedRules: string[] = [];
  const ruleRe = /([^{}@]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = ruleRe.exec(css)) !== null) {
    const rawSelectors = match[1].trim();
    const rawDecls = match[2].trim();
    if (!rawSelectors || !rawDecls) continue;

    const safeDecls = sanitizeInlineStyle(rawDecls);
    if (!safeDecls) continue;

    const scopedSelectors = rawSelectors
      .split(",")
      .map(sel => sel.trim())
      .filter(Boolean)
      .map(sel => {
        if (!normalizedPrefix) return sel;
        // 幂等保护：已包含目标作用域前缀的选择器不再重复叠加
        if (sel === normalizedPrefix || sel.startsWith(`${normalizedPrefix} `)) {
          return sel;
        }
        if (/^(?:html|body|:root)$/i.test(sel)) {
          return normalizedPrefix;
        }
        const cleanedSel = sel.replace(/^(?:html|body|:root)\s+/i, "");
        return `${normalizedPrefix} ${cleanedSel}`;
      });

    if (scopedSelectors.length > 0) {
      scopedRules.push(`${scopedSelectors.join(", ")} { ${safeDecls}; }`);
    }
  }

  return scopedRules.join("\n");
}

export function sanitizeChapterHtml(rawHtml: string): string {
  if (!rawHtml) return "";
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
