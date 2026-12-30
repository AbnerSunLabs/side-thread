import test from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeChapterCss,
  sanitizeChapterHtml,
} from "../src/services/chapterSanitizer";

test("sanitizeChapterHtml decodes entities safely (incl. out-of-range codepoints) and strips active content", () => {
  const dirty = `
    <!-- <script>bad()</script> -->
    &lt;script&gt;alert(1)&lt;/script&gt;
    &LT;img src="https://evil.example/track.png" onerror="evil()" /&GT;
    <p class="para" onclick="steal()">第一段&#999999999;&#x110000;&#xD800;<a href="javascript:alert(1)">坏链接</a><a href="#note1">脚注</a></p>
    <script>window.acquireVsCodeApi().postMessage({command:"WEREAD_ADD_THOUGHT"})</script>
    <img src="https://cdn.weread.qq.com/pic.png" onerror="evil()" alt="插图" />
    <img src="https://thirdwx.qlogo.cn/mmopen/avatar.png" alt="头像" />
    <img src="https://wfqqreader-1252317822.image.myqcloud.com/cover/87/38625087/s_38625087.jpg" alt="封面" />
    <img src="https://tracker.thirdparty.example/pixel.gif" alt="追踪像素" />
    <img src="data:image/svg+xml;base64,PHN2Zz4=" />
    <iframe src="https://evil.example"></iframe>
    <svg onload="evil()"><script>1</script></svg>
    <form action="https://evil.example"><input name="x" /></form>
  `;

  const clean = sanitizeChapterHtml(dirty);
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/<iframe/i.test(clean), false);
  assert.equal(/<svg/i.test(clean), false);
  assert.equal(/<form/i.test(clean), false);
  assert.equal(/on(?:click|error|load)\s*=/i.test(clean), false);
  assert.equal(/javascript:/i.test(clean), false);
  assert.equal(/data:image\/svg\+xml/i.test(clean), false);
  assert.equal(clean.includes("evil.example"), false);
  assert.equal(clean.includes("tracker.thirdparty.example"), false);
  assert.ok(clean.includes("第一段\uFFFD\uFFFD\uFFFD"));
  assert.ok(clean.includes('href="#note1"'));
  assert.ok(clean.includes('src="https://cdn.weread.qq.com/pic.png"'));
  assert.ok(clean.includes('src="https://thirdwx.qlogo.cn/mmopen/avatar.png"'));
  assert.ok(
    clean.includes(
      'src="https://wfqqreader-1252317822.image.myqcloud.com/cover/87/38625087/s_38625087.jpg"',
    ),
  );
});

test("sanitizeChapterCss strips nested @media/@supports blocks, scopes idempotently, and blocks UI hijacking", () => {
  const dirty = `
    /* trick */
    @import url("https://evil.example/a.css");
    @media print { p { display: none; color: yellow; } .chapter { margin: 0; } }
    @supports (display: grid) { p { background: green; } }
    body, .reader-header { position: fixed; z-index: 9999; pointer-events: none; color: #333; }
    p { line-height: 1.8; background: url("https://evil.example/leak?x=1"); width: expression(alert(1)); }
    </style><script>alert(1)</script><style>
  `;
  const cleanOnce = sanitizeChapterCss(dirty);
  assert.equal(/<\/style>/i.test(cleanOnce), false);
  assert.equal(/@import/i.test(cleanOnce), false);
  assert.equal(/@media/i.test(cleanOnce), false);
  assert.equal(/@supports/i.test(cleanOnce), false);
  // 条件块内的规则绝不能泄漏成无条件样式
  assert.equal(cleanOnce.includes("display: none"), false);
  assert.equal(cleanOnce.includes("color: yellow"), false);
  assert.equal(cleanOnce.includes("background: green"), false);
  assert.equal(/expression\s*\(/i.test(cleanOnce), false);
  assert.equal(/evil\.example/i.test(cleanOnce), false);
  assert.equal(/position\s*:/i.test(cleanOnce), false);
  assert.equal(/z-index\s*:/i.test(cleanOnce), false);
  assert.equal(/pointer-events\s*:/i.test(cleanOnce), false);
  assert.ok(cleanOnce.includes(".weread-app .xhtml-content { color: #333; }"));
  assert.ok(cleanOnce.includes(".weread-app .xhtml-content p { line-height: 1.8;"));

  // 幂等性：主进程清洗后前端再次限定作用域，绝不能产生双重 .weread-app .xhtml-content
  const cleanMain = sanitizeChapterCss(dirty, "");
  const cleanRendered = sanitizeChapterCss(cleanMain);
  const cleanTwice = sanitizeChapterCss(cleanRendered);
  assert.equal(cleanRendered, cleanOnce);
  assert.equal(cleanTwice, cleanOnce);
  assert.equal(cleanTwice.includes(".weread-app .xhtml-content .weread-app .xhtml-content"), false);
  // 禁止针对阅读器外围控件类名放行
  assert.equal(cleanOnce.includes(".reader-header"), false);
});

test("sanitizeChapterCss blocks sibling escape selectors and handles CSS strings/escapes accurately", () => {
  const css = `
    /* 合法字体名中含 @ 以及带转义引号的字符串，不得误删后续规则 */
    p { font-family: "@PingFang SC", "A\\"B"; color: #222; }
    h2 { font-size: 1.4em; }
    /* 条件块字符串内含花括号，不得提前闭合导致泄漏 */
    @media print {
      p::after { content: "}"; }
      p { display: none; color: yellow; }
    }
    /* 尝试通过兄弟组合器或 :has 越界影响页脚翻页按钮 */
    .weread-app .xhtml-content + .reader-footer { display: none; }
    .weread-app .xhtml-content ~ div { color: red; }
    .weread-app .xhtml-content:has(p) { background: black; }
    + .reader-footer { visibility: hidden; }
    ~ .reader-footer { opacity: 0; }
    .reader-footer button { color: green; }
  `;

  const cleaned = sanitizeChapterCss(css);
  assert.ok(cleaned.includes('font-family: "@PingFang SC"'));
  assert.ok(cleaned.includes(".weread-app .xhtml-content h2 { font-size: 1.4em; }"));
  assert.equal(cleaned.includes("display: none"), false);
  assert.equal(cleaned.includes("color: yellow"), false);
  assert.equal(cleaned.includes("reader-footer"), false);
  assert.equal(cleaned.includes(":has("), false);
  assert.equal(cleaned.includes("visibility: hidden"), false);
  assert.equal(cleaned.includes("opacity: 0"), false);
  assert.equal(cleaned.includes("color: red"), false);
  assert.equal(cleaned.includes("color: green"), false);
});
