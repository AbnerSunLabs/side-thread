import test from "node:test";
import assert from "node:assert/strict";
import { WeReadClient } from "../../src/api/weread/client";
import { sanitizeChapterCss } from "../src/services/chapterSanitizer";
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
    start: (bookId: string, chapterUid: number) => {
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

  await service.handleMessage({
    command: "WEREAD_READ_SESSION_START",
    payload: { bookId: "b1", chapterUid: 10, chapterIdx: 0, format: "epub" },
  });
  assert.equal(events.length, 0);

  service.setVisible(true);
  assert.deepEqual(events, ["start:b1:10"]);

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

test("WereadDesktopService blocks unauthenticated requests, isolates stale epoch replies/errors, and keeps chapter CSS single-scoped", async () => {
  // 1. 未登录拦截并提示登录
  const unauthReplies: WebviewMessage[] = [];
  let unauthPrompts = 0;
  const unauthService = new WereadDesktopService({
    getCookie: () => "",
    setCookie: () => {},
    postMessage: (m) => unauthReplies.push(m),
    notify: () => {},
    onAuthRequired: () => {
      unauthPrompts += 1;
    },
  });
  await unauthService.handleMessage({ command: "WEREAD_GET_SHELF" });
  assert.equal(unauthPrompts, 1);
  assert.equal(unauthReplies.length, 1);
  assert.equal(unauthReplies[0].command, "WEREAD_ERROR");

  // 2. 切号后旧 epoch 的成功回包和失败异常都必须丢弃，不发消息也不弹登录提醒
  let resolveOld!: (v: unknown) => void;
  let rejectOld!: (err: Error) => void;
  let stalePrompts = 0;
  const staleReplies: WebviewMessage[] = [];
  let reqIdx = 0;
  const staleService = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=old",
    setCookie: () => {},
    postMessage: (m) => staleReplies.push(m),
    notify: () => {},
    onAuthRequired: () => {
      stalePrompts += 1;
    },
    clientFactory: () =>
      ({
        execute: () => {
          reqIdx += 1;
          if (reqIdx === 1) {
            return new Promise((res) => {
              resolveOld = res;
            });
          }
          return new Promise((_res, rej) => {
            rejectOld = rej;
          });
        },
      }) as any,
  });
  const pOk = staleService.handleMessage({ command: "WEREAD_GET_SHELF" });
  const pErr = staleService.handleMessage({ command: "WEREAD_GET_SHELF" });
  staleService.syncCookie("wr_vid=2; wr_skey=new");
  resolveOld({ books: [] });
  rejectOld(new Error("401 auth failed"));
  await Promise.all([pOk, pErr]);
  assert.equal(stalePrompts, 0);
  assert.equal(staleReplies.length, 0);

  // 3. 章节正文实体清洗 + 主进程不提前加前缀，前端最终限定一次不产生嵌套选择器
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
          html: '&lt;script&gt;bad()&lt;/script&gt;<p onclick="bad()">正文&#999999999;</p>',
          style: '@media print { p { display: none; } } body { position: fixed; } p { color: red; }',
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
  assert.equal(chapterReplies[0].payload.style.includes(".weread-app .xhtml-content"), false);
  const renderedStyle = sanitizeChapterCss(chapterReplies[0].payload.style);
  assert.equal(renderedStyle.includes(".weread-app .xhtml-content .weread-app .xhtml-content"), false);
  assert.ok(renderedStyle.includes(".weread-app .xhtml-content p { color: red; }"));
  assert.equal(renderedStyle.includes("display: none"), false);

  await unauthService.dispose();
  await staleService.dispose();
  await chapterService.dispose();
});

