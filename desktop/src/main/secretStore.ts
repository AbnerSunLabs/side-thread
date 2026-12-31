import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";

export type DesktopTheme = "dark" | "light";
export type DesktopAppId = "weread" | "xiaoyuzhou" | "x";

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
    xiaoyuzhou: number;
    x: number;
  };
}

export interface StoredCredentials {
  wereadCookie?: string;
  xCookie?: string;
  xAuthorization?: string;
  xiaoyuzhouAccessToken?: string;
  xiaoyuzhouRefreshToken?: string;
  xiaoyuzhouUserInfo?: string;
  xiaoyuzhouDeviceId?: string;
}

export interface XiaoyuzhouUserSummary {
  uid: string;
  nickname: string;
  avatar?: string;
}

export interface XiaoyuzhouAuthState {
  credential: { accessToken: string; refreshToken: string } | null;
  userInfo: XiaoyuzhouUserSummary | null;
  deviceId: string | null;
}

export interface AuthStatus {
  weread: boolean;
  xiaoyuzhou: boolean;
  x: boolean;
  xiaoyuzhouNickname?: string;
}

export interface CipherAdapter {
  isAvailable(): boolean;
  encrypt(plainText: string): Buffer;
  decrypt(encrypted: Buffer): string;
}

const CONTROL_CHAR_RE = /[\r\n\0]/;
// X 官方网页 Bearer 令牌包含百分号编码（如 %3D）
const BEARER_RE = /^Bearer\s+[A-Za-z0-9._~+/=%-]{16,}$/;

export function normalizeXAuthorization(raw: string): string {
  const trimmed = raw.trim().replace(/^authorization\s*:\s*/i, "").trim();
  if (!trimmed) return "";
  if (/^bearer\s+/i.test(trimmed)) {
    return `Bearer ${trimmed.replace(/^bearer\s+/i, "").trim()}`;
  }
  // 容忍用户直接粘贴纯 Bearer Token（未带 "Bearer " 前缀）
  if (/^[A-Za-z0-9._~+/=%-]{16,}$/.test(trimmed)) {
    return `Bearer ${trimmed}`;
  }
  return trimmed;
}

export function normalizeCookieHeader(raw: string): string {
  return raw.trim().replace(/^cookie\s*:\s*/i, "").trim();
}

/**
 * 解析浏览器「Copy as cURL」文本，自动提取 Cookie 与 Authorization 请求头。
 */
export function parseCurlForXCredential(
  curlText: string,
): { cookie: string; authorization: string } | null {
  if (!curlText || typeof curlText !== "string") return null;
  // 合并 Shell 续行符（\ + 换行）
  const unfolded = curlText.replace(/\\\r?\n/g, " ");
  let cookie = "";
  let authorization = "";

  // 支持 -H 'key: val'、-H "key: val"、-b 'cookie'、--cookie 'cookie'
  const headerRe = /(?:-H|--header)\s+(?:'([^']*)'|"((?:\\.|[^"\\])*)")/gi;
  let match: RegExpExecArray | null;
  while ((match = headerRe.exec(unfolded)) !== null) {
    const rawHeader = (match[1] ?? match[2] ?? "").replace(/\\"/g, '"').trim();
    const colon = rawHeader.indexOf(":");
    if (colon <= 0) continue;
    const key = rawHeader.slice(0, colon).trim().toLowerCase();
    const val = rawHeader.slice(colon + 1).trim();
    if (key === "cookie" && val) cookie = val;
    if (key === "authorization" && val) authorization = val;
  }

  if (!cookie) {
    const cookieFlagRe = /(?:-b|--cookie)\s+(?:'([^']*)'|"((?:\\.|[^"\\])*)")/i;
    const cookieMatch = cookieFlagRe.exec(unfolded);
    if (cookieMatch) {
      cookie = (cookieMatch[1] ?? cookieMatch[2] ?? "").replace(/\\"/g, '"').trim();
    }
  }

  if (!cookie || !authorization) return null;
  return {
    cookie: normalizeCookieHeader(cookie),
    authorization: normalizeXAuthorization(authorization),
  };
}

export function validateWereadCookie(cookie: string): { ok: boolean; error?: string } {
  const trimmed = normalizeCookieHeader(cookie);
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
  const trimmedCookie = normalizeCookieHeader(cookie);
  const trimmedAuth = normalizeXAuthorization(authorization);
  if (!trimmedCookie || CONTROL_CHAR_RE.test(trimmedCookie)) {
    return { ok: false, error: "X Cookie 格式无效，不能包含换行或非法字符" };
  }
  if (!trimmedAuth || CONTROL_CHAR_RE.test(trimmedAuth) || !BEARER_RE.test(trimmedAuth)) {
    return { ok: false, error: "X Authorization 格式无效（需为 Bearer 令牌）" };
  }
  const hasAuthToken = /(?:^|;\s*)auth_token=[^;\s]+/.test(trimmedCookie);
  const hasCt0 = /(?:^|;\s*)ct0=[^;\s]+/.test(trimmedCookie);
  if (!hasAuthToken || !hasCt0) {
    return { ok: false, error: "X Cookie 缺少必要字段（需同时包含 auth_token 和 ct0）" };
  }
  return { ok: true };
}

