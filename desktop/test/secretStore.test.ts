import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as crypto from "crypto";
import {
  DesktopStore,
  validateWereadCookie,
  validateXCredential,
  type CipherAdapter,
} from "../src/main/secretStore";

function createTestCipher(available = true, failEncrypt = false): CipherAdapter {
  const key = crypto.createHash("sha256").update("touchfish-test-key").digest();
  return {
    isAvailable: () => available,
    encrypt(plainText: string) {
      if (failEncrypt) throw new Error("keychain write denied");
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

test("DesktopStore encrypts credentials on disk with 0600 mode and zero plaintext", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-"));
  try {
    const cipher = createTestCipher(true);
    const store = new DesktopStore(dir, cipher);

    const wereadSecret = "wr_vid=123456; wr_skey=super_secret_skey_value";
    const xCookie = "auth_token=secret_auth_token; ct0=secret_ct0_token";
    const xAuth = "Bearer AAAA_SECRET_BEARER_TOKEN_12345";

    store.setWereadCookie(wereadSecret);
    store.setXCredential(xCookie, xAuth);

    assert.deepEqual(store.getAuthStatus(), { weread: true, x: true });

    const encPath = path.join(dir, "credentials.enc");
    const rawDisk = fs.readFileSync(encPath);
    const diskStr = rawDisk.toString("utf8");
    assert.equal(diskStr.includes("super_secret_skey_value"), false);
    assert.equal(diskStr.includes("secret_auth_token"), false);
    assert.equal(diskStr.includes("AAAA_SECRET_BEARER_TOKEN_12345"), false);

    const stat = fs.statSync(encPath);
    assert.equal(stat.mode & 0o777, 0o600);

    const reloaded = new DesktopStore(dir, cipher);
    assert.equal(reloaded.getWereadCookie(), wereadSecret);
    assert.deepEqual(reloaded.getXRawCredential(), {
      cookie: xCookie,
      authorization: xAuth,
    });

    reloaded.clearXCredential();
    assert.deepEqual(reloaded.getAuthStatus(), { weread: true, x: false });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DesktopStore refuses plaintext save, rejects incomplete credentials, and keeps memory consistent on failure", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-safe-"));
  try {
    // 1. 加密不可用拒绝保存
    const unavailStore = new DesktopStore(dir, createTestCipher(false));
    assert.throws(
      () => unavailStore.setWereadCookie("wr_vid=1; wr_skey=abc"),
      /钥匙串加密不可用/,
    );
    assert.equal(fs.existsSync(path.join(dir, "credentials.enc")), false);

    // 2. 残缺凭据或含换行符凭据不会替换已有有效账号
    assert.equal(validateWereadCookie("only_foo=bar").ok, false);
    assert.equal(validateWereadCookie("wr_vid=1; wr_skey=a\r\nX-Inject: 1").ok, false);
    assert.equal(validateXCredential("ct0=only_ct0", "Bearer AAAAAAAAAAAAAAAA").ok, false);
    assert.equal(validateXCredential("auth_token=a; ct0=c", "Basic abc").ok, false);

    let shouldFailWrite = false;
    const baseCipher = createTestCipher(true);
    const flakyCipher: CipherAdapter = {
      isAvailable: () => true,
      encrypt: (plain) => {
        if (shouldFailWrite) throw new Error("disk error");
        return baseCipher.encrypt(plain);
      },
      decrypt: (buf) => baseCipher.decrypt(buf),
    };

    const store = new DesktopStore(dir, flakyCipher);
    store.setWereadCookie("wr_vid=1; wr_skey=good");
    assert.throws(() => store.setWereadCookie("wr_vid=only"), /缺少必要字段/);
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=good");

    // 3. 写入或退出失败后，内存不产生状态分叉
    shouldFailWrite = true;
    assert.throws(() => store.clearWereadCredential(), /disk error/);
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=good");
    assert.deepEqual(store.getAuthStatus(), { weread: true, x: false });

    // 4. 启动时密文无法解密时，拒绝写入覆盖其他账号
    const brokenStore = new DesktopStore(dir, {
      isAvailable: () => true,
      encrypt: (p) => baseCipher.encrypt(p),
      decrypt: () => {
        throw new Error("corrupt or locked");
      },
    });
    assert.equal(brokenStore.hasCredentialLoadError(), true);
    assert.throws(
      () => brokenStore.setXCredential("auth_token=a; ct0=c", "Bearer AAAAAAAAAAAAAAAAAAAA"),
      /避免覆盖其他账号/,
    );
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
