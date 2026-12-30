import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeChapterCss, sanitizeChapterHtml } from "../src/services/chapterSanitizer";

test("sanitizeChapterHtml strips active content while preserving reading markup", () => {
  const dirty = `
    <!-- <script>bad()</script> -->
    <p class="para" onclick="steal()">第一段<a href="javascript:alert(1)">坏链接</a><a href="#note1">脚注</a></p>
    <script>window.acquireVsCodeApi().postMessage({command:"WEREAD_ADD_THOUGHT"})</script>
    <img src="https://cdn.weread.qq.com/pic.png" onerror="evil()" alt="插图" />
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
  // 正文、安全图片与脚注保留
  assert.ok(clean.includes("第一段"));
  assert.ok(clean.includes('href="#note1"'));
  assert.ok(clean.includes('src="https://cdn.weread.qq.com/pic.png"'));
});

test("sanitizeChapterCss blocks style breakout, imports, expressions, and external urls", () => {
  const dirty = `
    /* trick */
    @import url("https://evil.example/a.css");
    p { color: #333; background: url("https://evil.example/leak?x=1"); width: expression(alert(1)); }
    </style><script>alert(1)</script><style>
  `;
  const clean = sanitizeChapterCss(dirty);
  assert.equal(/<\/style>/i.test(clean), false);
  assert.equal(/@import/i.test(clean), false);
  assert.equal(/expression\s*\(/i.test(clean), false);
  assert.equal(/evil\.example/i.test(clean), false);
  assert.ok(clean.includes("color: #333"));
});
