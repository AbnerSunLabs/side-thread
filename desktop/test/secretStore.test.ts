import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as crypto from "crypto";
import {
  DesktopStore,
  normalizeCookieHeader,
  normalizeXAuthorization,
  parseCurlForXCredential,
  validateWereadCookie,
  validateXCredential,
  type CipherAdapter,
} from "../src/main/secretStore";

function createTestCipher(available = true): CipherAdapter {
  const key = crypto.createHash("sha256").update("touchfish-test-key").digest();
  return {
    isAvailable: () => available,
    encrypt(plainText: string) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const enc = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]);
    },
    decrypt(encrypted: Buffer) {
      const iv = encrypted.subarray(0, 12);
      const tag = encrypted.subarray(12, 28);
      const body = encrypted.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
    },
  };
}

test("DesktopStore encrypts credentials (including percent-encoded X Bearer), clears persistently, and keeps 0600 mode", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-"));
  try {
    const cipher = createTestCipher(true);
    const store = new DesktopStore(dir, cipher);

    const wereadSecret = "wr_vid=123456; wr_skey=super_secret_skey_value";
    const xCookie = "auth_token=secret_auth_token; ct0=secret_ct0_token";
    const xAuth = "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8";

    store.setWereadCookie(wereadSecret);
    store.setXCredential(xCookie, xAuth);

    assert.deepEqual(store.getAuthStatus(), { weread: true, xiaoyuzhou: false, x: true });

    const encPath = path.join(dir, "credentials.enc");
    const rawDisk = fs.readFileSync(encPath);
    const diskStr = rawDisk.toString("utf8");
    assert.equal(diskStr.includes("super_secret_skey_value"), false);
    assert.equal(diskStr.includes("secret_auth_token"), false);
    assert.equal(diskStr.includes("1Zv7ttfk8"), false);

    const stat = fs.statSync(encPath);
    assert.equal(stat.mode & 0o777, 0o600);

    const reloaded = new DesktopStore(dir, cipher);
    assert.equal(reloaded.getWereadCookie(), wereadSecret);
    assert.deepEqual(reloaded.getXRawCredential(), {
      cookie: xCookie,
      authorization: xAuth,
    });

    // 清除 X 凭据应持久化到磁盘且保留微信读书凭据
    reloaded.clearXCredential();
    assert.deepEqual(reloaded.getAuthStatus(), { weread: true, xiaoyuzhou: false, x: false });
    const reloadedAfterClear = new DesktopStore(dir, cipher);
    assert.deepEqual(reloadedAfterClear.getAuthStatus(), { weread: true, xiaoyuzhou: false, x: false });
    assert.equal(reloadedAfterClear.getWereadCookie(), wereadSecret);
    assert.equal(reloadedAfterClear.getXRawCredential(), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DesktopStore refuses plaintext save when unavailable, blocks zero-byte/corrupt overwrite, and keeps clear/write atomic", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-safe-"));
  try {
    // 1. 加密不可用时拒绝明文落盘
    const unavailStore = new DesktopStore(dir, createTestCipher(false));
    assert.throws(
      () => unavailStore.setWereadCookie("wr_vid=1; wr_skey=abc"),
      /系统钥匙串暂不可用/,
    );
    assert.equal(fs.existsSync(path.join(dir, "credentials.enc")), false);

    // 2. 零字节已存在密文视为损坏，不可当空数据覆盖
    fs.writeFileSync(path.join(dir, "credentials.enc"), Buffer.alloc(0));
    const zeroStore = new DesktopStore(dir, createTestCipher(true));
    assert.equal(zeroStore.hasCredentialLoadError(), true);
    assert.throws(
      () => zeroStore.setWereadCookie("wr_vid=1; wr_skey=abc"),
      /避免影响其他账号/,
    );
    fs.rmSync(path.join(dir, "credentials.enc"), { force: true });

    // 3. 启动时钥匙串不可用 -> 后续恢复可读但写盘失败 -> 内存不能被重读提前修改
    const baseCipher = createTestCipher(true);
    const seedStore = new DesktopStore(dir, baseCipher);
    seedStore.setWereadCookie("wr_vid=1; wr_skey=existing");

    let available = false;
    let failEncrypt = true;
    const recoveringCipher: CipherAdapter = {
      isAvailable: () => available,
      encrypt: (p) => {
        if (failEncrypt) throw new Error("write fail");
        return baseCipher.encrypt(p);
      },
      decrypt: (b) => baseCipher.decrypt(b),
    };
    const store = new DesktopStore(dir, recoveringCipher);
    assert.equal(store.hasCredentialLoadError(), true);
    assert.deepEqual(store.getAuthStatus(), { weread: false, xiaoyuzhou: false, x: false });

    available = true;
    assert.throws(
      () => store.setXCredential("auth_token=a; ct0=c", "Bearer AAAAAAAAAAAAAAAAAAAA"),
      /write fail/,
    );
    assert.deepEqual(store.getAuthStatus(), { weread: false, xiaoyuzhou: false, x: false });
    assert.equal(store.hasCredentialLoadError(), true);

    // 写盘恢复成功后，原有微信读书凭据与新 X 凭据均被完整保留
    failEncrypt = false;
    store.setXCredential("auth_token=a; ct0=c", "Bearer AAAAAAAAAAAAAAAAAAAA");
    assert.deepEqual(store.getAuthStatus(), { weread: true, xiaoyuzhou: false, x: true });
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=existing");
    assert.equal(store.hasCredentialLoadError(), false);

    // 4. 退出清除落盘失败时，内存状态保持一致不分叉
    failEncrypt = true;
    assert.throws(() => store.clearWereadCredential(), /write fail/);
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=existing");
    assert.deepEqual(store.getAuthStatus(), { weread: true, xiaoyuzhou: false, x: true });

    // 5. 残缺凭据或非法字符校验且不替换已有有效凭据
    failEncrypt = false;
    assert.equal(validateWereadCookie("wr_vid=1; wr_skey=a\r\nX: 1").ok, false);
    assert.equal(validateXCredential("ct0=only", "Bearer AAAAAAAAAAAAAAAAAAAA").ok, false);
    assert.throws(() => store.setWereadCookie("wr_vid=only"), /缺少必要字段/);
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=existing");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DesktopStore clamps preferences and recovers from corrupt JSON", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-prefs-"));
  try {
    fs.writeFileSync(path.join(dir, "preferences.json"), "{broken-json");
    const store = new DesktopStore(dir, createTestCipher(true));
    assert.equal(store.getPreferences().theme, "dark");
    assert.equal(store.getPreferences().fontSize, 14);

    const updated = store.updatePreferences({
      theme: "light",
      fontSize: 99,
      windowBounds: { width: 100, height: 9999 },
    });
    assert.equal(updated.theme, "light");
    assert.equal(updated.fontSize, 24);
    assert.equal(updated.windowBounds.width, 360);
    assert.equal(updated.windowBounds.height, 1800);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("parseCurlForXCredential and normalization helpers handle cURL and raw headers", () => {
  const curl = `curl 'https://x.com/i/api/graphql/abc/HomeTimeline' \\
    -H 'authorization: Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8' \\
    -b 'auth_token=tok123; ct0=csrf456; twid=u%3D999'`;

  const parsed = parseCurlForXCredential(curl);
  assert.deepEqual(parsed, {
    cookie: "auth_token=tok123; ct0=csrf456; twid=u%3D999",
    authorization:
      "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8",
  });
  assert.equal(validateXCredential(parsed!.cookie, parsed!.authorization).ok, true);

  // 支持不带 "Bearer " 前缀的纯令牌和带 "Cookie:" 前缀的 Cookie
  assert.equal(
    normalizeXAuthorization("AAAAAAAAAAAAAAAAAAAA%3D1234"),
    "Bearer AAAAAAAAAAAAAAAAAAAA%3D1234",
  );
  assert.equal(
    normalizeCookieHeader("Cookie: auth_token=a; ct0=c"),
    "auth_token=a; ct0=c",
  );
  assert.equal(
    validateXCredential("Cookie: auth_token=a; ct0=c", "AAAAAAAAAAAAAAAAAAAA%3D1234").ok,
    true,
  );
});

test("DesktopStore encrypts xiaoyuzhou credentials, rejects control chars, and persists activeApp/scroll", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-xyz-"));
  try {
    const cipher = createTestCipher(true);
    const store = new DesktopStore(dir, cipher);
    store.setXiaoyuzhouAuthState(
      { accessToken: "xyz-access-secret", refreshToken: "xyz-refresh-secret" },
      { uid: "uid-1", nickname: "小宇宙用户", avatar: "https://example.com/a.png" },
      "DEVICE-1",
    );
    assert.equal(store.getAuthStatus().xiaoyuzhou, true);
    assert.equal(store.getAuthStatus().xiaoyuzhouNickname, "小宇宙用户");

    const rawDisk = fs.readFileSync(path.join(dir, "credentials.enc")).toString("utf8");
    assert.equal(rawDisk.includes("xyz-access-secret"), false);
    assert.equal(rawDisk.includes("xyz-refresh-secret"), false);

    const reloaded = new DesktopStore(dir, cipher);
    assert.deepEqual(reloaded.getXiaoyuzhouAuthState().credential, {
      accessToken: "xyz-access-secret",
      refreshToken: "xyz-refresh-secret",
    });
    assert.equal(reloaded.getXiaoyuzhouAuthState().userInfo?.nickname, "小宇宙用户");

    assert.throws(
      () =>
        reloaded.setXiaoyuzhouAuthState(
          { accessToken: "bad\n token", refreshToken: "refresh" },
          null,
        ),
      /格式无效/,
    );
    assert.equal(reloaded.getXiaoyuzhouAuthState().credential?.accessToken, "xyz-access-secret");

    reloaded.clearXiaoyuzhouCredential();
    assert.equal(reloaded.getAuthStatus().xiaoyuzhou, false);
    assert.equal(new DesktopStore(dir, cipher).getXiaoyuzhouAuthState().credential, null);

    const prefs = reloaded.updatePreferences({
      activeApp: "xiaoyuzhou",
      scrollPositions: { weread: 0, xiaoyuzhou: 240, x: 0 },
    });
    assert.equal(prefs.activeApp, "xiaoyuzhou");
    assert.equal(prefs.scrollPositions.xiaoyuzhou, 240);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
