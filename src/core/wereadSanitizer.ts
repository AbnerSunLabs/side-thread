/**
 * 微信读书章节 HTML 与 CSS 清洗器（主进程与前端共用）：
 * 1. 先容错解码 HTML 实体再清洗，防止实体编码的脚本在前端 decodeChapterHtml 后复活；
 * 2. 剔除脚本、嵌入式标签、表单、内联事件与危险协议；
 * 3. 限制图片仅允许官方微信读书/腾讯图床与头像域名或常见位图 data URI；
 * 4. 使用完整的字符级 CSS 词法器（识别字符串、转义与注释），剥离 @ 规则与嵌套条件块，
 *    并对普通选择器做结构化作用域约束，禁止任何选择器突破正文子树影响翻页等外围控件。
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
  "image.myqcloud.com",
  "file.myqcloud.com",
  "myqcloud.com",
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
  for (let pass = 0; pass < 2; pass += 1) {
    if (!/&(?:#|lt;)/i.test(result)) break;
    const decoded = result.replace(
      /&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));/gi,
      (match, hex?: string, dec?: string, named?: string) => {
        if (hex) return safeFromCodePoint(Number.parseInt(hex, 16));
        if (dec) return safeFromCodePoint(Number.parseInt(dec, 10));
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
 * 字符级 CSS 词法器：正确识别引号字符串、反斜杠转义与注释，
 * 跳过顶层 @ 规则（含带嵌套块与字符串内花括号的 @media/@supports），
 * 仅提取顶层普通规则的 { selector, declarations }。
 */
function parseTopLevelCssRules(rawCss: string): Array<{ selector: string; body: string }> {
  const css = rawCss.replace(/<\/?style[^>]*>/gi, "");
  const rules: Array<{ selector: string; body: string }> = [];
  const len = css.length;
  let i = 0;

  const skipWsAndComments = () => {
    while (i < len) {
      if (/\s/.test(css[i])) {
        i += 1;
        continue;
      }
      if (css[i] === "/" && css[i + 1] === "*") {
        i += 2;
        while (i < len && !(css[i] === "*" && css[i + 1] === "/")) {
          i += 1;
        }
        i = Math.min(len, i + 2);
        continue;
      }
      break;
    }
  };

  // 推进跳过一个引号字符串或转义字符，返回消耗的原文片段
  const readStringOrChar = (): string => {
    const ch = css[i];
    if (ch === "\\" && i + 1 < len) {
      const pair = css.slice(i, i + 2);
      i += 2;
      return pair;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let buf = quote;
      i += 1;
      while (i < len) {
        const cur = css[i];
        if (cur === "\\" && i + 1 < len) {
          buf += css.slice(i, i + 2);
          i += 2;
          continue;
        }
        buf += cur;
        i += 1;
        if (cur === quote) break;
      }
      return buf;
    }
    if (ch === "/" && css[i + 1] === "*") {
      i += 2;
      while (i < len && !(css[i] === "*" && css[i + 1] === "/")) {
        i += 1;
      }
      i = Math.min(len, i + 2);
      return " ";
    }
    i += 1;
    return ch;
  };

  const skipBlock = () => {
    let depth = 1;
    i += 1; // 跳过起始 '{'
    while (i < len && depth > 0) {
      const ch = css[i];
      if (ch === '"' || ch === "'" || ch === "\\" || (ch === "/" && css[i + 1] === "*")) {
        readStringOrChar();
        continue;
      }
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
      i += 1;
    }
  };

  while (i < len) {
    skipWsAndComments();
    if (i >= len) break;

    // 顶层 @ 规则（@import/@media/@supports/@keyframes 等）整体跳过，但字符串/声明里的 @ 绝不受影响
    if (css[i] === "@") {
      i += 1;
      while (i < len) {
        const ch = css[i];
        if (ch === '"' || ch === "'" || ch === "\\" || (ch === "/" && css[i + 1] === "*")) {
          readStringOrChar();
          continue;
        }
        if (ch === ";") {
          i += 1;
          break;
        }
        if (ch === "{") {
          skipBlock();
          break;
        }
        i += 1;
      }
      continue;
    }

    // 读取选择器直到顶层 '{' 或 ';'
    let selector = "";
    let foundBrace = false;
    while (i < len) {
      const ch = css[i];
      if (ch === '"' || ch === "'" || ch === "\\" || (ch === "/" && css[i + 1] === "*")) {
        selector += readStringOrChar();
        continue;
      }
      if (ch === "{") {
        foundBrace = true;
        break;
      }
      if (ch === ";" || ch === "}") {
        i += 1;
        break;
      }
      selector += ch;
      i += 1;
    }

    if (!foundBrace) continue;

    // 读取规则声明体，跳过内部意外嵌套块，识别字符串中的花括号
    i += 1; // 跳过 '{'
    let body = "";
    let depth = 1;
    while (i < len && depth > 0) {
      const ch = css[i];
      if (ch === '"' || ch === "'" || ch === "\\" || (ch === "/" && css[i + 1] === "*")) {
        body += readStringOrChar();
        continue;
      }
      if (ch === "{") {
        depth += 1;
        i += 1;
        continue;
      }
      if (ch === "}") {
        depth -= 1;
        i += 1;
        continue;
      }
      if (depth === 1) {
        body += ch;
      }
      i += 1;
    }

    const trimmedSelector = selector.trim();
    const trimmedBody = body.trim();
    if (trimmedSelector && trimmedBody) {
      rules.push({ selector: trimmedSelector, body: trimmedBody });
    }
  }

  return rules;
}

