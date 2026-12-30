import {
  getHomeTimeline,
  getHomeTimelineRefresh,
  getXUserTweets,
  getHomeTimelineNext,
  getHomeLatestTimeline,
  getHomeLatestTimelineNext,
  getTweetDetail,
  getXUserInfo,
  getXSearchTimeline,
  followXUser,
  unfollowXUser,
  translateXPost,
  createXTweet,
  repostXTweet,
  uploadXMedia,
  favoriteXTweet,
  unfavoriteXTweet,
  getXFollowing,
  type XCredential,
} from "../../../src/api/x";
import {
  extractCt0FromCookie,
  extractTwidFromCookie,
  parseXTimelineToXAJAX,
} from "../../../src/core/xMapper";
import { detectImageType } from "../../../src/utils/xImageGuard";
import { validateXCredential } from "../main/secretStore";
import { sanitizeErrorMessage, type WebviewMessage } from "./wereadService";

export interface XApiClient {
  getHomeTimeline: typeof getHomeTimeline;
  getHomeTimelineRefresh: typeof getHomeTimelineRefresh;
  getHomeTimelineNext: typeof getHomeTimelineNext;
  getHomeLatestTimeline: typeof getHomeLatestTimeline;
  getHomeLatestTimelineNext: typeof getHomeLatestTimelineNext;
  getTweetDetail: typeof getTweetDetail;
  getXUserInfo: typeof getXUserInfo;
  getXUserTweets: typeof getXUserTweets;
  getXSearchTimeline: typeof getXSearchTimeline;
  followXUser: typeof followXUser;
  unfollowXUser: typeof unfollowXUser;
  translateXPost: typeof translateXPost;
  createXTweet: typeof createXTweet;
  repostXTweet: typeof repostXTweet;
  uploadXMedia: typeof uploadXMedia;
  favoriteXTweet: typeof favoriteXTweet;
  unfavoriteXTweet: typeof unfavoriteXTweet;
  getXFollowing: typeof getXFollowing;
}

const DEFAULT_X_API: XApiClient = {
  getHomeTimeline,
  getHomeTimelineRefresh,
  getHomeTimelineNext,
  getHomeLatestTimeline,
  getHomeLatestTimelineNext,
  getTweetDetail,
  getXUserInfo,
  getXUserTweets,
  getXSearchTimeline,
  followXUser,
  unfollowXUser,
  translateXPost,
  createXTweet,
  repostXTweet,
  uploadXMedia,
  favoriteXTweet,
  unfavoriteXTweet,
  getXFollowing,
};

export interface XServiceDeps {
  getRawCredential: () => { cookie: string; authorization: string } | null;
  postMessage: (message: WebviewMessage) => void;
  notify: (text: string, level?: "info" | "error") => void;
  onAuthRequired: (reason?: string) => void;
  downloadImage: (options: { url: string; fileName?: string }) => Promise<void>;
  beforeRequest?: () => Promise<void>;
  api?: Partial<XApiClient>;
}

export function buildXCredentialFromRaw(
  raw: { cookie: string; authorization: string } | null,
): XCredential | null {
  if (!raw?.cookie || !raw?.authorization) return null;
  if (!validateXCredential(raw.cookie, raw.authorization).ok) return null;
  const csrfToken = extractCt0FromCookie(raw.cookie);
  if (!csrfToken) return null;
  return {
    cookie: raw.cookie.trim(),
    authorization: raw.authorization.trim(),
    csrfToken,
  };
}

function stripRawTimelinePayload(parsed: ReturnType<typeof parseXTimelineToXAJAX>) {
  // 仅返回渲染层需要的最小字段，不把整包原始 GraphQL 响应透传给页面
  return {
    ok: parsed.ok,
    since_id: parsed.since_id,
    max_id: parsed.max_id,
    total_number: parsed.total_number,
    statuses: parsed.statuses,
    since_id_str: parsed.since_id_str,
    max_id_str: parsed.max_id_str,
  };
}

export class XDesktopService {
  private readonly api: XApiClient;
  private currentCursor = "";
  private sessionEpoch = 0;

  constructor(private readonly deps: XServiceDeps) {
    this.api = { ...DEFAULT_X_API, ...(deps.api || {}) };
  }

