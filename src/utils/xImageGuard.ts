const ALLOWED_IMAGE_HOSTS = new Set([
  "pbs.twimg.com",
  "video.twimg.com",
  "ton.twimg.com",
  "abs.twimg.com",
]);

export const MAX_X_IMAGE_BYTES = 15 * 1024 * 1024;

export const sanitizeDownloadFileName = (fileName?: string) => {
  const raw = (fileName || "image.jpg").split(/[/\\]/).pop() || "image.jpg";
  const cleaned = raw.replace(/[^\w.-]+/g, "_").replace(/^\.+/, "");
  return cleaned || "image.jpg";
};

export const isAllowedXImageUrl = (url: string) => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    if (!ALLOWED_IMAGE_HOSTS.has(parsed.hostname)) return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    return true;
  } catch {
    return false;
  }
};

export const detectImageType = (buffer: Buffer | Uint8Array): string | null => {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  if (buffer.length >= 6 && Buffer.from(buffer.subarray(0, 3)).toString() === "GIF") {
    return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    Buffer.from(buffer.subarray(0, 4)).toString() === "RIFF" &&
    Buffer.from(buffer.subarray(8, 12)).toString() === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
};
