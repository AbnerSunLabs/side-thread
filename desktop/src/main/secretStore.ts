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
  fs.writeFileSync(tmpPath, data, mode ? { mode } : undefined);
  fs.renameSync(tmpPath, filePath);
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
  private creds: StoredCredentials;

  constructor(
    private readonly userDataDir: string,
    private readonly cipher: CipherAdapter,
  ) {
    this.prefsPath = path.join(userDataDir, "preferences.json");
    this.credsPath = path.join(userDataDir, "credentials.enc");
    this.prefs = this.loadPreferences();
    this.creds = this.loadCredentials();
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

  private loadCredentials(): StoredCredentials {
    try {
      if (!fs.existsSync(this.credsPath)) return {};
      if (!this.cipher.isAvailable()) return {};
      const encrypted = fs.readFileSync(this.credsPath);
      if (encrypted.length === 0) return {};
      const decrypted = this.cipher.decrypt(encrypted);
      const parsed = JSON.parse(decrypted);
      if (!parsed || typeof parsed !== "object") return {};
      const record = parsed as Record<string, unknown>;
      return {
        wereadCookie: typeof record.wereadCookie === "string" ? record.wereadCookie.trim() || undefined : undefined,
        xCookie: typeof record.xCookie === "string" ? record.xCookie.trim() || undefined : undefined,
        xAuthorization:
          typeof record.xAuthorization === "string" ? record.xAuthorization.trim() || undefined : undefined,
      };
    } catch {
      // 钥匙串不可用或密文损坏时降级为空凭据，避免崩溃
      return {};
    }
  }

  private savePreferences() {
    atomicWriteFile(this.prefsPath, JSON.stringify(this.prefs, null, 2));
  }

  private saveCredentials() {
    if (!this.cipher.isAvailable()) {
      throw new Error("系统钥匙串加密不可用，已拒绝明文保存账号凭据");
    }
    const payload = JSON.stringify(this.creds);
    const encrypted = this.cipher.encrypt(payload);
    atomicWriteFile(this.credsPath, encrypted, 0o600);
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
    const trimmed = cookie.trim();
    this.creds.wereadCookie = trimmed || undefined;
    this.saveCredentials();
  }

  public clearWereadCredential() {
    delete this.creds.wereadCookie;
    this.saveCredentials();
  }

  public getXRawCredential(): { cookie: string; authorization: string } | null {
    if (!this.creds.xCookie || !this.creds.xAuthorization) return null;
    return {
      cookie: this.creds.xCookie,
      authorization: this.creds.xAuthorization,
    };
  }

  public setXCredential(cookie: string, authorization: string) {
    const trimmedCookie = cookie.trim();
    const trimmedAuth = authorization.trim();
    if (!trimmedCookie || !trimmedAuth) {
      throw new Error("X 凭据缺少 Cookie 或 Authorization");
    }
    this.creds.xCookie = trimmedCookie;
    this.creds.xAuthorization = trimmedAuth;
    this.saveCredentials();
  }

  public clearXCredential() {
    delete this.creds.xCookie;
    delete this.creds.xAuthorization;
    this.saveCredentials();
  }

  public getAuthStatus(): AuthStatus {
    return {
      weread: Boolean(this.creds.wereadCookie),
      x: Boolean(this.creds.xCookie && this.creds.xAuthorization),
    };
  }
}