  public notifyCredentialChanged() {
    this.sessionEpoch += 1;
    this.currentCursor = "";
    this.deps.postMessage({ command: "X_SESSION_CHANGED" });
  }

  private postReply(epoch: number, message: WebviewMessage) {
    if (epoch !== this.sessionEpoch) {
      this.deps.postMessage({
        command: message.command,
        payload: { ok: 0, msg: "账号已切换，请刷新" },
        uuid: message.uuid,
      });
      return;
    }
    this.deps.postMessage(message);
  }

  private handleUnauthorized(epoch: number, code: number, message?: string) {
    // 切号后旧请求的报错与鉴权提醒必须同时丢弃，避免污染新账号状态
    if (epoch !== this.sessionEpoch) return;
    if (code === 401 || code === 403) {
      this.deps.onAuthRequired("X 登录凭据已失效，请重新登录");
    } else if (message) {
      this.deps.notify(`X 请求失败：${sanitizeErrorMessage(message)}`, "error");
    }
  }

  public async handleMessage(message: WebviewMessage) {
    const { command = "", payload, uuid } = message;
    const epoch = this.sessionEpoch;

    if (command === "X_DOWNLOAD_IMAGE") {
      const { url, fileName } = (payload || {}) as { url?: string; fileName?: string };
      try {
        await this.deps.downloadImage({ url: String(url || ""), fileName });
      } catch (error) {
        if (epoch === this.sessionEpoch) {
          this.deps.notify(sanitizeErrorMessage(error, "图片下载失败"), "error");
        }
      }
      return;
    }

    const credential = buildXCredentialFromRaw(this.deps.getRawCredential());
    if (!credential) {
      if (epoch === this.sessionEpoch) {
        this.deps.onAuthRequired("请先登录 X 账号");
      }
      this.postReply(epoch, {
        command: this.replyCommandFor(command),
        payload: { ok: 0, msg: "请先在账号设置中登录 X" },
        uuid,
      });
      return;
    }

    try {
      if (this.deps.beforeRequest) {
        await this.deps.beforeRequest();
      }
      switch (command) {
        case "GETDATA": {
          let activeTab = "hot";
          let isNextPage = false;
          let isRefresh = false;
          let seenTweetIds: string[] = [];

          if (typeof payload === "object" && payload !== null) {
            isNextPage = !!payload.max_id;
            isRefresh = !!payload.refresh;
            seenTweetIds = Array.isArray(payload.seenTweetIds)
              ? payload.seenTweetIds.map((id: unknown) => String(id)).filter(Boolean)
              : [];
            if (isNextPage) {
              this.currentCursor = String(payload.max_id);
            }
            if (payload.group_id) activeTab = payload.group_id;
          } else if (typeof payload === "string") {
            if (payload.includes("max_id=")) {
              const match = payload.match(/max_id=([^&]*)/);
              if (match?.[1]) {
                isNextPage = true;
                this.currentCursor = match[1];
              }
              if (payload.startsWith("latest")) activeTab = "latest";
            } else {
              activeTab = payload;
            }
          }

          let res;
          if (activeTab === "latest") {
            if (isNextPage && this.currentCursor) {
              res = await this.api.getHomeLatestTimelineNext(
                { cursor: this.currentCursor, seenTweetIds },
                credential,
              );
            } else if (isRefresh) {
              res = await this.api.getHomeLatestTimelineNext(
                { count: 20, seenTweetIds },
                credential,
              );
            } else {
              res = await this.api.getHomeLatestTimeline(credential, 20);
            }
          } else if (isNextPage && this.currentCursor) {
            res = await this.api.getHomeTimelineNext(
              { cursor: this.currentCursor, seenTweetIds },
              credential,
            );
          } else if (isRefresh) {
            res = await this.api.getHomeTimelineRefresh(credential, 20, seenTweetIds);
          } else {
            res = await this.api.getHomeTimeline(credential, 20);
          }

          if (res.code !== 0) {
            this.handleUnauthorized(epoch, res.code, res.message);
          }

          const mappedData =
            res.code === 0
              ? stripRawTimelinePayload(parseXTimelineToXAJAX(res.data))
              : { ok: 0, msg: sanitizeErrorMessage(res.message, "获取 X 时间线失败") };

          if (activeTab === "latest" && "statuses" in mappedData) {
            mappedData.statuses.forEach(item => {
              if (item.user) item.user.following = true;
            });
          }

          this.postReply(epoch, {
            command: "SENDDATA",
            payload: mappedData,
            uuid,
          });
          break;
        }

        case "GET_MY_USER_INFO": {
          const userId = extractTwidFromCookie(credential.cookie);
          if (!userId) {
            this.postReply(epoch, {
              command: "SENDUSERBYNAME",
              payload: { ok: 0, msg: "未在 Cookie 中找到有效的用户标识，请重新登录" },
              uuid,
            });
            break;
          }

          const res = await this.api.getXUserTweets({ userId }, credential);
          let mappedData: any = { ok: 0, msg: "获取个人资料失败" };

          if (res.code === 0 && res.data) {
            const candidateUser = res.data.user?.result;
            // 主分支必须具备且匹配本人 rest_id，缺失编号一律走降级逻辑
            let finalUser =
              candidateUser?.legacy &&
              candidateUser.rest_id &&
              String(candidateUser.rest_id) === String(userId)
                ? candidateUser
                : null;
            if (!finalUser) {
              const instructions =
                res.data.user?.result?.timeline?.timeline?.instructions || [];
              const addEntriesInst = instructions.find(
                (i: any) => i.type === "TimelineAddEntries",
              );
              const tweetEntries = (addEntriesInst?.entries || []).filter((e: any) =>
                e.entryId?.startsWith("tweet-"),
              );
              for (const entry of tweetEntries) {
                const u =
                  entry?.content?.itemContent?.tweet_results?.result?.core
                    ?.user_results?.result;
                if (u?.legacy && String(u.rest_id) === String(userId)) {
                  finalUser = u;
                  break;
                }
              }
            }

            const legacy = finalUser?.legacy;
            if (finalUser && legacy) {
              const avatarUrl =
                finalUser.avatar?.image_url ||
                finalUser.avatar_url_https ||
                legacy.profile_image_url_https ||
                "";
              const name = legacy.name || finalUser.core?.name || "";
              const screenNameRaw = legacy.screen_name || finalUser.core?.screen_name || "";
              mappedData = {
                ok: 1,
                data: {
                  id: finalUser.rest_id || userId,
                  name,
                  screen_name_raw: screenNameRaw,
                  screen_name: name ? `${name} (@${screenNameRaw})` : screenNameRaw,
                  avatar_hd: avatarUrl?.replace(/_normal/, "_400x400"),
                  followers_count_str: String(legacy.followers_count || 0),
                  friends_count_str: String(legacy.friends_count || 0),
                  descText: legacy.description || finalUser.profile_bio?.description || "",
                  location: legacy.location?.location || legacy.location || "",
                  isOwner: true,
                },
              };
            } else {
              mappedData = {
                ok: 1,
                data: { id: userId, name: "我的个人页面", isOwner: true },
              };
            }
          } else if (res.code !== 0) {
            this.handleUnauthorized(epoch, res.code, res.message);
          }

          this.postReply(epoch, {
            command: "SENDUSERBYNAME",
            payload: mappedData,
            uuid,
          });
          break;
        }

        case "GET_TRANSLATION": {
          const { id } = payload || {};
          const res = await this.api.translateXPost(String(id || ""), credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SEND_TRANSLATION",
            payload:
              res.code === 0
                ? { ok: 1, data: res.data }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "翻译失败") },
            uuid,
          });
          break;
        }

