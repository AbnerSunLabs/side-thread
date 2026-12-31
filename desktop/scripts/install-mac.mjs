import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const builtApp = path.join(desktopDir, "release", "TouchFish.app");
const appsDir = "/Applications";
const targetApp = path.join(appsDir, "TouchFish.app");
const expectedBundleId = "com.abnersunlabs.touchfish";

function readBundleId(appPath) {
  const plistPath = path.join(appPath, "Contents", "Info.plist");
  if (!fs.existsSync(plistPath)) {
    throw new Error(`缺少 Info.plist: ${appPath}`);
  }
  return execFileSync(
    "/usr/bin/plutil",
    ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plistPath],
    { encoding: "utf-8" },
  ).trim();
}

function verifyBundle(appPath) {
  const bundleId = readBundleId(appPath);
  if (bundleId !== expectedBundleId) {
    throw new Error(`应用标识不匹配：期望 ${expectedBundleId}，实际 ${bundleId}`);
  }
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", appPath], {
    stdio: "inherit",
  });
}

if (!fs.existsSync(builtApp)) {
  console.error(`[TouchFish] 未找到构建产物: ${builtApp}，请先执行 package:mac`);
  process.exit(1);
}

verifyBundle(builtApp);

// 若目标已存在，先核验其身份确实属于 TouchFish，避免误替换同名无关应用
const hadExisting = fs.existsSync(targetApp);
if (hadExisting) {
  const existingId = readBundleId(targetApp);
  if (existingId !== expectedBundleId) {
    console.error(`[TouchFish] 目标 ${targetApp} 标识为 ${existingId}，不是 TouchFish，已拒绝覆盖`);
    process.exit(1);
  }
}

const stagingApp = path.join(appsDir, `.TouchFish-staging-${Date.now()}.app`);
const backupApp = path.join(appsDir, `.TouchFish-backup-${Date.now()}.app`);
let movedOldToBackup = false;
let movedNewToTarget = false;

try {
  execFileSync("/usr/bin/ditto", [builtApp, stagingApp], { stdio: "inherit" });
  verifyBundle(stagingApp);

  if (hadExisting) {
    fs.renameSync(targetApp, backupApp);
    movedOldToBackup = true;
  }
  fs.renameSync(stagingApp, targetApp);
  movedNewToTarget = true;

  // 刷新 .app 目录修改时间并重新注册 LaunchServices，确保 macOS 启动台/程序坞立即刷新新图标
  const now = new Date();
  fs.utimesSync(targetApp, now, now);
  try {
    execFileSync(
      "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister",
      ["-f", targetApp],
      { stdio: "ignore" },
    );
  } catch {
    // lsregister 失败不阻断已完成的安装
  }
} catch (error) {
  // 优先恢复旧应用，再独立清理暂存目录，防止清理失败跳过恢复
  let restoredOriginal = false;
  if (movedOldToBackup && !movedNewToTarget && fs.existsSync(backupApp) && !fs.existsSync(targetApp)) {
    try {
      fs.renameSync(backupApp, targetApp);
      restoredOriginal = true;
    } catch {
      console.error(`[TouchFish] 自动恢复旧应用失败，备份保留在: ${backupApp}`);
    }
  }
  try {
    fs.rmSync(stagingApp, { recursive: true, force: true });
  } catch {
    console.warn(`[TouchFish] 暂存目录清理失败，可手动删除: ${stagingApp}`);
  }
  if (hadExisting && (!movedOldToBackup || restoredOriginal)) {
    console.error("[TouchFish] 安装失败，已保留原有应用");
  } else if (hadExisting && movedOldToBackup) {
    console.error(`[TouchFish] 安装失败且旧应用未恢复，备份位于: ${backupApp}`);
  } else {
    console.error("[TouchFish] 安装失败");
  }
  throw error;
}

// 备份清理独立捕获，确保不影响已成功上线的新应用
if (movedOldToBackup) {
  try {
    fs.rmSync(backupApp, { recursive: true, force: true });
  } catch {
    console.warn(`[TouchFish] 旧应用备份清理失败，可手动删除: ${backupApp}`);
  }
}

console.log(`[TouchFish] 已安全安装到: ${targetApp}`);
