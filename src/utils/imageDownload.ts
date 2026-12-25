import * as vscode from "vscode";
import { showInfo } from "./errorMessage";
import {
  detectImageType,
  isAllowedXImageUrl,
  MAX_X_IMAGE_BYTES,
  sanitizeDownloadFileName,
} from "./xImageGuard";

export { isAllowedXImageUrl, sanitizeDownloadFileName };

interface DownloadImageOptions {
  url: string;
  fileName?: string;
  referer: string;
  successLabel?: string;
  headers?: Record<string, string>;
}

const getFallbackFileName = (url: string, fileName?: string) => {
  if (fileName) return sanitizeDownloadFileName(fileName);

  try {
    const parsedUrl = new URL(url);
    const lastPart = parsedUrl.pathname.split("/").filter(Boolean).pop();
    return sanitizeDownloadFileName(lastPart || "image.jpg");
  } catch {
    return "image.jpg";
  }
};

const normalizeImageType = (value: string) => {
  const type = value.split(";")[0].trim().toLowerCase();
  return type === "image/jpg" ? "image/jpeg" : type;
};

const assertImageResponse = (
  contentType: string | undefined,
  data: ArrayBuffer | Uint8Array | Buffer,
) => {
  const bytes = Buffer.from(data as ArrayBuffer);
  const dataLength = bytes.length;
  if (!contentType || !contentType.toLowerCase().startsWith("image/")) {
    throw new Error("下载内容不是图片");
  }
  if (dataLength <= 0) {
    throw new Error("下载的图片数据为空");
  }
  if (dataLength > MAX_X_IMAGE_BYTES) {
    throw new Error("图片体积超过限制");
  }
  const detectedType = detectImageType(bytes);
  if (!detectedType) {
    throw new Error("下载内容不是图片");
  }
  if (normalizeImageType(contentType) !== detectedType) {
    throw new Error("图片类型与内容不一致");
  }
};

export const downloadImageWithSaveDialog = async ({
  url,
  fileName,
  referer,
  successLabel = "图片",
  headers = {},
}: DownloadImageOptions) => {
  if (!url) throw new Error("缺少图片URL");
  if (!isAllowedXImageUrl(url)) {
    throw new Error("图片地址不受信任");
  }

  const defaultUri = vscode.Uri.file(getFallbackFileName(url, fileName));
  const uri = await vscode.window.showSaveDialog({
    defaultUri,
    filters: { Images: ["jpg", "jpeg", "png", "webp", "gif"] },
  });

  if (!uri) return;

  const axiosModule = await import("axios");
  const response = await axiosModule.default.get(url, {
    responseType: "arraybuffer",
    timeout: 10000,
    maxContentLength: MAX_X_IMAGE_BYTES,
    maxBodyLength: MAX_X_IMAGE_BYTES,
    maxRedirects: 3,
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      Referer: referer,
      ...headers,
    },
    validateStatus: (status) => status === 200,
    beforeRedirect: (options: { href?: string; hostname?: string; protocol?: string }) => {
      const nextUrl = options.href || `${options.protocol}//${options.hostname}`;
      if (!isAllowedXImageUrl(nextUrl.startsWith("http") ? nextUrl : `https://${nextUrl}`)) {
        throw new Error("图片重定向地址不受信任");
      }
    },
  });

  const finalUrl = response.request?.res?.responseUrl || url;
  if (!isAllowedXImageUrl(finalUrl)) {
    throw new Error("图片最终地址不受信任");
  }

  assertImageResponse(
    String(response.headers?.["content-type"] || ""),
    response.data,
  );

  await vscode.workspace.fs.writeFile(uri, new Uint8Array(response.data));
  showInfo(`${successLabel}已保存到: ${uri.fsPath}`);
};
