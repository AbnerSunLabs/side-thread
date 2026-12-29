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

function getFallbackFileName(url: string, fileName?: string): string {
  if (fileName) return sanitizeDownloadFileName(fileName);
  try {
    const parsedUrl = new URL(url);
    const lastPart = parsedUrl.pathname.split("/").filter(Boolean).pop();
    return sanitizeDownloadFileName(lastPart || "image.jpg");
  } catch {
    return "image.jpg";
  }
}

function normalizeImageType(value: string): string {
  const type = value.split(";")[0].trim().toLowerCase();
  return type === "image/jpg" ? "image/jpeg" : type;
}

function assertImageResponse(
  contentType: string | undefined,
  data: ArrayBuffer | Uint8Array | Buffer,
) {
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

  const defaultPath = path.join(
    app.getPath("downloads"),
    getFallbackFileName(url, fileName),
  );

  const saveDialogOptions = {
    title: "保存 X 图片",
    defaultPath,
    filters: [{ name: "图片", extensions: ["jpg", "jpeg", "png", "webp", "gif"] }],
  };

  const result = parentWindow
    ? await dialog.showSaveDialog(parentWindow, saveDialogOptions)
    : await dialog.showSaveDialog(saveDialogOptions);

  if (result.canceled || !result.filePath) {
    return null;
  }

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

  assertImageResponse(String(response.headers?.["content-type"] || ""), response.data);
  await fs.writeFile(result.filePath, new Uint8Array(response.data));
  return path.basename(result.filePath);
}
