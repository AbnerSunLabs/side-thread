import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "..");
const distDir = path.join(desktopDir, "dist");

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function run() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const wereadDist = path.join(repoRoot, "weread", "dist");
  const xiaoyuzhouDist = path.join(repoRoot, "xiaoyuzhou", "dist");
  const xDist = path.join(repoRoot, "x", "dist");
  if (!fs.existsSync(path.join(wereadDist, "index.html"))) {
    throw new Error("未找到 weread/dist/index.html，请先构建 weread 前端");
  }
  if (!fs.existsSync(path.join(xiaoyuzhouDist, "index.html"))) {
    throw new Error("未找到 xiaoyuzhou/dist/index.html，请先构建 xiaoyuzhou 前端");
  }
  if (!fs.existsSync(path.join(xDist, "index.html"))) {
    throw new Error("未找到 x/dist/index.html，请先构建 x 前端");
  }

  // 主进程打包为单文件，仅排除 electron 与原生可选依赖
  await build({
    entryPoints: [path.join(desktopDir, "src/main/index.ts")],
    outfile: path.join(distDir, "main.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron", "bufferutil", "utf-8-validate"],
    sourcemap: false,
    minify: false,
  });

  await build({
    entryPoints: [path.join(desktopDir, "src/preload/shell.ts")],
    outfile: path.join(distDir, "preload-shell.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
  });

  await build({
    entryPoints: [path.join(desktopDir, "src/preload/webview.ts")],
    outfile: path.join(distDir, "preload-webview.js"),
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    external: ["electron"],
  });

  copyDir(path.join(desktopDir, "src/shell"), path.join(distDir, "shell"));
  copyDir(wereadDist, path.join(distDir, "webviews/weread"));
  copyDir(xiaoyuzhouDist, path.join(distDir, "webviews/xiaoyuzhou"));
  copyDir(xDist, path.join(distDir, "webviews/x"));

  console.log("[TouchFish] 桌面端构建完成:", distDir);
}

run().catch((err) => {
  console.error("[TouchFish] 构建失败:", err);
  process.exit(1);
});
