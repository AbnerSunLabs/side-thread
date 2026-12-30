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

test("DesktopStore encrypts credentials (including percent-encoded X Bearer) with 0600 mode and zero plaintext", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-"));
  try {
    const cipher = createTestCipher(true);
    const store = new DesktopStore(dir, cipher);

    const wereadSecret = "wr_vid=123456; wr_skey=super_secret_skey_value";
    const xCookie = "auth_token=secret_auth_token; ct0=secret_ct0_token";
    // 真实 X 网页端 Authorization 含 %3D 百分号编码
    const xAuth = "Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8";

    store.setWereadCookie(wereadSecret);
    store.setXCredential(xCookie, xAuth);

    assert.deepEqual(store.getAuthStatus(), { weread: true, x: true });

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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("DesktopStore blocks zero-byte/corrupt overwrite and never mutates memory before disk write succeeds", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-safe-"));
  try {
    // 1. 零字节已存在密文视为损坏，不可当空数据覆盖
    fs.writeFileSync(path.join(dir, "credentials.enc"), Buffer.alloc(0));
    const zeroStore = new DesktopStore(dir, createTestCipher(true));
    assert.equal(zeroStore.hasCredentialLoadError(), true);
    assert.throws(
      () => zeroStore.setWereadCookie("wr_vid=1; wr_skey=abc"),
      /避免覆盖其他账号/,
    );
    fs.rmSync(path.join(dir, "credentials.enc"), { force: true });

    // 2. 启动时钥匙串不可用 -> 后续恢复可读但写盘失败 -> 内存不能被重读提前修改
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
    assert.deepEqual(store.getAuthStatus(), { weread: false, x: false });

    available = true;
    assert.throws(
      () => store.setXCredential("auth_token=a; ct0=c", "Bearer AAAAAAAAAAAAAAAAAAAA"),
      /write fail/,
    );
    // 写盘失败时，内存状态保持原样未分叉
    assert.deepEqual(store.getAuthStatus(), { weread: false, x: false });
    assert.equal(store.hasCredentialLoadError(), true);

    // 写盘恢复成功后，原有微信读书凭据与新 X 凭据均被完整保留
    failEncrypt = false;
    store.setXCredential("auth_token=a; ct0=c", "Bearer AAAAAAAAAAAAAAAAAAAA");
    assert.deepEqual(store.getAuthStatus(), { weread: true, x: true });
    assert.equal(store.getWereadCookie(), "wr_vid=1; wr_skey=existing");
    assert.equal(store.hasCredentialLoadError(), false);

    // 3. 残缺凭据或非法字符校验
    assert.equal(validateWereadCookie("wr_vid=1; wr_skey=a\r\nX: 1").ok, false);
    assert.equal(validateXCredential("ct0=only", "Bearer AAAAAAAAAAAAAAAAAAAA").ok, false);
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