test("XDesktopService validates owner ID (primary missing/mismatch & fallback), blocks oversized upload, strips raw payload, and isolates stale epoch", async () => {
  const replies: WebviewMessage[] = [];
  let authPrompts = 0;
  let userTweetsMode: "primary-mismatch" | "primary-missing-id" | "fallback-mismatch" =
    "primary-mismatch";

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
      getXUserTweets: async () => {
        if (userTweetsMode === "primary-mismatch") {
          return {
            code: 0,
            data: {
              user: {
                result: {
                  rest_id: "777",
                  legacy: { name: "WrongPrimaryUser", screen_name: "wrong" },
                },
              },
            },
          };
        }
        if (userTweetsMode === "primary-missing-id") {
          return {
            code: 0,
            data: {
              user: {
                result: {
                  legacy: { name: "MissingIdUser", screen_name: "noid" },
                },
              },
            },
          };
        }
        return {
          code: 0,
          data: {
            user: {
              result: {
                timeline: {
                  timeline: {
                    instructions: [
                      {
                        type: "TimelineAddEntries",
                        entries: [
                          {
                            entryId: "tweet-1",
                            content: {
                              itemContent: {
                                tweet_results: {
                                  result: {
                                    core: {
                                      user_results: {
                                        result: {
                                          rest_id: "888",
                                          legacy: { name: "OtherAuthor", screen_name: "other" },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            },
                          },
                        ],
                      },
                    ],
                  },
                },
              },
            },
          },
        };
      },
    },
  });

  // 1. 主分支 rest_id 不匹配、缺失 rest_id、降级分支 rest_id 不匹配，全部走安全降级资料
  for (const mode of ["primary-mismatch", "primary-missing-id", "fallback-mismatch"] as const) {
    userTweetsMode = mode;
    const id = `u-me-${mode}`;
    await service.handleMessage({ command: "GET_MY_USER_INFO", uuid: id });
    const meReply = replies.find(m => m.uuid === id);
    assert.equal(meReply?.payload.ok, 1);
    assert.equal(meReply?.payload.data.name, "我的个人页面");
  }

  // 2. 超大字符串在 JSON.parse 之前被拦截
  const hugePayload = "x".repeat(22 * 1024 * 1024 + 10);
  await service.handleMessage({ command: "GETUPLOADIMGURL", payload: hugePayload, uuid: "u-big" });
  const bigReply = replies.find(m => m.uuid === "u-big");
  assert.equal(bigReply?.payload.ok, 0);
  assert.match(bigReply?.payload.msg || "", /不符合要求/);

  // 3. 切号后旧请求的 401 不得触发新账号登录提醒
  await service.handleMessage({ command: "GETUSERBYNAME", payload: "test", uuid: "u1" });
  assert.equal(authPrompts, 1);
  const slowReq = service.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u2" });
  service.notifyCredentialChanged();
  resolveTimeline({ code: 401, message: "Old account expired", data: null });
  await slowReq;
  assert.equal(authPrompts, 1);
  const staleReply = replies.find(m => m.uuid === "u2");
  assert.equal(staleReply?.payload.ok, 0);
  assert.match(staleReply?.payload.msg || "", /账号已切换/);

  // 4. 正常时间线回包不包含原始 GraphQL data / payload 冗余字段，且调用前触发代理同步钩子
  const cleanReplies: WebviewMessage[] = [];
  let beforeRequestCount = 0;
  const cleanService = new XDesktopService({
    getRawCredential: () => ({
      cookie: "auth_token=a1; ct0=c1",
      authorization: "Bearer AAAAAAAAAAAAAAAAAAAA%3D1234",
    }),
    postMessage: (m) => cleanReplies.push(m),
    notify: () => {},
    onAuthRequired: () => {},
    downloadImage: async () => {},
    beforeRequest: async () => {
      beforeRequestCount += 1;
    },
    api: {
      getHomeTimeline: async () => ({
        code: 0,
        data: { secretRawField: "should_not_leak", instructions: [] },
      }),
    },
  });
  await cleanService.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u3" });
  assert.equal(beforeRequestCount, 1);
  assert.equal(cleanReplies[0].payload.ok, 1);
  assert.equal("data" in cleanReplies[0].payload, false);
  assert.equal("payload" in cleanReplies[0].payload, false);
  assert.equal(JSON.stringify(cleanReplies[0].payload).includes("should_not_leak"), false);
});
