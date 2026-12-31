import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import {
  BOOTSTRAP_SCRIPT_PATH,
  buildBootstrapScript,
  getWebviewCsp,
  injectDesktopHtml,
  resolveStaticAssetPath,
  THEME_STYLE_PATH,
} from "../src/main/protocol";

test("resolveStaticAssetPath resolves valid files and blocks traversal/symlink escapes", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-proto-"));
  const rootDir = path.join(base, "web");
  const outsideFile = path.join(base, "secret.txt");
  try {
    fs.mkdirSync(path.join(rootDir, "assets"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "index.html"), "<html><body>ok</body></html>");
    fs.writeFileSync(path.join(rootDir, "assets", "app.js"), "console.log(1);");
    fs.writeFileSync(outsideFile, "top-secret");
    fs.symlinkSync(outsideFile, path.join(rootDir, "escape.txt"));

    assert.equal(
      resolveStaticAssetPath(rootDir, "/"),
      fs.realpathSync(path.join(rootDir, "index.html")),
    );
    assert.equal(
      resolveStaticAssetPath(rootDir, "/assets/app.js"),
      fs.realpathSync(path.join(rootDir, "assets", "app.js")),
    );

    assert.equal(resolveStaticAssetPath(rootDir, "/../secret.txt"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/%2e%2e/secret.txt"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/assets/../../secret.txt"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/..\\secret.txt"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/index.html\0.png"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/escape.txt"), null);
    assert.equal(resolveStaticAssetPath(rootDir, "/%E0%A4%A"), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("injectDesktopHtml uses external bootstrap/theme links and per-app strict CSP", () => {
  const raw = "<!doctype html><html><head><title>T</title></head><body><div id='root'></div></body></html>";
  const html = injectDesktopHtml(raw, { theme: "light" });

  assert.match(html, /data-vscode-theme-kind="vscode-light"/);
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.ok(html.includes(`<script src="${BOOTSTRAP_SCRIPT_PATH}"></script>`));
  assert.ok(html.includes(`<link rel="stylesheet" href="${THEME_STYLE_PATH}" />`));
  assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false);

  const wereadCsp = getWebviewCsp("weread");
  const xiaoyuzhouCsp = getWebviewCsp("xiaoyuzhou");
  const xCsp = getWebviewCsp("x");
  assert.match(wereadCsp, /script-src 'self'/);
  assert.match(wereadCsp, /img-src 'self' https:\/\/\*\.weread\.qq\.com/);
  assert.match(wereadCsp, /https:\/\/\*\.qlogo\.cn/);
  assert.match(wereadCsp, /https:\/\/\*\.image\.myqcloud\.com/);
  assert.equal(/\bhttps:\s/.test(wereadCsp), false);
  assert.match(wereadCsp, /media-src 'none'/);
  assert.match(wereadCsp, /connect-src 'none'/);
  assert.match(xiaoyuzhouCsp, /script-src 'self'/);
  assert.match(xiaoyuzhouCsp, /img-src 'self' https: data: blob:/);
  assert.match(xiaoyuzhouCsp, /media-src 'self' https: blob:/);
  assert.match(xiaoyuzhouCsp, /connect-src 'none'/);
  assert.equal(xiaoyuzhouCsp.includes("http:"), false);
  assert.match(xCsp, /img-src 'self' https:\/\/\*\.twimg\.com/);
  assert.equal(/\bhttps:\s/.test(xCsp), false);

  const script = buildBootstrapScript({ showImg: false, fontSize: 16, theme: "light" });
  assert.match(script, /window\.showImg = false;/);
  assert.match(script, /window\.fontSize = 16;/);
  assert.match(script, /ev\.origin !== window\.location\.origin/);
});
