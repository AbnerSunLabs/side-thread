import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs";
import * as path from "path";
import {
  XiaoyuzhouDesktopService,
  type XiaoyuzhouAuthSnapshot,
} from "../src/services/xiaoyuzhouService";
import { sanitizeErrorMessage, type WebviewMessage } from "../src/services/wereadService";
import {
  ALL_WEBVIEW_COMMANDS,
  XIAOYUZHOU_ALLOWED_COMMANDS,
} from "../src/shared/allowedCommands";
import { setGlobalCredential } from "../../src/api/xiaoyuzhou";

function createMemoryAuth(initial?: XiaoyuzhouAuthSnapshot) {
  let state: XiaoyuzhouAuthSnapshot = initial || {
    credential: null,
    userInfo: null,
    deviceId: null,
  };
  return {
    getAuthState: () => state,
    saveAuthState: (
      credential: { accessToken: string; refreshToken: string },
      userInfo: XiaoyuzhouAuthSnapshot["userInfo"],
      deviceId?: string,
    ) => {
      state = {
        credential,
        userInfo,
        deviceId: deviceId || null,
      };
    },
    clearAuthState: () => {
      state = { credential: null, userInfo: null, deviceId: null };
    },
    snapshot: () => state,
  };
}

test("sanitizeErrorMessage redacts xiaoyuzhou tokens", () => {
  const msg = sanitizeErrorMessage(
    new Error("refresh failed accessToken=secret-access refreshToken=secret-refresh"),
  );
  assert.equal(msg.includes("secret-access"), false);
  assert.equal(msg.includes("secret-refresh"), false);
});

test("XiaoyuzhouDesktopService covers SMS login, refresh persist, logout, and epoch isolation", async () => {
  const replies: WebviewMessage[] = [];
  const auth = createMemoryAuth();
  let authChanged = 0;
  let resolveDiscovery!: (val: any) => void;
  let discoveryStarted = false;

  const service = new XiaoyuzhouDesktopService({
    getAuthState: () => auth.getAuthState(),
    saveAuthState: (credential, userInfo, deviceId) =>
      auth.saveAuthState(credential, userInfo, deviceId),
    clearAuthState: () => auth.clearAuthState(),
    postMessage: (message) => replies.push(message),
    notify: () => {},
    onAuthRequired: () => {},
    onAuthChanged: () => {
      authChanged += 1;
    },
    api: {
      sendSmsCode: async () => ({ code: 0, data: true }),
      loginWithSms: async () => ({
        code: 0,
        data: {
          credential: { accessToken: "access-a", refreshToken: "refresh-a" },
          userInfo: { uid: "u1", nickname: "听友甲" },
        },
      }),
      getDiscoveryFeed: () =>
        new Promise((resolve) => {
          discoveryStarted = true;
          resolveDiscovery = resolve;
        }),
      getTopList: async () => {
        setGlobalCredential({ accessToken: "access-new", refreshToken: "refresh-new" });
        return { code: 0, data: [] };
      },
    },
  });

  await service.handleMessage({
    command: "XIAOYUZHOU_SEND_CODE",
    payload: { phoneNumber: "13800138000" },
    uuid: "sms-1",
  });
  assert.equal(replies.find((item) => item.uuid === "sms-1")?.payload.code, 0);

  await service.handleMessage({
    command: "XIAOYUZHOU_LOGIN_WITH_SMS",
    payload: { phoneNumber: "13800138000", verifyCode: "123456" },
    uuid: "login-1",
  });
  const loginReply = replies.find((item) => item.uuid === "login-1");
  assert.equal(loginReply?.payload.code, 0);
  // 确认不会向前端渲染层泄露原始 accessToken / refreshToken
  assert.equal("credential" in (loginReply?.payload.data || {}), false);
  assert.equal(loginReply?.payload.data?.userInfo?.nickname, "听友甲");
  assert.equal(auth.snapshot().credential?.accessToken, "access-a");
  assert.equal(auth.snapshot().userInfo?.nickname, "听友甲");
  assert.ok(replies.some((item) => item.command === "XIAOYUZHOU_AUTH_SYNC" && item.payload.isLoggedIn));
  assert.ok(authChanged >= 1);

  await service.handleMessage({ command: "XIAOYUZHOU_GET_USER_INFO", uuid: "me-1" });
  const meReply = replies.find((item) => item.uuid === "me-1");
  assert.equal(meReply?.payload.data.isLoggedIn, true);
  assert.equal(meReply?.payload.data.userInfo.nickname, "听友甲");

  await service.handleMessage({
    command: "XIAOYUZHOU_GET_TOP_LIST",
    payload: { category: "HOT" },
    uuid: "top-1",
  });
  assert.equal(auth.snapshot().credential?.accessToken, "access-new");
  assert.equal(replies.find((item) => item.uuid === "top-1")?.payload.code, 0);

  const pending = service.handleMessage({
    command: "XIAOYUZHOU_GET_DISCOVERY_FEED",
    uuid: "feed-1",
  });
  const startedAt = Date.now();
  while (!discoveryStarted && Date.now() - startedAt < 1000) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(discoveryStarted, true);
  service.logout();
  resolveDiscovery({ code: 0, data: { stale: true } });
  await pending;
  const staleReply = replies.find((item) => item.uuid === "feed-1");
  assert.equal(staleReply?.payload.code, -1);
  assert.match(staleReply?.payload.message || "", /账号已切换/);
  assert.equal(auth.snapshot().credential, null);

  await service.handleMessage({ command: "XIAOYUZHOU_LOGOUT", uuid: "logout-1" });
  assert.equal(replies.find((item) => item.uuid === "logout-1")?.payload.code, 0);

  const leak = sanitizeErrorMessage(
    new Error("login exploded accessToken=tok-secret at /Users/abnersun/secret/file.enc"),
  );
  assert.equal(leak.includes("tok-secret"), false);
  assert.equal(leak.includes("/Users/abnersun"), false);
});

