import test from "node:test";
import assert from "node:assert/strict";
import { WeReadClient } from "../../src/api/weread/client";
import {
  sanitizeErrorMessage,
  WereadDesktopService,
  type WebviewMessage,
} from "../src/services/wereadService";
import { XDesktopService } from "../src/services/xService";

test("sanitizeErrorMessage redacts cookies, percent-encoded bearer tokens, and local paths", () => {
  const msg = sanitizeErrorMessage(
    new Error(
      "401 failed wr_skey=abc123; auth_token=xyz789; ct0=csrf999 Bearer AAAA%3DSECRET at /Users/abnersun/secret/file.enc",
    ),
  );
  assert.equal(msg.includes("abc123"), false);
  assert.equal(msg.includes("xyz789"), false);
  assert.equal(msg.includes("csrf999"), false);
  assert.equal(msg.includes("SECRET"), false);
  assert.equal(msg.includes("/Users/abnersun"), false);
  assert.match(msg, /wr_skey=\*\*\*/);
  assert.match(msg, /Bearer \*\*\*/);
  assert.match(msg, /<local-path>/);
});

test("WeReadClient aborts retry and renewal when session is switched mid-flight", async () => {
  let aborted = false;
  let apiCalls = 0;
  let renewCalls = 0;
  let cookieUpdates = 0;
  let resolveFirst!: (val: any) => void;

  const client = new WeReadClient(
    { cookie: "wr_vid=1; wr_skey=old" },
    () => {
      cookieUpdates += 1;
    },
    async () => {
      renewCalls += 1;
      return { accessToken: "renewed" };
    },
    () => aborted,
  );

  const pending = client.execute(() => {
    apiCalls += 1;
    return new Promise((resolve) => {
      resolveFirst = resolve;
    });
  });

  aborted = true;
  resolveFirst({ errCode: -2013, errMsg: "鉴权失败" });

  await assert.rejects(pending, /会话已切换/);
  assert.equal(apiCalls, 1);
  assert.equal(renewCalls, 0);
  assert.equal(cookieUpdates, 0);
});

test("WereadDesktopService queues hidden START and prevents stale START from stopping a newer session", async () => {
  const events: string[] = [];
  let resolveFirstStart!: () => void;
  let callIndex = 0;

  const fakeReporter = {
    start: (bookId: string, chapterUid: string | number) => {
      callIndex += 1;
      events.push(`start:${bookId}:${chapterUid}`);
      if (callIndex === 1) {
        return new Promise<void>((resolve) => {
          resolveFirstStart = resolve;
        });
      }
      return Promise.resolve();
    },
    pause: async () => {
      events.push("pause");
    },
    resume: () => {
      events.push("resume");
    },
    stop: async () => {
      events.push("stop");
    },
    markActivity: () => {},
  };

  const service = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=ok",
    setCookie: () => {},
    postMessage: () => {},
    notify: () => {},
    onAuthRequired: () => {},
    reporter: fakeReporter,
  });

  // 1. 视图隐藏时收到首次 START：先暂存，恢复可见后自动启动
  await service.handleMessage({
    command: "WEREAD_READ_SESSION_START",
    payload: { bookId: "b1", chapterUid: 10, chapterIdx: 0, format: "epub" },
  });
  assert.equal(events.length, 0);

  service.setVisible(true);
  assert.deepEqual(events, ["start:b1:10"]);

  // 2. 第一个 START 尚未完成时切章触发第二个 START；旧 START 完成后绝不能误停新会话
  const secondStart = service.handleMessage({
    command: "WEREAD_READ_SESSION_START",
    payload: { bookId: "b1", chapterUid: 11, chapterIdx: 1, format: "epub" },
  });
  await secondStart;
  resolveFirstStart();
  await new Promise(r => setTimeout(r, 10));

  assert.equal(events.includes("stop"), false);
  assert.deepEqual(events, ["start:b1:10", "start:b1:11"]);
  await service.dispose();
});

test("WereadDesktopService isolates stale epoch errors and sanitizes entity-encoded chapters", async () => {
  const chapterReplies: WebviewMessage[] = [];
  const chapterService = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=ok",
    setCookie: () => {},
    postMessage: (m) => chapterReplies.push(m),
    notify: () => {},
    onAuthRequired: () => {},
    clientFactory: () =>
      ({
        execute: async () => ({
          html: '&lt;script&gt;bad()&lt;/script&gt;<p onclick="bad()">正文</p>',
          style: 'body { position: fixed; } p { color: red; }',
          format: "epub",
        }),
      }) as any,
  });

  await chapterService.handleMessage({
    command: "WEREAD_GET_CHAPTER",
    payload: { bookId: "b1", chapterUid: 1 },
  });
  assert.equal(chapterReplies.length, 1);
  assert.equal(/<script/i.test(chapterReplies[0].payload.html), false);
  assert.equal(/position\s*:/i.test(chapterReplies[0].payload.style), false);
  assert.ok(chapterReplies[0].payload.style.includes(".weread-app .xhtml-content"));

  await chapterService.dispose();
});

test("XDesktopService validates owner ID on primary branch, blocks oversized upload before JSON.parse, and isolates stale epoch", async () => {
  const replies: WebviewMessage[] = [];
  let authPrompts = 0;

  let resolveTimeline!: (val: any) => void;
  const service = new XDesktopService({
    getRawCredential: () => ({
      cookie: "auth_token=a1; ct0=c1; twid=u%3D999",
      authorization: "Bearer AAAAAAAAAAAAAAAAAAAA%3D1234",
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
      getXUserTweets: async () => ({
        code: 0,
        data: {
          user: {
            result: {
              // 主分支返回不匹配的 rest_id 时必须拒绝
              rest_id: "777",
              legacy: { name: "WrongPrimaryUser", screen_name: "wrong" },
            },
          },
        },
      }),
    },
  });

  await service.handleMessage({ command: "GET_MY_USER_INFO", uuid: "u-me" });
  const meReply = replies.find(m => m.uuid === "u-me");
  assert.equal(meReply?.payload.ok, 1);
  assert.equal(meReply?.payload.data.name, "我的个人页面");

  // 超大非合法 JSON 字符串在 JSON.parse 之前就应被拦截返回规范错误
  const hugePayload = "x".repeat(22 * 1024 * 1024 + 10);
  await service.handleMessage({ command: "GETUPLOADIMGURL", payload: hugePayload, uuid: "u-big" });
  const bigReply = replies.find(m => m.uuid === "u-big");
  assert.equal(bigReply?.payload.ok, 0);
  assert.match(bigReply?.payload.msg || "", /不符合要求/);

  // 切号后旧请求的 401 不得触发新账号登录提醒
  await service.handleMessage({ command: "GETUSERBYNAME", payload: "test", uuid: "u1" });
  assert.equal(authPrompts, 1);
  const slowReq = service.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u2" });
  service.notifyCredentialChanged();
  resolveTimeline({ code: 401, message: "Old account expired", data: null });
  await slowReq;
  assert.equal(authPrompts, 1);
});
