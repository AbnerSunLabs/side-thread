import test from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeErrorMessage,
  WereadDesktopService,
  type WebviewMessage,
} from "../src/services/wereadService";
import { XDesktopService } from "../src/services/xService";

test("sanitizeErrorMessage redacts cookie and bearer tokens", () => {
  const msg = sanitizeErrorMessage(
    new Error("401 failed wr_skey=abc123; auth_token=xyz789; ct0=csrf999 Bearer SECRET.TOKEN.123"),
  );
  assert.equal(msg.includes("abc123"), false);
  assert.equal(msg.includes("xyz789"), false);
  assert.equal(msg.includes("csrf999"), false);
  assert.equal(msg.includes("SECRET.TOKEN.123"), false);
  assert.match(msg, /wr_skey=\*\*\*/);
  assert.match(msg, /Bearer \*\*\*/);
});

test("WereadDesktopService prompts auth when cookie missing and isolates stale epoch", async () => {
  const replies: WebviewMessage[] = [];
  let authPrompts = 0;

  let currentCookie = "";
  const service = new WereadDesktopService({
    getCookie: () => currentCookie,
    setCookie: (c) => {
      currentCookie = c;
    },
    postMessage: (m) => replies.push(m),
    notify: () => {},
    onAuthRequired: () => {
      authPrompts += 1;
    },
  });

  await service.handleMessage({ command: "WEREAD_GET_SHELF" });
  assert.equal(authPrompts, 1);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].command, "WEREAD_ERROR");

  // 切换账号后，旧 epoch 请求的回包应被丢弃
  let resolveSlow!: (val: unknown) => void;
  const fakeClient = {
    setCookie() {},
    execute: () =>
      new Promise((resolve) => {
        resolveSlow = resolve;
      }),
  };

  const replies2: WebviewMessage[] = [];
  const service2 = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=old",
    setCookie: () => {},
    postMessage: (m) => replies2.push(m),
    notify: () => {},
    onAuthRequired: () => {},
    client: fakeClient as any,
  });

  const pending = service2.handleMessage({ command: "WEREAD_GET_SHELF" });
  service2.syncCookie("wr_vid=2; wr_skey=new");
  resolveSlow({ books: [] });
  await pending;
  assert.equal(replies2.length, 0);
  await service.dispose();
  await service2.dispose();
});

test("XDesktopService triggers auth on 401 and rejects stale epoch responses after account switch", async () => {
  const replies: WebviewMessage[] = [];
  let authPrompts = 0;

  let resolveTimeline!: (val: any) => void;
  const service = new XDesktopService({
    getRawCredential: () => ({
      cookie: "auth_token=a1; ct0=c1",
      authorization: "Bearer t1",
    }),
    postMessage: (m) => replies.push(m),
    notify: () => {},
    onAuthRequired: () => {
      authPrompts += 1;
    },
    downloadImage: async () => {},
    api: {
      getHomeTimeline: () =>
        new Promise((resolve) => {
          resolveTimeline = resolve;
        }),
      getXUserInfo: async () => ({ code: 401, message: "Unauthorized", data: null }),
    },
  });

  // 401 应触发重新登录提醒
  await service.handleMessage({ command: "GETUSERBYNAME", payload: "test", uuid: "u1" });
  assert.equal(authPrompts, 1);
  assert.equal(replies[0].command, "SENDUSERBYNAME");
  assert.equal(replies[0].payload.ok, 0);

  // 切号后旧请求不能覆盖新账号页面
  const slowReq = service.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u2" });
  service.notifyCredentialChanged();
  resolveTimeline({ code: 0, data: {} });
  await slowReq;

  const sessionChanged = replies.find(m => m.command === "X_SESSION_CHANGED");
  const staleReply = replies.find(m => m.uuid === "u2");
  assert.ok(sessionChanged);
  assert.equal(staleReply?.payload.ok, 0);
  assert.match(staleReply?.payload.msg || "", /账号已切换/);
});