test("XiaoyuzhouDesktopService QR login commits tokens in main process without leaking them to webview", async () => {
  const replies: WebviewMessage[] = [];
  const auth = createMemoryAuth();
  let webLoginOpened = 0;

  const service = new XiaoyuzhouDesktopService({
    getAuthState: () => auth.getAuthState(),
    saveAuthState: (credential, userInfo, deviceId) =>
      auth.saveAuthState(credential, userInfo, deviceId),
    clearAuthState: () => auth.clearAuthState(),
    postMessage: (message) => replies.push(message),
    notify: () => {},
    onAuthRequired: () => {},
    onOpenWebLogin: async () => {
      webLoginOpened += 1;
      return { ok: true };
    },
    api: {
      createLoginQrcode: async () => ({
        code: 0,
        data: { id: "qr-1", url: "https://h5.xiaoyuzhoufm.com/oauth?qrcode_id=qr-1" },
      }),
      pollLoginQrcode: async () => ({
        code: 0,
        data: {
          status: "CONFIRMED",
          credential: { accessToken: "qr-access-secret", refreshToken: "qr-refresh-secret" },
          userInfo: { uid: "u-qr", nickname: "扫码用户" },
        },
      }),
    },
  });

  await service.handleMessage({ command: "XIAOYUZHOU_CREATE_LOGIN_QR", uuid: "qr-create" });
  const createReply = replies.find((item) => item.uuid === "qr-create");
  assert.equal(createReply?.payload.code, 0);
  assert.equal(createReply?.payload.data?.id, "qr-1");

  await service.handleMessage({
    command: "XIAOYUZHOU_POLL_LOGIN_QR",
    payload: { id: "qr-1" },
    uuid: "qr-poll",
  });
  const pollReply = replies.find((item) => item.uuid === "qr-poll");
  assert.equal(pollReply?.payload.code, 0);
  assert.equal(pollReply?.payload.data?.status, "CONFIRMED");
  assert.equal("credential" in (pollReply?.payload.data || {}), false);
  assert.equal(auth.snapshot().credential?.accessToken, "qr-access-secret");
  assert.equal(auth.snapshot().userInfo?.nickname, "扫码用户");

  await service.handleMessage({ command: "XIAOYUZHOU_OPEN_WEB_LOGIN", uuid: "web-login" });
  assert.equal(webLoginOpened, 1);
  assert.equal(replies.find((item) => item.uuid === "web-login")?.payload.code, 0);
});

test("every XIAOYUZHOU_* command sent by xiaoyuzhou webview is allowlisted in both preload and main", () => {
  const srcDir = path.resolve(__dirname, "../../../../xiaoyuzhou/src");
  const sentCommands = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, "utf-8");
        for (const match of content.matchAll(
          /(?:request(?:<[^>]+>)?\s*\(\s*|command\s*:\s*)["'](XIAOYUZHOU_[A-Z0-9_]+)["']/g,
        )) {
          sentCommands.add(match[1]);
        }
      }
    }
  };
  walk(srcDir);
  assert.ok(sentCommands.size > 0, "should detect xiaoyuzhou webview commands");
  for (const cmd of sentCommands) {
    assert.ok(
      XIAOYUZHOU_ALLOWED_COMMANDS.has(cmd),
      `missing ${cmd} in XIAOYUZHOU_ALLOWED_COMMANDS`,
    );
    assert.ok(
      ALL_WEBVIEW_COMMANDS.has(cmd),
      `missing ${cmd} in ALL_WEBVIEW_COMMANDS (preload allowlist)`,
    );
  }
});
