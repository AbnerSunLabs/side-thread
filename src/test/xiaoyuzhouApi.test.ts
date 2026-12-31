import * as assert from "assert";
import { describe, it } from "mocha";

import {
  buildXiaoyuzhouHeaders,
  extractXiaoyuzhouAuth,
} from "../api/xiaoyuzhouShared";
import { parseXiaoyuzhouDiscoveryBlocks } from "../api/xiaoyuzhouDiscovery";
import {
  createLoginQrcode,
  getDiscoveryFeed,
  getInboxList,
  getPilotDiscoveryList,
  getTopList,
  getSubscriptions,
  loginWithSms,
  pollLoginQrcode,
  refreshXiaoyuzhouToken,
  sendSmsCode,
  setGlobalCredential,
  xiaoyuzhouHttp,
} from "../api/xiaoyuzhou";

describe("xiaoyuzhou shared api helpers", () => {
  it("builds app headers with auth tokens and device id", () => {
    const headers = buildXiaoyuzhouHeaders({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      contentType: "application/json",
    });

    assert.equal(headers["x-jike-access-token"], "access-token");
    assert.equal(headers["x-jike-refresh-token"], "refresh-token");
    assert.equal(headers["x-jike-device-id"], "81ADBFD6-6921-482B-9AB9-A29E7CC7BB55");
    assert.equal(headers["Content-Type"], "application/json");
    assert.equal(headers.BundleID, "app.podcast.cosmos");
  });

  it("extracts auth tokens from response headers case-insensitively", () => {
    const auth = extractXiaoyuzhouAuth({
      "x-jike-access-token": "token-a",
      "X-Jike-Refresh-Token": "token-b",
    });

    assert.deepEqual(auth, {
      accessToken: "token-a",
      refreshToken: "token-b",
    });
  });

  it("extracts auth tokens from set-cookie headers when direct headers are absent", () => {
    const auth = extractXiaoyuzhouAuth({
      "set-cookie": [
        "x-jike-access-token=cookie-access; Path=/; Domain=.xiaoyuzhoufm.com; HttpOnly",
        "x-jike-refresh-token=cookie-refresh; Path=/; Domain=.xiaoyuzhoufm.com; HttpOnly",
      ],
    });

    assert.deepEqual(auth, {
      accessToken: "cookie-access",
      refreshToken: "cookie-refresh",
    });
  });

  it("refreshes token after a 401 and retries the request once", async () => {
    const originalPost = xiaoyuzhouHttp.post;
    let discoveryAttempts = 0;

    setGlobalCredential({
      accessToken: "expired-access",
      refreshToken: "refresh-token",
    });

    xiaoyuzhouHttp.post = (async (url: string, data?: unknown, config?: any) => {
      if (String(url).includes("/v1/discovery-feed/list")) {
        discoveryAttempts += 1;
        if (discoveryAttempts === 1) {
          const error = new Error("Unauthorized") as Error & {
            response?: { status: number; data: unknown };
          };
          error.response = { status: 401, data: { message: "expired" } };
          throw error;
        }

        assert.equal(
          config?.headers?.["x-jike-access-token"],
          "new-access-token",
        );
        return { data: { data: [{ id: "ok" }] } };
      }

      if (String(url).includes("/app_auth_tokens.refresh")) {
        assert.equal(
          config?.headers?.["x-jike-refresh-token"],
          "refresh-token",
        );
        return {
          headers: {
            "x-jike-access-token": "new-access-token",
            "x-jike-refresh-token": "new-refresh-token",
          },
        };
      }

      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await getDiscoveryFeed(undefined, {
        accessToken: "expired-access",
        refreshToken: "refresh-token",
      });

      assert.equal(result.code, 0);
      assert.equal(discoveryAttempts, 2);
      assert.deepEqual(result.data, { data: [{ id: "ok" }] });
    } finally {
      xiaoyuzhouHttp.post = originalPost;
      setGlobalCredential(null);
    }
  });

  it("refreshes token after a 401 on top list GET and retries once", async () => {
    const originalGet = xiaoyuzhouHttp.get;
    const originalPost = xiaoyuzhouHttp.post;
    let topListAttempts = 0;

    setGlobalCredential({
      accessToken: "expired-access",
      refreshToken: "refresh-token",
    });

    xiaoyuzhouHttp.get = (async (url: string, config?: any) => {
      if (String(url).includes("/v1/top-list/get")) {
        topListAttempts += 1;
        if (topListAttempts === 1) {
          const error = new Error("Unauthorized") as Error & {
            response?: { status: number; data: unknown };
          };
          error.response = { status: 401, data: { message: "expired" } };
          throw error;
        }

        assert.equal(
          config?.headers?.["x-jike-access-token"],
          "new-access-token",
        );
        return { data: { data: [{ id: "top-1" }] } } as any;
      }

      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof xiaoyuzhouHttp.get;

    xiaoyuzhouHttp.post = (async (url: string, _data?: unknown, config?: any) => {
      if (String(url).includes("/app_auth_tokens.refresh")) {
        assert.equal(
          config?.headers?.["x-jike-refresh-token"],
          "refresh-token",
        );
        return {
          headers: {
            "x-jike-access-token": "new-access-token",
            "x-jike-refresh-token": "new-refresh-token",
          },
        } as any;
      }

      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await getTopList("ROCK", {
        accessToken: "expired-access",
        refreshToken: "refresh-token",
      });

      assert.equal(result.code, 0);
      assert.equal(topListAttempts, 2);
      assert.deepEqual(result.data, { data: [{ id: "top-1" }] });
    } finally {
      xiaoyuzhouHttp.get = originalGet;
      xiaoyuzhouHttp.post = originalPost;
      setGlobalCredential(null);
    }
  });

  it("requests subscription list with access token and returns data", async () => {
    const originalPost = xiaoyuzhouHttp.post;

    xiaoyuzhouHttp.post = (async (url: string, data?: unknown, config?: any) => {
      assert.ok(String(url).includes("/v1/subscription/list"));
      assert.equal(config?.headers?.["x-jike-access-token"], "access-token");
      assert.equal((data as { limit?: string })?.limit, "20");
      return { data: { data: [{ podcast: { pid: "pid-1", title: "Podcast" } }] } };
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await getSubscriptions(undefined, {
        accessToken: "access-token",
        refreshToken: "refresh-token",
      });

      assert.equal(result.code, 0);
      assert.deepEqual(result.data, {
        data: [{ podcast: { pid: "pid-1", title: "Podcast" } }],
      });
    } finally {
      xiaoyuzhouHttp.post = originalPost;
    }
  });

  it("requests pilot discovery list with access token and returns podcasts", async () => {
    const originalPost = xiaoyuzhouHttp.post;

    xiaoyuzhouHttp.post = (async (url: string, _data?: unknown, config?: any) => {
      assert.ok(String(url).includes("/v1/pilot-discovery/list"));
      assert.equal(config?.headers?.["x-jike-access-token"], "access-token");
      return {
        data: {
          data: [
            {
              podcast: {
                pid: "pid-pilot-1",
                title: "Pilot Podcast",
              },
            },
          ],
        },
      };
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await getPilotDiscoveryList({
        accessToken: "access-token",
        refreshToken: "refresh-token",
      });

      assert.equal(result.code, 0);
      assert.deepEqual(result.data, {
        data: [
          {
            podcast: {
              pid: "pid-pilot-1",
              title: "Pilot Podcast",
            },
          },
        ],
      });
    } finally {
      xiaoyuzhouHttp.post = originalPost;
    }
  });

  it("requests inbox list with access token and returns episodes", async () => {
    const originalPost = xiaoyuzhouHttp.post;

    xiaoyuzhouHttp.post = (async (url: string, data?: unknown, config?: any) => {
      assert.ok(String(url).includes("/v1/inbox/list"));
      assert.equal(config?.headers?.["x-jike-access-token"], "access-token");
      assert.equal((data as { limit?: string })?.limit, "20");
      return {
        data: {
          data: [
            {
              episode: {
                eid: "eid-inbox-1",
                title: "Inbox Episode",
              },
            },
          ],
        },
      };
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await getInboxList(undefined, {
        accessToken: "access-token",
        refreshToken: "refresh-token",
      });

      assert.equal(result.code, 0);
      assert.deepEqual(result.data, {
        data: [
          {
            episode: {
              eid: "eid-inbox-1",
              title: "Inbox Episode",
            },
          },
        ],
      });
    } finally {
      xiaoyuzhouHttp.post = originalPost;
    }
  });

  it("extracts refreshed auth tokens from refresh endpoint response headers", async () => {
    const originalPost = xiaoyuzhouHttp.post;

    xiaoyuzhouHttp.post = (async () => ({
      headers: {
        "X-Jike-Access-Token": "new-access-token",
        "X-Jike-Refresh-Token": "new-refresh-token",
      },
    })) as typeof xiaoyuzhouHttp.post;

    try {
      const credential = await refreshXiaoyuzhouToken({
        accessToken: "old-access",
        refreshToken: "old-refresh",
      });

      assert.deepEqual(credential, {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
      });
    } finally {
      xiaoyuzhouHttp.post = originalPost;
      setGlobalCredential(null);
    }
  });

  it("creates and polls official xiaoyuzhou login qrcode and refreshes tokens on confirm", async () => {
    const originalPost = xiaoyuzhouHttp.post;
    const originalGet = xiaoyuzhouHttp.get;

    xiaoyuzhouHttp.post = (async (url: string, data?: any, config?: any) => {
      if (String(url).includes("/v1/auth/qrcode/create")) {
        assert.equal(data?.clientId, "xyz-web");
        assert.equal(config?.headers?.["x-midway-app-id"], "v6worU4NnWyL");
        return {
          data: {
            id: "qr-123",
            url: "https://h5.xiaoyuzhoufm.com/oauth?qrcode_id=qr-123",
          },
        } as any;
      }

      if (String(url).includes("/v1/auth/qrcode/login")) {
        assert.equal(data?.id, "qr-123");
        return {
          data: { status: "CONFIRMED" },
          headers: {
            "set-cookie": [
              "x-jike-access-token=qr-access; Path=/",
              "x-jike-refresh-token=qr-refresh; Path=/",
            ],
          },
        } as any;
      }

      if (String(url).includes("/app_auth_tokens.refresh")) {
        return {
          headers: {
            "x-jike-access-token": "stable-qr-access",
            "x-jike-refresh-token": "stable-qr-refresh",
          },
        } as any;
      }

      throw new Error(`Unexpected POST URL: ${url}`);
    }) as typeof xiaoyuzhouHttp.post;

    xiaoyuzhouHttp.get = (async (url: string) => {
      if (String(url).includes("/web/user/get-me")) {
        return {
          data: {
            data: {
              uid: "uid-qr",
              nickname: "扫码听友",
              avatarUrl: "https://img.test/a.jpg",
            },
          },
        } as any;
      }
      throw new Error(`Unexpected GET URL: ${url}`);
    }) as typeof xiaoyuzhouHttp.get;

    try {
      const created = await createLoginQrcode();
      assert.equal(created.code, 0);
      assert.equal(created.data?.id, "qr-123");

      const polled = await pollLoginQrcode("qr-123");
      assert.equal(polled.code, 0);
      assert.equal(polled.data?.status, "CONFIRMED");
      assert.deepEqual(polled.data?.credential, {
        accessToken: "stable-qr-access",
        refreshToken: "stable-qr-refresh",
      });
      assert.equal(polled.data?.userInfo?.nickname, "扫码听友");
    } finally {
      xiaoyuzhouHttp.post = originalPost;
      xiaoyuzhouHttp.get = originalGet;
      setGlobalCredential(null);
    }
  });

  it("returns friendly message when sendSmsCode requires official captcha", async () => {
    const originalPost = xiaoyuzhouHttp.post;
    xiaoyuzhouHttp.post = (async (url: string) => {
      assert.ok(String(url).includes("/v1/auth/sendCode"));
      const err = new Error("Bad Request") as any;
      err.isAxiosError = true;
      err.response = {
        status: 400,
        data: { code: 1003, message: "empty captchaVerifyParam" },
      };
      throw err;
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const res = await sendSmsCode("13800138000");
      assert.equal(res.code, 1003);
      assert.match(res.message || "", /官方登录页/);
    } finally {
      xiaoyuzhouHttp.post = originalPost;
    }
  });

  it("refreshes credential immediately after sms login and returns the refreshed tokens", async () => {
    const originalPost = xiaoyuzhouHttp.post;
    let callCount = 0;

    xiaoyuzhouHttp.post = (async (url: string) => {
      callCount += 1;

      if (callCount === 1) {
        assert.ok(String(url).includes("/v1/auth/loginOrSignUpWithSMS"));
        return {
          headers: {
            "x-jike-access-token": "login-access-token",
            "x-jike-refresh-token": "login-refresh-token",
          },
          data: {
            data: {
              user: {
                uid: "uid-1",
                nickname: "tester",
                avatar: { picture: { smallPicUrl: "avatar-url" } },
              },
            },
          },
        };
      }

      assert.ok(String(url).includes("/app_auth_tokens.refresh"));
      return {
        headers: {
          "x-jike-access-token": "stable-access-token",
          "x-jike-refresh-token": "stable-refresh-token",
        },
      };
    }) as typeof xiaoyuzhouHttp.post;

    try {
      const result = await loginWithSms("17600000000", "1234");

      assert.equal(result.code, 0);
      assert.equal(callCount, 2);
      assert.deepEqual(result.data?.credential, {
        accessToken: "stable-access-token",
        refreshToken: "stable-refresh-token",
      });
      assert.equal(result.data?.userInfo.nickname, "tester");
    } finally {
      xiaoyuzhouHttp.post = originalPost;
      setGlobalCredential(null);
    }
  });

  it("parses banner, recommendation, and editor pick blocks from discovery feed", () => {
    const blocks = parseXiaoyuzhouDiscoveryBlocks([
      {
        type: "DISCOVERY_COVER_BANNER",
        data: [{ id: "banner-1", image: "banner.jpg", voiceover: "banner" }],
      },
      {
        type: "DISCOVERY_EPISODE_RECOMMEND",
        data: {
          title: "为你推荐",
          target: [
            {
              episode: { eid: "ep-1", title: "Episode 1" },
            },
          ],
        },
      },
      {
        type: "EDITOR_PICK",
        data: {
          date: "2026-04-10",
          picks: [
            {
              episode: { eid: "ep-2", title: "Episode 2" },
            },
          ],
        },
      },
    ]);

    assert.equal(blocks.length, 3);
    assert.deepEqual(blocks[0], {
      type: "BANNER",
      items: [
        {
          id: "banner-1",
          image: "banner.jpg",
          url: undefined,
          title: "banner",
        },
      ],
    });
    assert.equal(blocks[1].type, "EPISODES");
    assert.equal(blocks[1].items[0].eid, "ep-1");
    assert.equal(blocks[2].type, "EDITOR_PICK");
    assert.equal(blocks[2].title, "编辑精选");
    assert.equal(blocks[2].items[0].eid, "ep-2");
  });
});