export function validateXiaoyuzhouToken(token: string, label: string): { ok: boolean; error?: string } {
  const trimmed = token.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, error: `${label}格式无效，不能为空或包含换行、空字符` };
  }
  return { ok: true };
}

export function parseXiaoyuzhouUserInfo(raw: string | undefined): XiaoyuzhouUserSummary | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const uid = typeof parsed.uid === "string" ? parsed.uid.trim() : "";
    const nickname = typeof parsed.nickname === "string" ? parsed.nickname.trim() : "";
    if (!uid || !nickname) return null;
    const avatar = typeof parsed.avatar === "string" ? parsed.avatar.trim() : "";
    return avatar ? { uid, nickname, avatar } : { uid, nickname };
  } catch {
    return null;
  }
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
    xiaoyuzhou: 0,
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
    activeApp:
      obj.activeApp === "x" || obj.activeApp === "xiaoyuzhou" ? obj.activeApp : "weread",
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
      xiaoyuzhou: clampNumber(scrollRaw.xiaoyuzhou, 0, 1000000, 0),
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

function parseCredentialRecord(parsed: unknown): StoredCredentials | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const allowedKeys = new Set([
    "wereadCookie",
    "xCookie",
    "xAuthorization",
    "xiaoyuzhouAccessToken",
    "xiaoyuzhouRefreshToken",
    "xiaoyuzhouUserInfo",
    "xiaoyuzhouDeviceId",
  ]);
  for (const [k, v] of Object.entries(record)) {
    if (!allowedKeys.has(k)) return null;
    if (v !== undefined && typeof v !== "string") return null;
  }
  return {
    wereadCookie: typeof record.wereadCookie === "string" ? record.wereadCookie.trim() || undefined : undefined,
    xCookie: typeof record.xCookie === "string" ? record.xCookie.trim() || undefined : undefined,
    xAuthorization:
      typeof record.xAuthorization === "string" ? record.xAuthorization.trim() || undefined : undefined,
    xiaoyuzhouAccessToken:
      typeof record.xiaoyuzhouAccessToken === "string"
        ? record.xiaoyuzhouAccessToken.trim() || undefined
        : undefined,
    xiaoyuzhouRefreshToken:
      typeof record.xiaoyuzhouRefreshToken === "string"
        ? record.xiaoyuzhouRefreshToken.trim() || undefined
        : undefined,
    xiaoyuzhouUserInfo:
      typeof record.xiaoyuzhouUserInfo === "string" ? record.xiaoyuzhouUserInfo.trim() || undefined : undefined,
    xiaoyuzhouDeviceId:
      typeof record.xiaoyuzhouDeviceId === "string" ? record.xiaoyuzhouDeviceId.trim() || undefined : undefined,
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
    const initial = this.readCredentialsFromDisk();
    if (initial.ok) {
      this.creds = initial.creds;
      this.credsLoadFailed = false;
    } else {
      this.creds = {};
      this.credsLoadFailed = true;
    }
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

  /**
   * 纯读取，不修改内存状态；区分“文件不存在”与“文件损坏/零字节/解密失败/结构异常”。
   */
  private readCredentialsFromDisk():
    | { ok: true; creds: StoredCredentials }
    | { ok: false } {
    if (!fs.existsSync(this.credsPath)) {
      return { ok: true, creds: {} };
    }

    if (!this.cipher.isAvailable()) {
      return { ok: false };
    }

    try {
      const encrypted = fs.readFileSync(this.credsPath);
      // 已存在但零字节视为文件损坏，避免误当空数据覆盖原账号
      if (encrypted.length === 0) {
        return { ok: false };
      }
      const decrypted = this.cipher.decrypt(encrypted);
      const parsed = JSON.parse(decrypted);
      const validated = parseCredentialRecord(parsed);
      if (!validated) {
        return { ok: false };
      }
      return { ok: true, creds: validated };
    } catch {
      return { ok: false };
    }
  }

  private savePreferences() {
    try {
      atomicWriteFile(this.prefsPath, JSON.stringify(this.prefs, null, 2));
    } catch {
      console.warn("[TouchFish] 保存偏好设置失败");
    }
  }

  private commitCredentials(mutator: (draft: StoredCredentials) => void) {
    if (!this.cipher.isAvailable()) {
      throw new Error("系统钥匙串暂不可用，为保护账号安全，登录信息未保存");
    }

    // 若启动时读取失败，先无副作用地重读到局部变量；仍失败则中止，且绝不在写盘前修改内存
    let baseCreds: StoredCredentials = this.creds;
    if (this.credsLoadFailed) {
      const recovered = this.readCredentialsFromDisk();
      if (!recovered.ok) {
        throw new Error("无法读取已有登录信息，为避免影响其他账号，本次保存已取消");
      }
      baseCreds = recovered.creds;
    }

    const nextCreds: StoredCredentials = { ...baseCreds };
    mutator(nextCreds);

    const payload = JSON.stringify(nextCreds);
    const encrypted = this.cipher.encrypt(payload);
    atomicWriteFile(this.credsPath, encrypted, 0o600);

    // 仅在磁盘原子落盘成功后才提交内存状态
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
    const normalized = normalizeCookieHeader(cookie);
    const check = validateWereadCookie(normalized);
    if (!check.ok) {
      throw new Error(check.error || "微信读书凭据无效");
    }
    this.commitCredentials((draft) => {
      draft.wereadCookie = normalized;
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
    const normalizedCookie = normalizeCookieHeader(cookie);
    const normalizedAuth = normalizeXAuthorization(authorization);
    const check = validateXCredential(normalizedCookie, normalizedAuth);
    if (!check.ok) {
      throw new Error(check.error || "X 凭据无效");
    }
    this.commitCredentials((draft) => {
      draft.xCookie = normalizedCookie;
      draft.xAuthorization = normalizedAuth;
    });
  }

  public clearXCredential() {
    this.commitCredentials((draft) => {
      delete draft.xCookie;
      delete draft.xAuthorization;
    });
  }

  public getXiaoyuzhouAuthState(): XiaoyuzhouAuthState {
    const accessToken = this.creds.xiaoyuzhouAccessToken || "";
    const refreshToken = this.creds.xiaoyuzhouRefreshToken || "";
    if (!accessToken || !refreshToken) {
      return {
        credential: null,
        userInfo: null,
        deviceId: this.creds.xiaoyuzhouDeviceId || null,
      };
    }
    return {
      credential: { accessToken, refreshToken },
      userInfo: parseXiaoyuzhouUserInfo(this.creds.xiaoyuzhouUserInfo),
      deviceId: this.creds.xiaoyuzhouDeviceId || null,
    };
  }

  public setXiaoyuzhouAuthState(
    credential: { accessToken: string; refreshToken: string },
    userInfo: XiaoyuzhouUserSummary | null,
    deviceId?: string,
  ) {
    const accessCheck = validateXiaoyuzhouToken(credential.accessToken, "小宇宙 Access Token ");
    if (!accessCheck.ok) {
      throw new Error(accessCheck.error || "小宇宙凭据无效");
    }
    const refreshCheck = validateXiaoyuzhouToken(credential.refreshToken, "小宇宙 Refresh Token ");
    if (!refreshCheck.ok) {
      throw new Error(refreshCheck.error || "小宇宙凭据无效");
    }
    const normalizedDeviceId = typeof deviceId === "string" ? deviceId.trim() : "";
    if (normalizedDeviceId && CONTROL_CHAR_RE.test(normalizedDeviceId)) {
      throw new Error("小宇宙设备标识格式无效，不能包含换行或非法字符");
    }
    const serializedUserInfo = userInfo
      ? JSON.stringify({
          uid: userInfo.uid,
          nickname: userInfo.nickname,
          ...(userInfo.avatar ? { avatar: userInfo.avatar } : {}),
        })
      : "";
    if (serializedUserInfo && CONTROL_CHAR_RE.test(serializedUserInfo)) {
      throw new Error("小宇宙用户信息格式无效，不能包含换行或非法字符");
    }
    this.commitCredentials((draft) => {
      draft.xiaoyuzhouAccessToken = credential.accessToken.trim();
      draft.xiaoyuzhouRefreshToken = credential.refreshToken.trim();
      if (serializedUserInfo) {
        draft.xiaoyuzhouUserInfo = serializedUserInfo;
      } else {
        delete draft.xiaoyuzhouUserInfo;
      }
      if (normalizedDeviceId) {
        draft.xiaoyuzhouDeviceId = normalizedDeviceId;
      } else {
        delete draft.xiaoyuzhouDeviceId;
      }
    });
  }

  public clearXiaoyuzhouCredential() {
    this.commitCredentials((draft) => {
      delete draft.xiaoyuzhouAccessToken;
      delete draft.xiaoyuzhouRefreshToken;
      delete draft.xiaoyuzhouUserInfo;
      delete draft.xiaoyuzhouDeviceId;
    });
  }

  public getAuthStatus(): AuthStatus {
    const xiaoyuzhou = Boolean(this.creds.xiaoyuzhouAccessToken && this.creds.xiaoyuzhouRefreshToken);
    const nickname = parseXiaoyuzhouUserInfo(this.creds.xiaoyuzhouUserInfo)?.nickname;
    return {
      weread: Boolean(this.creds.wereadCookie),
      xiaoyuzhou,
      x: Boolean(this.creds.xCookie && this.creds.xAuthorization),
      ...(xiaoyuzhou && nickname ? { xiaoyuzhouNickname: nickname } : {}),
    };
  }

  public hasCredentialLoadError(): boolean {
    return this.credsLoadFailed;
  }
}
