import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, "..");
const builtApp = path.join(desktopDir, "release", "TouchFish.app");
const targetApp = "/Applications/TouchFish.app";

if (!fs.existsSync(builtApp)) {
  console.error(`[TouchFish] 未找到构建产物: ${builtApp}，请先执行 package:mac`);
  process.exit(1);
}

fs.rmSync(targetApp, { recursive: true, force: true });
execFileSync("/usr/bin/ditto", [builtApp, targetApp], { stdio: "inherit" });
console.log(`[TouchFish] 已安装到: ${targetApp}`);
