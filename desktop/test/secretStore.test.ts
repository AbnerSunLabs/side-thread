import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as crypto from "crypto";
import { DesktopStore, type CipherAdapter } from "../src/main/secretStore";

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

test("DesktopStore encrypts credentials on disk with 0600 mode and zero plaintext", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-"));
  try {
    const cipher = createTestCipher(true);
    const store = new DesktopStore(dir, cipher);

    const wereadSecret = "wr_vid=123456; wr_skey=super_secret_skey_value";
    const xCookie = "auth_token=secret_auth_token; ct0=secret_ct0_token";
    const xAuth = "Bearer AAAA_SECRET_BEARER_TOKEN";

    store.setWereadCookie(wereadSecret);
    store.setXCredential(xCookie, xAuth);

    assert.deepEqual(store.getAuthStatus(), { weread: true, x: true });

    const encPath = path.join(dir, "credentials.enc");
    const rawDisk = fs.readFileSync(encPath);
    const diskStr = rawDisk.toString("utf8");
    assert.equal(diskStr.includes("super_secret_skey_value"), false);
    assert.equal(diskStr.includes("secret_auth_token"), false);
    assert.equal(diskStr.includes("AAAA_SECRET_BEARER_TOKEN"), false);

    const stat = fs.statSync(encPath);
    assert.equal(stat.mode & 0o777, 0o600);

    // 重新实例读取应完整还原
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

test("DesktopStore refuses to save plaintext credentials when safeStorage is unavailable", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "touchfish-store-unavail-"));
  try {
    const store = new DesktopStore(dir, createTestCipher(false));
    assert.throws(() => store.setWereadCookie("wr_vid=1; wr_skey=abc"), /钥匙串加密不可用/);
    assert.equal(fs.existsSync(path.join(dir, "credentials.enc")), false);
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