function splitCssDeclarations(rawDecls: string): string[] {
  const parts: string[] = [];
  let buf = "";
  const len = rawDecls.length;
  let i = 0;

  while (i < len) {
    const ch = rawDecls[i];
    if (ch === "\\" && i + 1 < len) {
      buf += rawDecls.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      buf += quote;
      i += 1;
      while (i < len) {
        const cur = rawDecls[i];
        if (cur === "\\" && i + 1 < len) {
          buf += rawDecls.slice(i, i + 2);
          i += 2;
          continue;
        }
        buf += cur;
        i += 1;
        if (cur === quote) break;
      }
      continue;
    }
    if (ch === ";") {
      if (buf.trim()) parts.push(buf.trim());
      buf = "";
      i += 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function splitSelectorList(rawSelectors: string): string[] {
  const parts: string[] = [];
  let buf = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  const len = rawSelectors.length;
  let i = 0;

  while (i < len) {
    const ch = rawSelectors[i];
    if (ch === "\\" && i + 1 < len) {
      buf += rawSelectors.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      buf += quote;
      i += 1;
      while (i < len) {
        const cur = rawSelectors[i];
        if (cur === "\\" && i + 1 < len) {
          buf += rawSelectors.slice(i, i + 2);
          i += 2;
          continue;
        }
        buf += cur;
        i += 1;
        if (cur === quote) break;
      }
      continue;
    }
    if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "," && parenDepth === 0 && bracketDepth === 0) {
      if (buf.trim()) parts.push(buf.trim());
      buf = "";
      i += 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

/**
 * 校验并标准化单个选择器，确保它只能命中正文容器子树内部：
 * - 拒绝含 :has() 或带外围容器名、兄弟组合符越界（如 .xhtml-content + .reader-footer）的选择器；
 * - 剥离已有的作用域前缀后再统一加一次，彻底避免字符串前缀欺骗或双重叠加。
 */
function scopeSingleSelector(rawSel: string, scopePrefix: string): string | null {
  const sel = rawSel.trim();
  if (!sel) return null;

  // 禁止关系伪类 :has() 以及宿主/外部阅读器类名，防止向上或向兄弟节点越界
  if (/:has\s*\(/i.test(sel)) return null;
  if (/\.(?:reader-footer|reader-header|reader-view|weread-header)\b/i.test(sel)) {
    return null;
  }

  if (!scopePrefix) {
    // 主进程预清洗阶段同样拦截以兄弟组合符开头或越界目标的选择器
    if (/^[+~>]/.test(sel)) return null;
    if (/\.(?:xhtml-content|weread-app)\s*[+~]/i.test(sel)) return null;
    return sel;
  }

  // 若选择器已以作用域前缀开头，先结构化剥离前缀并严格检查剩余部分，不允许出现 + / ~ 越出正文根
  let inner = sel;
  if (inner === scopePrefix) {
    return scopePrefix;
  }
  if (inner.startsWith(scopePrefix)) {
    const rest = inner.slice(scopePrefix.length).trim();
    if (!rest) return scopePrefix;
    // 前缀后紧跟 + 或 ~ 会匹配正文根的兄弟节点（如翻页按钮），必须拒绝
    if (/^[+~]/.test(rest)) return null;
    inner = rest.replace(/^>\s*/, "");
    if (!inner || /^[+~>]/.test(inner)) return null;
  }

  // 拒绝内部任何以 .xhtml-content + / ~ 尝试跳出容器的写法
  if (/\.(?:xhtml-content|weread-app)\s*[+~]/i.test(inner)) return null;

  if (/^(?:html|body|:root)$/i.test(inner)) {
    return scopePrefix;
  }
  const withoutRoot = inner.replace(/^(?:html|body|:root)(?:\s*>\s*|\s+)/i, "").trim();
  if (!withoutRoot || /^[+~>]/.test(withoutRoot)) return null;
  return `${scopePrefix} ${withoutRoot}`;
}

export function sanitizeInlineStyle(rawStyle: string): string {
  if (!rawStyle) return "";
  const cleaned = String(rawStyle)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/url\s*\([^)]*\)/gi, "none");

  return splitCssDeclarations(cleaned)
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
  const normalizedPrefix = scopePrefix.trim();
  const parsedRules = parseTopLevelCssRules(String(rawCss));
  const scopedRules: string[] = [];

  for (const rule of parsedRules) {
    const safeDecls = sanitizeInlineStyle(rule.body);
    if (!safeDecls) continue;

    const scopedSelectors = splitSelectorList(rule.selector)
      .map(sel => scopeSingleSelector(sel, normalizedPrefix))
      .filter((sel): sel is string => Boolean(sel));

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
