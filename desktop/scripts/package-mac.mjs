import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const releaseDir = path.join(desktopDir, "release");
const appName = "TouchFish";
const bundleId = "com.abnersunlabs.touchfish";
const pkg = JSON.parse(fs.readFileSync(path.join(desktopDir, "package.json"), "utf-8"));

function runExec(cmd, args) {
  execFileSync(cmd, args, { stdio: "inherit" });
}

function readPlistKey(plistPath, key) {
  return execFileSync("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", plistPath], {
    encoding: "utf-8",
  }).trim();
}

function createIcnsFromPng(pngPath, outIcnsPath) {
  // macOS iconutil 要求输入目录名必须以 .iconset 结尾
  const iconsetDir = path.join(releaseDir, `.${appName}-staging.iconset`);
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

function setPlistBool(plistPath, key, value) {
  runExec("/usr/bin/plutil", ["-replace", key, "-bool", value ? "YES" : "NO", plistPath]);
}

function atomicSwapApp(stagingApp, targetApp) {
  const backupApp = `${targetApp}.backup-${Date.now()}`;
  const hadExisting = fs.existsSync(targetApp);
  let movedOldToBackup = false;
  let movedNewToTarget = false;

  try {
    if (hadExisting) {
      // 替换前严格核验现有产物身份，缺失 Info.plist 或标识不匹配一律拒绝覆盖
      const oldPlist = path.join(targetApp, "Contents", "Info.plist");
      if (!fs.existsSync(oldPlist)) {
        throw new Error(`目标目录缺少 Info.plist，无法确认身份，已中止覆盖: ${targetApp}`);
      }
      if (readPlistKey(oldPlist, "CFBundleIdentifier") !== bundleId) {
        throw new Error(`目标目录不是 TouchFish 应用，已中止覆盖: ${targetApp}`);
      }
      fs.renameSync(targetApp, backupApp);
      movedOldToBackup = true;
    }
    fs.renameSync(stagingApp, targetApp);
    movedNewToTarget = true;
  } catch (error) {
    if (movedOldToBackup && !movedNewToTarget && fs.existsSync(backupApp) && !fs.existsSync(targetApp)) {
      fs.renameSync(backupApp, targetApp);
    }
    throw error;
  }

  // 新版本已上线，清理备份失败仅记录告警，绝不回滚已生效的新应用
  if (movedOldToBackup) {
    try {
      fs.rmSync(backupApp, { recursive: true, force: true });
    } catch {
      console.warn(`[TouchFish] 旧版本备份清理失败，可手动删除: ${backupApp}`);
    }
  }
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
  const electronAppPath = path.resolve(electronBinary, "../../..");
  if (!fs.existsSync(electronAppPath) || !electronAppPath.endsWith(".app")) {
    throw new Error(`未找到 Electron.app：${electronAppPath}`);
  }

  fs.mkdirSync(releaseDir, { recursive: true });
  const targetApp = path.join(releaseDir, `${appName}.app`);
  const stagingApp = path.join(releaseDir, `.${appName}-staging.app`);
  fs.rmSync(stagingApp, { recursive: true, force: true });

  try {
    // 先在暂存目录构建完整 .app，校验通过后再原子替换旧产物
    runExec("/usr/bin/ditto", [electronAppPath, stagingApp]);

    const contentsDir = path.join(stagingApp, "Contents");
    const resourcesDir = path.join(contentsDir, "Resources");
    const macosDir = path.join(contentsDir, "MacOS");
    const plistPath = path.join(contentsDir, "Info.plist");

    const oldExec = path.join(macosDir, "Electron");
    const newExec = path.join(macosDir, appName);
    if (fs.existsSync(oldExec)) {
      fs.renameSync(oldExec, newExec);
    }

    const iconPng = path.join(desktopDir, "assets", "icon.png");
    if (!fs.existsSync(iconPng)) {
      throw new Error(`未找到桌面端图标源文件: ${iconPng}`);
    }
    fs.rmSync(path.join(resourcesDir, "electron.icns"), { force: true });
    createIcnsFromPng(iconPng, path.join(resourcesDir, `${appName}.icns`));
    setPlistKey(plistPath, "CFBundleIconFile", `${appName}.icns`);

    setPlistKey(plistPath, "CFBundleName", appName);
    setPlistKey(plistPath, "CFBundleDisplayName", appName);
    setPlistKey(plistPath, "CFBundleExecutable", appName);
    setPlistKey(plistPath, "CFBundleIdentifier", bundleId);
    setPlistKey(plistPath, "CFBundleShortVersionString", pkg.version);
    setPlistKey(plistPath, "CFBundleVersion", pkg.version);
    // 在 macOS LaunchServices 系统层禁止多开，双击或聚焦搜索打开时直接唤起已有实例
    setPlistBool(plistPath, "LSMultipleInstancesProhibited", true);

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

    // 校验框架运行时版本与 package.json 一致
    const fwPlist = path.join(
      contentsDir,
      "Frameworks/Electron Framework.framework/Resources/Info.plist",
    );
    const bundledElectronVersion = readPlistKey(fwPlist, "CFBundleVersion");
    const expectedElectronVersion = String(pkg.devDependencies?.electron || "").replace(/^[^\d]*/, "");
    if (expectedElectronVersion && bundledElectronVersion !== expectedElectronVersion) {
      throw new Error(
        `Electron 运行时版本不一致：期望 ${expectedElectronVersion}，实际 ${bundledElectronVersion}`,
      );
    }

    runExec("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", stagingApp]);
    runExec("/usr/bin/codesign", ["--verify", "--deep", "--strict", stagingApp]);

    if (readPlistKey(plistPath, "CFBundleIdentifier") !== bundleId) {
      throw new Error("打包产物 BundleIdentifier 校验失败");
    }

    // Electron 预构建包自带 1980-01-01 时间戳，必须刷新 .app 目录与 Info.plist 的修改时间，
    // 否则 macOS 启动台与程序坞会命中旧图标缓存，继续显示历史旧图标
    const now = new Date();
    fs.utimesSync(plistPath, now, now);
    fs.utimesSync(stagingApp, now, now);

    atomicSwapApp(stagingApp, targetApp);
    fs.utimesSync(targetApp, now, now);
    console.log(
      `[TouchFish] macOS 应用已打包完成: ${targetApp} (Electron ${bundledElectronVersion})`,
    );
  } catch (error) {
    fs.rmSync(stagingApp, { recursive: true, force: true });
    throw error;
  }
}

main();
