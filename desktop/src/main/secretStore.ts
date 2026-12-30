import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

export type DesktopTheme = "dark" | "light";
export type DesktopAppId = "weread" | "x";

export interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export interface DesktopPreferences {
  theme: DesktopTheme;
  activeApp: DesktopAppId;
  showImg: boolean;
  fontSize: number;
  alwaysOnTop: boolean;
  windowBounds: WindowBounds;
  scrollPositions: {
    weread: number;
    x: number;
  };
}

export interface StoredCredentials {
  wereadCookie?: string;
  xCookie?: string;
  xAuthorization?: string;
}

export interface AuthStatus {
  weread: boolean;
  x: boolean;
}

export interface CipherAdapter {
  isAvailable(): boolean;
  encrypt(plainText: string): Buffer;
  decrypt(encrypted: Buffer): string;
}

const CONTROL_CHAR_RE = /[\r\n\0]/;
const BEARER_RE = /^Bearer\s+[A-Za-z0-9._~+/=-]{16,}$/;

export function validateWereadCookie(cookie: string): { ok: boolean; error?: string } {
  const trimmed = cookie.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: "微信读书 Cookie 格式无效，不能包含换行或非法字符" };
  }
  const hasVid = /(?:^|;\s*)wr_vid=[^;\s]+/.test(trimmed);
  const hasSkey = /(?:^|;\s*)wr_skey=[^;\s]+/.test(trimmed);
  if (!hasVid || !hasSkey) {
    return { ok: false, error: "微信读书 Cookie 缺少必要字段（需同时包含 wr_vid 和 wr_skey）" };
  }
  return { ok: true };
}

export function validateXCredential(
  cookie: string,
  authorization: string,
): { ok: boolean; error?: string } {
  const trimmedCookie = cookie.trim();
  const trimmedAuth = authorization.trim();
  if (!trimmedCookie || CONTROL_CHAR_RE.test(trimmedCookie)) {
    return { ok: false, error: "X Cookie 格式无效，不能包含换行或非法字符" };
  }
  if (!trimmedAuth || CONTROL_CHAR_RE.test(trimmedAuth) || !BEARER_RE.test(trimmedAuth)) {
    return { ok: false, error: "X Authorization 格式无效（需以 Bearer 开头）" };
  }
  const hasAuthToken = /(?:^|;\s*)auth_token=[^;\s]+/.test(trimmedCookie);
  const hasCt0 = /(?:^|;\s*)ct0=[^;\s]+/.test(trimmedCookie);
  if (!hasAuthToken || !hasCt0) {
    return { ok: false, error: "X Cookie 缺少必要字段（需同时包含 auth_token 和 ct0）" };
  }
  return { ok: true };
}

const DEFAULT_PREFERENCES: DesktopPreferences = {
  theme: "dark",
  activeApp: "weread",
  showImg: true,
  fontSize: 14,
  alwaysOnTop: false,
  windowBounds: {
    width: 460,
    height: 820,
  },
  scrollPositions: {
    weread: 0,
    x: 0,
  },
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function atomicWriteFile(filePath: string, data: string | Buffer, mode?: number) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data, mode ? { mode } : undefined);
    fs.renameSync(tmpPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // 忽略清理临时文件失败
    }
    throw error;
  }
}

export function sanitizePreferences(raw: unknown): DesktopPreferences {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const boundsRaw =
    obj.windowBounds && typeof obj.windowBounds === "object"
      ? (obj.windowBounds as Record<string, unknown>)
      : {};
  const scrollRaw =
    obj.scrollPositions && typeof obj.scrollPositions === "object"
      ? (obj.scrollPositions as Record<string, unknown>)
      : {};

  const x = typeof boundsRaw.x === "number" && Number.isFinite(boundsRaw.x) ? Math.round(boundsRaw.x) : undefined;
  const y = typeof boundsRaw.y === "number" && Number.isFinite(boundsRaw.y) ? Math.round(boundsRaw.y) : undefined;

  return {
    theme: obj.theme === "light" ? "light" : "dark",
    activeApp: obj.activeApp === "x" ? "x" : "weread",
    showImg: typeof obj.showImg === "boolean" ? obj.showImg : DEFAULT_PREFERENCES.showImg,
    fontSize: clampNumber(obj.fontSize, 12, 24, DEFAULT_PREFERENCES.fontSize),
    alwaysOnTop: typeof obj.alwaysOnTop === "boolean" ? obj.alwaysOnTop : false,
    windowBounds: {
      ...(x !== undefined ? { x } : {}),
      ...(y !== undefined ? { y } : {}),
      width: clampNumber(boundsRaw.width, 360, 2400, DEFAULT_PREFERENCES.windowBounds.width),
      height: clampNumber(boundsRaw.height, 520, 1800, DEFAULT_PREFERENCES.windowBounds.height),
    },
    scrollPositions: {
      weread: clampNumber(scrollRaw.weread, 0, 1000000, 0),
      x: clampNumber(scrollRaw.x, 0, 1000000, 0),
    },
  };
}

export function createElectronCipherAdapter(safeStorage: {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}): CipherAdapter {
  return {
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: plainText => safeStorage.encryptString(plainText),
    decrypt: encrypted => safeStorage.decryptString(encrypted),
  };
}

export class DesktopStore {
  private readonly prefsPath: string;
  private readonly credsPath: string;
  private prefs: DesktopPreferences;
  private creds: StoredCredentials = {};
  private credsLoadFailed = false;

  constructor(
    private readonly userDataDir: string,
    private readonly cipher: CipherAdapter,
  ) {
    this.prefsPath = path.join(userDataDir, "preferences.json");
    this.credsPath = path.join(userDataDir, "credentials.enc");
    this.prefs = this.loadPreferences();
    this.reloadCredentials();
  }

