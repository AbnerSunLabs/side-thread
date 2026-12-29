import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const repoRoot = path.resolve(desktopDir, "..");
const releaseDir = path.join(desktopDir, "release");
const appName = "TouchFish";
const bundleId = "com.abnersunlabs.touchfish";
const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, "package.json"), "utf-8"));

function runExec(cmd, args) {
  execFileSync(cmd, args, { stdio: "inherit" });
}

function createIcnsFromPng(pngPath, outIcnsPath) {
  const iconsetDir = path.join(releaseDir, `${appName}.iconset`);
  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.mkdirSync(iconsetDir, { recursive: true });

  const sizes = [
    [16, "icon_16x16.png"],
    [32, "icon_16x16@2x.png"],
    [32, "icon_32x32.png"],
    [64, "icon_32x32@2x.png"],
    [128, "icon_128x128.png"],
    [256, "icon_128x128@2x.png"],
    [256, "icon_256x256.png"],
    [512, "icon_256x256@2x.png"],
    [512, "icon_512x512.png"],
    [1024, "icon_512x512@2x.png"],
  ];

  for (const [size, filename] of sizes) {
    runExec("/usr/bin/sips", [
      "-z",
      String(size),
      String(size),
      pngPath,
      "--out",
      path.join(iconsetDir, filename),
    ]);
  }

  runExec("/usr/bin/iconutil", ["-c", "icns", iconsetDir, "-o", outIcnsPath]);
  fs.rmSync(iconsetDir, { recursive: true, force: true });
}

function setPlistKey(plistPath, key, value) {
  runExec("/usr/bin/plutil", ["-replace", key, "-string", value, plistPath]);
}

function main() {
  if (process.platform !== "darwin") {
    throw new Error("当前打包脚本仅支持 macOS");
  }

  const distDir = path.join(desktopDir, "dist");
  if (!fs.existsSync(path.join(distDir, "main.js"))) {
    throw new Error("未找到 desktop/dist/main.js，请先执行构建");
  }

  const electronBinary = require("electron");
  // electronBinary 形如 .../Electron.app/Contents/MacOS/Electron
  const electronAppPath = path.resolve(electronBinary, "../../..");
  if (!fs.existsSync(electronAppPath) || !electronAppPath.endsWith(".app")) {
    throw new Error(`未找到 Electron.app：${electronAppPath}`);
  }

  fs.mkdirSync(releaseDir, { recursive: true });
  const targetApp = path.join(releaseDir, `${appName}.app`);
  fs.rmSync(targetApp, { recursive: true, force: true });

  // 保留软链与框架结构复制 Electron.app
  runExec("/usr/bin/ditto", [electronAppPath, targetApp]);

  const contentsDir = path.join(targetApp, "Contents");
  const resourcesDir = path.join(contentsDir, "Resources");
  const macosDir = path.join(contentsDir, "MacOS");
  const plistPath = path.join(contentsDir, "Info.plist");

  // 重命名主可执行文件为 TouchFish
  const oldExec = path.join(macosDir, "Electron");
  const newExec = path.join(macosDir, appName);
  if (fs.existsSync(oldExec)) {
    fs.renameSync(oldExec, newExec);
  }

  // 生成应用图标
  const logoPng = path.join(repoRoot, "logo.png");
  if (fs.existsSync(logoPng)) {
    createIcnsFromPng(logoPng, path.join(resourcesDir, `${appName}.icns`));
    setPlistKey(plistPath, "CFBundleIconFile", `${appName}.icns`);
  }

  // 更新应用元信息
  setPlistKey(plistPath, "CFBundleName", appName);
  setPlistKey(plistPath, "CFBundleDisplayName", appName);
  setPlistKey(plistPath, "CFBundleExecutable", appName);
  setPlistKey(plistPath, "CFBundleIdentifier", bundleId);
  setPlistKey(plistPath, "CFBundleShortVersionString", pkg.version);
  setPlistKey(plistPath, "CFBundleVersion", pkg.version);

  // 移除默认的 Electron 示例包，写入 TouchFish 应用资源
  fs.rmSync(path.join(resourcesDir, "default_app.asar"), { force: true });
  const appDir = path.join(resourcesDir, "app");
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(appDir, { recursive: true });

  const runtimePkg = {
    name: "touchfish",
    productName: appName,
    version: pkg.version,
    main: "dist/main.js",
  };
  fs.writeFileSync(
    path.join(appDir, "package.json"),
    JSON.stringify(runtimePkg, null, 2),
  );
  runExec("/usr/bin/ditto", [distDir, path.join(appDir, "dist")]);

  // 本地 ad-hoc 签名，避免重命名可执行文件后 Gatekeeper/macOS 拒绝启动
  runExec("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", targetApp]);

  console.log(`[TouchFish] macOS 应用已打包完成: ${targetApp}`);
}

main();
