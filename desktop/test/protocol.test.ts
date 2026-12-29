import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { injectDesktopHtml, resolveStaticAssetPath } from "../src/main/protocol";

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

    // 路径越权与软链逃逸必须全部拦截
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

test("injectDesktopHtml injects theme kind, referrer meta, and windowConfig", () => {
  const raw = "<!doctype html><html><head><title>T</title></head><body><div id='root'></div></body></html>";
  const html = injectDesktopHtml(raw, {
    showImg: false,
    fontSize: 16,
    theme: "light",
    themeCss: ":root{--vscode-foreground:#111;}",
  });

  assert.match(html, /data-vscode-theme-kind="vscode-light"/);
  assert.match(html, /window\.showImg = false;/);
  assert.match(html, /window\.fontSize = 16;/);
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /--vscode-foreground:#111;/);
});
