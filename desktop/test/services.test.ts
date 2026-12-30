import test from "node:test";
import assert from "node:assert/strict";
import { WeReadClient } from "../../src/api/weread/client";
import {
  sanitizeErrorMessage,
  WereadDesktopService,
  type WebviewMessage,
} from "../src/services/wereadService";
import { XDesktopService } from "../src/services/xService";

test("sanitizeErrorMessage redacts cookies, bearer tokens, and local paths", () => {
  const msg = sanitizeErrorMessage(
    new Error(
      "401 failed wr_skey=abc123; auth_token=xyz789; ct0=csrf999 Bearer SECRET.TOKEN.123 at /Users/abnersun/secret/file.enc",
    ),
  );
  assert.equal(msg.includes("abc123"), false);
  assert.equal(msg.includes("xyz789"), false);
  assert.equal(msg.includes("csrf999"), false);
  assert.equal(msg.includes("SECRET.TOKEN.123"), false);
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

  // 请求进行中发生切号，旧请求返回鉴权失败时绝不能续期或重试
  aborted = true;
  resolveFirst({ errCode: -2013, errMsg: "鉴权失败" });

  await assert.rejects(pending, /会话已切换/);
  assert.equal(apiCalls, 1);
  assert.equal(renewCalls, 0);
  assert.equal(cookieUpdates, 0);
});

test("WereadDesktopService isolates stale epoch errors, sanitizes chapters, and blocks unauthenticated calls", async () => {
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

  // 切号后旧请求抛错既不能发回包，也不能污染新账号的登录提醒
  let rejectOld!: (err: Error) => void;
  let authPrompts2 = 0;
  const replies2: WebviewMessage[] = [];
  const service2 = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=old",
    setCookie: () => {},
    postMessage: (m) => replies2.push(m),
    notify: () => {},
    onAuthRequired: () => {
      authPrompts2 += 1;
    },
    clientFactory: ({ cookie, onCookieUpdate, isAborted }) =>
      new WeReadClient(
        { cookie },
        onCookieUpdate,
        async () => ({ accessToken: "never" }),
        isAborted,
      ),
  });

  // 验证章节清洗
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
          html: '<p onclick="bad()">正文</p><script>evil()</script>',
          style: 'p{color:red}</style><script>x</script>',
          format: "epub",
        }),
      }) as any,
  });

  await chapterService.handleMessage({
    command: "WEREAD_GET_CHAPTER",
    payload: { bookId: "b1", chapterUid: 1 },
  });
  assert.equal(chapterReplies.length, 1);
  assert.equal(chapterReplies[0].command, "WEREAD_CHAPTER_DATA");
  assert.equal(/<script/i.test(chapterReplies[0].payload.html), false);
  assert.equal(/onclick/i.test(chapterReplies[0].payload.html), false);
  assert.equal(/<\/style>/i.test(chapterReplies[0].payload.style), false);

  // 验证旧 epoch 异常不污染新账号提醒
  const staleService = new WereadDesktopService({
    getCookie: () => "wr_vid=1; wr_skey=old",
    setCookie: () => {},
    postMessage: (m) => replies2.push(m),
    notify: () => {},
    onAuthRequired: () => {
      authPrompts2 += 1;
    },
    clientFactory: () =>
      ({
        execute: () =>
          new Promise((_res, rej) => {
            rejectOld = rej;
          }),
      }) as any,
  });
  const pendingFail = staleService.handleMessage({ command: "WEREAD_GET_SHELF" });
  staleService.syncCookie("wr_vid=2; wr_skey=new");
  rejectOld(new Error("401 auth failed"));
  await pendingFail;
  assert.equal(authPrompts2, 0);
  assert.equal(replies2.length, 0);

  await service.dispose();
  await service2.dispose();
  await chapterService.dispose();
  await staleService.dispose();
});

test("XDesktopService isolates stale auth prompts, strips raw GraphQL payload, and checks owner ID", async () => {
  const replies: WebviewMessage[] = [];
  let authPrompts = 0;

  let resolveTimeline!: (val: any) => void;
  const service = new XDesktopService({
    getRawCredential: () => ({
      cookie: "auth_token=a1; ct0=c1; twid=u%3D999",
      authorization: "Bearer AAAAAAAAAAAAAAAAAAAA",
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
      }),
    },
  });

  // 1. 当前账号 401 触发登录提醒
  await service.handleMessage({ command: "GETUSERBYNAME", payload: "test", uuid: "u1" });
  assert.equal(authPrompts, 1);

  // 2. GET_MY_USER_INFO 不把 rest_id 不匹配的他人当作当前账号
  await service.handleMessage({ command: "GET_MY_USER_INFO", uuid: "u-me" });
  const meReply = replies.find(m => m.uuid === "u-me");
  assert.equal(meReply?.payload.ok, 1);
  assert.equal(meReply?.payload.data.name, "我的个人页面");

  // 3. 切号后旧请求的 401 不得再次触发登录提醒，也不得污染新账号
  const slowReq = service.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u2" });
  service.notifyCredentialChanged();
  resolveTimeline({ code: 401, message: "Old account expired", data: null });
  await slowReq;
  assert.equal(authPrompts, 1);
  const staleReply = replies.find(m => m.uuid === "u2");
  assert.equal(staleReply?.payload.ok, 0);
  assert.match(staleReply?.payload.msg || "", /账号已切换/);

  // 4. 正常时间线回包不包含原始 GraphQL data / payload 冗余字段
  const cleanReplies: WebviewMessage[] = [];
  const cleanService = new XDesktopService({
    getRawCredential: () => ({
      cookie: "auth_token=a1; ct0=c1",
      authorization: "Bearer AAAAAAAAAAAAAAAAAAAA",
    }),
    postMessage: (m) => cleanReplies.push(m),
    notify: () => {},
    onAuthRequired: () => {},
    downloadImage: async () => {},
    api: {
      getHomeTimeline: async () => ({
        code: 0,
        data: { secretRawField: "should_not_leak", instructions: [] },
      }),
    },
  });
  await cleanService.handleMessage({ command: "GETDATA", payload: "hot", uuid: "u3" });
  assert.equal("data" in cleanReplies[0].payload, false);
  assert.equal("payload" in cleanReplies[0].payload, false);
});
