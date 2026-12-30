import * as crypto from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import axios from "axios";
import { app, BrowserWindow, dialog } from "electron";
import {
  detectImageType,
  isAllowedXImageUrl,
  MAX_X_IMAGE_BYTES,
  sanitizeDownloadFileName,
} from "../../../src/utils/xImageGuard";

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

function buildFileNameWithActualExt(
  url: string,
  detectedType: string,
  fileName?: string,
): string {
  const realExt = EXT_BY_MIME[detectedType] || ".jpg";
  let baseName = fileName ? sanitizeDownloadFileName(fileName) : "";
  if (!baseName) {
    try {
      const parsedUrl = new URL(url);
      const lastPart = parsedUrl.pathname.split("/").filter(Boolean).pop();
      baseName = sanitizeDownloadFileName(lastPart || `image${realExt}`);
    } catch {
      baseName = `image${realExt}`;
    }
  }
  const parsed = path.parse(baseName);
  return `${parsed.name || "image"}${realExt}`;
}

function normalizeImageType(value: string): string {
  const type = value.split(";")[0].trim().toLowerCase();
  return type === "image/jpg" ? "image/jpeg" : type;
}

function assertImageResponse(
  contentType: string | undefined,
  data: ArrayBuffer | Uint8Array | Buffer,
): string {
  const bytes = Buffer.from(data as ArrayBuffer);
  if (!contentType || !contentType.toLowerCase().startsWith("image/")) {
    throw new Error("下载内容不是图片");
  }
  if (bytes.length <= 0) {
    throw new Error("下载的图片数据为空");
  }
  if (bytes.length > MAX_X_IMAGE_BYTES) {
    throw new Error("图片体积超过限制");
  }
  const detectedType = detectImageType(bytes);
  if (!detectedType) {
    throw new Error("下载内容不是图片");
  }
  if (normalizeImageType(contentType) !== detectedType) {
    throw new Error("图片类型与内容不一致");
  }
  return detectedType;
}

async function atomicWriteBinary(targetPath: string, data: Uint8Array) {
  const dir = path.dirname(targetPath);
  let targetMode = 0o600;
  try {
    const existing = await fs.stat(targetPath);
    targetMode = existing.mode & 0o777;
  } catch (error: any) {
    if (error?.code !== "ENOENT") {
      throw error;
    }
    // 目标文件不存在时默认按仅当前用户可读写的 0600 创建
  }
  const tmpPath = path.join(dir, `.touchfish-img-${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    await fs.writeFile(tmpPath, data, { mode: targetMode });
    // 显式 chmod 避免进程 umask 静默裁剪原文件权限
    await fs.chmod(tmpPath, targetMode);
    await fs.rename(tmpPath, targetPath);
  } catch (error) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw error;
  }
}

export async function downloadXImageWithSaveDialog(
  parentWindow: BrowserWindow | null,
  options: { url: string; fileName?: string },
): Promise<string | null> {
  const { url, fileName } = options;
  if (!url) throw new Error("缺少图片地址");
  if (!isAllowedXImageUrl(url)) {
    throw new Error("图片地址不受信任");
  }

  // 先下载并验证真实图片格式，再用真实扩展名弹保存框，避免扩展名与内容不符
  const response = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 10000,
    maxContentLength: MAX_X_IMAGE_BYTES,
    maxBodyLength: MAX_X_IMAGE_BYTES,
    maxRedirects: 3,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
      Referer: "https://x.com/",
    },
    validateStatus: status => status === 200,
    beforeRedirect: (opts: { href?: string; hostname?: string; protocol?: string }) => {
      const nextUrl = opts.href || `${opts.protocol}//${opts.hostname}`;
      if (!isAllowedXImageUrl(nextUrl.startsWith("http") ? nextUrl : `https://${nextUrl}`)) {
        throw new Error("图片重定向地址不受信任");
      }
    },
  });

  const finalUrl = response.request?.res?.responseUrl || url;
  if (!isAllowedXImageUrl(finalUrl)) {
    throw new Error("图片最终地址不受信任");
  }

  const detectedType = assertImageResponse(
    String(response.headers?.["content-type"] || ""),
    response.data,
  );

  const suggestedName = buildFileNameWithActualExt(url, detectedType, fileName);
  const extWithoutDot = (EXT_BY_MIME[detectedType] || ".jpg").slice(1);
  const defaultPath = path.join(app.getPath("downloads"), suggestedName);

  const saveDialogOptions = {
    title: "保存 X 图片",
    defaultPath,
    filters: [{ name: "图片", extensions: [extWithoutDot] }],
  };

  const result = parentWindow
    ? await dialog.showSaveDialog(parentWindow, saveDialogOptions)
    : await dialog.showSaveDialog(saveDialogOptions);

  if (result.canceled || !result.filePath) {
    return null;
  }

  await atomicWriteBinary(result.filePath, new Uint8Array(response.data));
  return path.basename(result.filePath);
}