        case "GETCOMMENT": {
          const tweetId = String(typeof payload === "object" ? payload?.id : payload);
          const res = await this.api.getTweetDetail(tweetId, credential);
          if (res.code !== 0) {
            this.handleUnauthorized(epoch, res.code);
            this.postReply(epoch, {
              command: "SENDCOMMENT",
              payload: { ok: 0, msg: sanitizeErrorMessage(res.message, "加载评论失败") },
              uuid,
            });
            break;
          }

          const xData = parseXTimelineToXAJAX(res.data);
          const comments = xData.statuses
            .filter(s => String(s.id) !== tweetId && String(s.mblogid) !== tweetId)
            .map(s => ({
              ...s,
              like_counts: s.attitudes_count,
              comments: [],
            }));

          this.postReply(epoch, {
            command: "SENDCOMMENT",
            payload: { ok: 1, payload, data: comments },
            uuid,
          });
          break;
        }

        case "GETUSERBLOG": {
          let uid = "";
          let cursor = "";
          if (typeof payload === "object" && payload !== null) {
            uid = String(payload.uid || payload.userId || "");
            cursor = String(payload.cursor || "");
          } else if (typeof payload === "string") {
            try {
              const parsed = JSON.parse(payload);
              uid = String(parsed.uid || parsed.userId || "");
              cursor = String(parsed.cursor || "");
            } catch {
              uid = payload;
            }
          }

          if (!uid) {
            this.postReply(epoch, {
              command: "SENDUSERBLOG",
              payload: { ok: 0, msg: "未提供用户 ID" },
              uuid,
            });
            break;
          }

          const res = await this.api.getXUserTweets(
            { userId: uid, cursor: cursor || undefined },
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDUSERBLOG",
            payload:
              res.code === 0
                ? stripRawTimelinePayload(parseXTimelineToXAJAX(res.data))
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "获取推文失败") },
            uuid,
          });
          break;
        }

        case "GETLONGTEXT": {
          const tweetId = String(payload);
          const res = await this.api.getTweetDetail(tweetId, credential);
          let mappedData: any = { ok: 0, msg: "加载详情失败" };
          if (res.code === 0) {
            const xAJAX = parseXTimelineToXAJAX(res.data);
            const targetTweet = xAJAX.statuses.find(
              s => String(s.id) === tweetId || String(s.mblogid) === tweetId,
            );
            if (targetTweet) {
              mappedData = {
                ok: 1,
                data: {
                  ...targetTweet,
                  longTextContent:
                    targetTweet.longTextContent ||
                    targetTweet.text_raw ||
                    targetTweet.text,
                },
              };
            }
          } else {
            this.handleUnauthorized(epoch, res.code);
          }
          this.postReply(epoch, {
            command: "SENDLONGTEXT",
            payload: mappedData,
            uuid,
          });
          break;
        }

        case "GETUSERBYNAME": {
          const screenName = String(payload).replace(/^@/, "");
          const res = await this.api.getXUserInfo(screenName, credential);
          let mappedData: any = { ok: 0, msg: "获取用户信息失败" };
          if (res.code === 0 && res.data?.user?.result) {
            const userResult = res.data.user.result;
            const userLegacy = userResult.legacy;
            const userCore = userResult.core;
            const name = userLegacy?.name || userCore?.name || userResult.name;
            const sName =
              userLegacy?.screen_name ||
              userCore?.screen_name ||
              userResult.screen_name;
            const avatarUrl =
              userLegacy?.profile_image_url_https || userResult.avatar?.image_url;
            const following =
              userLegacy?.following ??
              userResult.relationship_perspectives?.following ??
              userCore?.relationship_perspectives?.following ??
              false;
            const followersCount = userLegacy?.followers_count;
            const friendsCount = userLegacy?.friends_count;

            mappedData = {
              ok: 1,
              data: {
                id: userResult.rest_id,
                name,
                screen_name_raw: sName,
                screen_name:
                  name && sName && name !== sName
                    ? `${name} (@${sName})`
                    : name || sName || "Unknown",
                avatar_hd: avatarUrl?.replace("_normal", ""),
                followers_count: followersCount || 0,
                followers_count_str:
                  typeof followersCount === "number" ? String(followersCount) : undefined,
                friends_count_str:
                  typeof friendsCount === "number" ? String(friendsCount) : undefined,
                descText: userLegacy?.description,
                location: userLegacy?.location,
                following,
              },
            };
          } else if (res.code !== 0) {
            this.handleUnauthorized(epoch, res.code);
          }
          this.postReply(epoch, {
            command: "SENDUSERBYNAME",
            payload: mappedData,
            uuid,
          });
          break;
        }

        case "GETSEARCH": {
          let params: any;
          if (typeof payload === "string") {
            try {
              const parsed = JSON.parse(payload);
              params =
                typeof parsed === "object" && parsed !== null
                  ? {
                      query: parsed.query,
                      cursor: parsed.cursor,
                      count: 20,
                      product: parsed.product || "Top",
                    }
                  : { query: payload, count: 20, product: "Top" };
            } catch {
              params = { query: payload, count: 20, product: "Top" };
            }
          } else if (payload && typeof payload === "object") {
            params = {
              query: payload.query,
              cursor: payload.cursor,
              count: 20,
              product: payload.product || "Top",
            };
          }

          if (!params?.query) {
            this.postReply(epoch, {
              command: "SENDSEARCH",
              payload: { ok: 0, msg: "搜索词无效" },
              uuid,
            });
            break;
          }

          const res = await this.api.getXSearchTimeline(params, credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDSEARCH",
            payload:
              res.code === 0
                ? stripRawTimelinePayload(parseXTimelineToXAJAX(res.data))
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "搜索失败") },
            uuid,
          });
          break;
        }

        case "GETFOLLOW": {
          const res = await this.api.followXUser(String(payload), credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDFOLLOW",
            payload:
              res.code === 0
                ? { ok: 1 }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "关注失败") },
            uuid,
          });
          break;
        }

        case "GETCANCELFOLLOW": {
          const res = await this.api.unfollowXUser(String(payload), credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDCANCELFOLLOW",
            payload:
              res.code === 0
                ? { ok: 1 }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "取关失败") },
            uuid,
          });
          break;
        }

        case "GETSETLIKE": {
          const res = await this.api.favoriteXTweet(String(payload), credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDSETLIKE",
            payload:
              res.code === 0
                ? { ok: 1 }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "点赞失败") },
            uuid,
          });
          break;
        }

        case "GETCANCELLIKE": {
          const res = await this.api.unfavoriteXTweet(String(payload), credential);
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDCANCELLIKE",
            payload:
              res.code === 0
                ? { ok: 1 }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "取消点赞失败") },
            uuid,
          });
          break;
        }

        case "GETCREATECOMMENTS": {
          const { id, comment } = payload || {};
          const res = await this.api.createXTweet(
            comment,
            { replyToId: String(id) },
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDCREATECOMMENTS",
            payload:
              res.code === 0
                ? { ok: 1, data: res.data }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "评论失败") },
            uuid,
          });
          break;
        }

        case "GETCREATEREPOST": {
          const { id, comment, screen_name } = payload || {};
          const res = await this.api.repostXTweet(
            comment,
            String(id),
            screen_name,
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDCREATEREPOST",
            payload:
              res.code === 0
                ? { ok: 1 }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "转发失败") },
            uuid,
          });
          break;
        }

        case "GETFOLLOWING": {
          let userId = "";
          let cursor = "";
          if (typeof payload === "object" && payload !== null) {
            userId = String(payload.userId || "");
            cursor = String(payload.cursor || "");
          } else if (typeof payload === "string") {
            try {
              const parsed = JSON.parse(payload);
              userId = String(parsed.userId || "");
              cursor = String(parsed.cursor || "");
            } catch {
              userId = payload;
            }
          }

          if (!userId) {
            this.postReply(epoch, {
              command: "SENDFOLLOWING",
              payload: { ok: 0, msg: "未提供用户 ID" },
              uuid,
            });
            break;
          }

          const res = await this.api.getXFollowing(
            userId,
            20,
            cursor || undefined,
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDFOLLOWING",
            payload:
              res.code === 0
                ? { ok: 1, data: res.data }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "获取关注列表失败") },
            uuid,
          });
          break;
        }

        case "GETUPLOADIMGURL": {
          // JSON.parse 之前先校验原始字符串体积上限，防止超大载荷解析耗尽内存
          if (typeof payload === "string" && payload.length > 22 * 1024 * 1024) {
            this.postReply(epoch, {
              command: "SENDUPLOADIMGURL",
              payload: { ok: 0, msg: "图片类型或体积不符合要求" },
              uuid,
            });
            break;
          }
          const data = typeof payload === "string" ? JSON.parse(payload) : payload;
          const base64Data = String(data?.base64 || "").replace(
            /^data:image\/\w+;base64,/,
            "",
          );
          if (!base64Data || base64Data.length > 22 * 1024 * 1024) {
            this.postReply(epoch, {
              command: "SENDUPLOADIMGURL",
              payload: { ok: 0, msg: "图片类型或体积不符合要求" },
              uuid,
            });
            break;
          }
          const buffer = Buffer.from(base64Data, "base64");
          const detectedType = detectImageType(buffer);
          const maxBytes =
            detectedType === "image/gif" ? 15 * 1024 * 1024 : 5 * 1024 * 1024;
          if (!detectedType || buffer.length === 0 || buffer.length > maxBytes) {
            this.postReply(epoch, {
              command: "SENDUPLOADIMGURL",
              payload: { ok: 0, msg: "图片类型或体积不符合要求" },
              uuid,
            });
            break;
          }
          const res = await this.api.uploadXMedia(
            { buffer, type: detectedType, size: buffer.length },
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          const mediaId = res.data?.media_id_string;
          this.postReply(epoch, {
            command: "SENDUPLOADIMGURL",
            payload:
              res.code === 0 && mediaId
                ? { ok: 1, data: { pic_id: mediaId } }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "上传失败") },
            uuid,
          });
          break;
        }

        case "GETNEWBLOGRESULT": {
          const data = typeof payload === "string" ? JSON.parse(payload) : payload;
          let mediaIds: string[] = [];
          if (data?.pic_id) {
            try {
              const pics = JSON.parse(data.pic_id);
              if (Array.isArray(pics)) {
                mediaIds = pics.map((p: any) => p.pid).filter(Boolean);
                if (pics.length > 0 && mediaIds.length !== pics.length) {
                  this.postReply(epoch, {
                    command: "SENDNEWBLOGRESULT",
                    payload: { ok: 0, msg: "仍有图片未上传完成" },
                    uuid,
                  });
                  break;
                }
              }
            } catch {
              this.postReply(epoch, {
                command: "SENDNEWBLOGRESULT",
                payload: { ok: 0, msg: "图片信息无效" },
                uuid,
              });
              break;
            }
          }

          const res = await this.api.createXTweet(
            data?.content || data?.status,
            { mediaIds: mediaIds.length > 0 ? mediaIds : data?.media_ids },
            credential,
          );
          if (res.code !== 0) this.handleUnauthorized(epoch, res.code);
          this.postReply(epoch, {
            command: "SENDNEWBLOGRESULT",
            payload:
              res.code === 0
                ? { ok: 1, data: res.data }
                : { ok: 0, msg: sanitizeErrorMessage(res.message, "发帖失败") },
            uuid,
          });
          break;
        }

        default: {
          this.postReply(epoch, {
            payload: { ok: 0, msg: `X 模块暂不支持 ${command} 操作` },
            uuid,
          });
          break;
        }
      }
    } catch (error: unknown) {
      if (epoch !== this.sessionEpoch) return;
      const safeMsg = sanitizeErrorMessage(error, "X 请求发生错误");
      this.postReply(epoch, {
        command: this.replyCommandFor(command),
        payload: { ok: 0, msg: safeMsg },
        uuid,
      });
    }
  }

  private replyCommandFor(command: string): string | undefined {
    const map: Record<string, string> = {
      GETDATA: "SENDDATA",
      GET_MY_USER_INFO: "SENDUSERBYNAME",
      GET_TRANSLATION: "SEND_TRANSLATION",
      GETCOMMENT: "SENDCOMMENT",
      GETUSERBLOG: "SENDUSERBLOG",
      GETLONGTEXT: "SENDLONGTEXT",
      GETUSERBYNAME: "SENDUSERBYNAME",
      GETSEARCH: "SENDSEARCH",
      GETFOLLOW: "SENDFOLLOW",
      GETCANCELFOLLOW: "SENDCANCELFOLLOW",
      GETSETLIKE: "SENDSETLIKE",
      GETCANCELLIKE: "SENDCANCELLIKE",
      GETCREATECOMMENTS: "SENDCREATECOMMENTS",
      GETCREATEREPOST: "SENDCREATEREPOST",
      GETFOLLOWING: "SENDFOLLOWING",
      GETUPLOADIMGURL: "SENDUPLOADIMGURL",
      GETNEWBLOGRESULT: "SENDNEWBLOGRESULT",
    };
    return map[command];
  }
}
