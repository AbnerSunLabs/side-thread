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

function verifyBundle(appPath) {
  const plistPath = path.join(appPath, "Contents", "Info.plist");
  if (!fs.existsSync(plistPath)) {
    throw new Error(`缺少 Info.plist: ${appPath}`);
  }
  const bundleId = execFileSync(
    "/usr/bin/plutil",
    ["-extract", "CFBundleIdentifier", "raw", "-o", "-", plistPath],
    { encoding: "utf-8" },
  ).trim();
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

const stagingApp = path.join(appsDir, `.TouchFish-staging-${Date.now()}.app`);
const backupApp = path.join(appsDir, `.TouchFish-backup-${Date.now()}.app`);
const hadExisting = fs.existsSync(targetApp);

try {
  // 先复制到目标目录暂存并复核签名，再原子替换，失败时自动恢复旧版
  execFileSync("/usr/bin/ditto", [builtApp, stagingApp], { stdio: "inherit" });
  verifyBundle(stagingApp);

  if (hadExisting) {
    fs.renameSync(targetApp, backupApp);
  }
  fs.renameSync(stagingApp, targetApp);
  if (hadExisting) {
    fs.rmSync(backupApp, { recursive: true, force: true });
  }
  console.log(`[TouchFish] 已安全安装到: ${targetApp}`);
} catch (error) {
  fs.rmSync(stagingApp, { recursive: true, force: true });
  if (hadExisting && fs.existsSync(backupApp) && !fs.existsSync(targetApp)) {
    fs.renameSync(backupApp, targetApp);
  }
  console.error("[TouchFish] 安装失败，已保留原有应用");
  throw error;
}