  private loadPreferences(): DesktopPreferences {
    try {
      if (!fs.existsSync(this.prefsPath)) {
        return sanitizePreferences({});
      }
      const parsed = JSON.parse(fs.readFileSync(this.prefsPath, "utf-8"));
      return sanitizePreferences(parsed);
    } catch {
      return sanitizePreferences({});
    }
  }

  private reloadCredentials(): boolean {
    if (!fs.existsSync(this.credsPath)) {
      this.creds = {};
      this.credsLoadFailed = false;
      return true;
    }

    if (!this.cipher.isAvailable()) {
      this.creds = {};
      this.credsLoadFailed = true;
      return false;
    }

    try {
      const encrypted = fs.readFileSync(this.credsPath);
      if (encrypted.length === 0) {
        this.creds = {};
        this.credsLoadFailed = false;
        return true;
      }
      const decrypted = this.cipher.decrypt(encrypted);
      const parsed = JSON.parse(decrypted);
      if (!parsed || typeof parsed !== "object") {
        this.creds = {};
        this.credsLoadFailed = true;
        return false;
      }
      const record = parsed as Record<string, unknown>;
      this.creds = {
        wereadCookie: typeof record.wereadCookie === "string" ? record.wereadCookie.trim() || undefined : undefined,
        xCookie: typeof record.xCookie === "string" ? record.xCookie.trim() || undefined : undefined,
        xAuthorization:
          typeof record.xAuthorization === "string" ? record.xAuthorization.trim() || undefined : undefined,
      };
      this.credsLoadFailed = false;
      return true;
    } catch {
      this.creds = {};
      this.credsLoadFailed = true;
      return false;
    }
  }

  private savePreferences() {
    try {
      atomicWriteFile(this.prefsPath, JSON.stringify(this.prefs, null, 2));
    } catch {
      // 磁盘满或目录只读时不让偏好持久化打断主进程
      console.warn("[TouchFish] 保存偏好设置失败");
    }
  }

  private commitCredentials(mutator: (draft: StoredCredentials) => void) {
    if (!this.cipher.isAvailable()) {
      throw new Error("系统钥匙串加密不可用，已拒绝明文保存账号凭据");
    }
    // 启动时密文未成功解密的话，写入前先重读一次；仍无法读取则中止，防止覆盖另一账号凭据
    if (this.credsLoadFailed && !this.reloadCredentials()) {
      throw new Error("无法读取原有加密凭据，为避免覆盖其他账号已中止保存");
    }

    const nextCreds: StoredCredentials = { ...this.creds };
    mutator(nextCreds);

    const payload = JSON.stringify(nextCreds);
    const encrypted = this.cipher.encrypt(payload);
    atomicWriteFile(this.credsPath, encrypted, 0o600);
    // 只有磁盘写入成功后才提交内存状态，保证内存与磁盘一致
    this.creds = nextCreds;
    this.credsLoadFailed = false;
  }

  public getPreferences(): DesktopPreferences {
    return {
      ...this.prefs,
      windowBounds: { ...this.prefs.windowBounds },
      scrollPositions: { ...this.prefs.scrollPositions },
    };
  }

  public updatePreferences(patch: Partial<DesktopPreferences>): DesktopPreferences {
    this.prefs = sanitizePreferences({
      ...this.prefs,
      ...patch,
      windowBounds: {
        ...this.prefs.windowBounds,
        ...(patch.windowBounds || {}),
      },
      scrollPositions: {
        ...this.prefs.scrollPositions,
        ...(patch.scrollPositions || {}),
      },
    });
    this.savePreferences();
    return this.getPreferences();
  }

  public setScrollPosition(app: DesktopAppId, top: number) {
    this.prefs = sanitizePreferences({
      ...this.prefs,
      scrollPositions: {
        ...this.prefs.scrollPositions,
        [app]: top,
      },
    });
    this.savePreferences();
  }

  public getWereadCookie(): string {
    return this.creds.wereadCookie || "";
  }

  public setWereadCookie(cookie: string) {
    const check = validateWereadCookie(cookie);
    if (!check.ok) {
      throw new Error(check.error || "微信读书凭据无效");
    }
    const trimmed = cookie.trim();
    this.commitCredentials((draft) => {
      draft.wereadCookie = trimmed;
    });
  }

  public clearWereadCredential() {
    this.commitCredentials((draft) => {
      delete draft.wereadCookie;
    });
  }

  public getXRawCredential(): { cookie: string; authorization: string } | null {
    if (!this.creds.xCookie || !this.creds.xAuthorization) return null;
    return {
      cookie: this.creds.xCookie,
      authorization: this.creds.xAuthorization,
    };
  }

  public setXCredential(cookie: string, authorization: string) {
    const check = validateXCredential(cookie, authorization);
    if (!check.ok) {
      throw new Error(check.error || "X 凭据无效");
    }
    const trimmedCookie = cookie.trim();
    const trimmedAuth = authorization.trim();
    this.commitCredentials((draft) => {
      draft.xCookie = trimmedCookie;
      draft.xAuthorization = trimmedAuth;
    });
  }

  public clearXCredential() {
    this.commitCredentials((draft) => {
      delete draft.xCookie;
      delete draft.xAuthorization;
    });
  }

  public getAuthStatus(): AuthStatus {
    return {
      weread: Boolean(this.creds.wereadCookie),
      x: Boolean(this.creds.xCookie && this.creds.xAuthorization),
    };
  }

  public hasCredentialLoadError(): boolean {
    return this.credsLoadFailed;
  }
}
