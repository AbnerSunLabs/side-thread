import { WeReadClient } from "../../../src/api/weread/client";
import { web_shelf_sync } from "../../../src/api/weread/api/shelf";
import {
  web_book_chapter_e,
  web_book_chapterInfos,
  web_book_getProgress,
  web_book_read_init,
  web_book_read,
  web_book_addBookmark,
  web_book_removeBookmark,
  web_book_bookmarklist,
  web_book_underlines,
  web_book_readReviews,
} from "../../../src/api/weread/api/book";
import {
  web_review_add_thought,
  web_review_like,
  web_review_list_mine_notes,
} from "../../../src/api/weread/api/review";
import { isWeReadAuthFailure } from "../../../src/api/weread/auth";
import { WereadLogFn, WereadReadReporter } from "../../../src/api/weread/readSession";
import {
  assertAddUnderlinePayload,
  assertRemoveUnderlinePayload,
  mergeUnderlineRanges,
  ownBookmarkMarksForChapter,
  ownThoughtRangesForChapter,
} from "../../../src/core/wereadBookmarks";
import {
  assertAddThoughtPayload,
  assertLikeThoughtPayload,
  mergeRangeThoughts,
  ownThoughtsMatchingRange,
  parseHotThoughts,
  parseThoughtRequestId,
} from "../../../src/core/wereadThoughts";

export interface WebviewMessage {
  command?: string;
  payload?: any;
  uuid?: string;
}

export interface WereadServiceDeps {
  getCookie: () => string;
  setCookie: (cookie: string) => void | Promise<void>;
  postMessage: (message: WebviewMessage) => void;
  notify: (text: string, level?: "info" | "error") => void;
  onAuthRequired: (reason?: string) => void;
  client?: WeReadClient;
}

function parseChapterIdx(value: unknown): number | undefined {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || value.trim() === "")
  ) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

export function sanitizeErrorMessage(error: unknown, fallback = "请求失败"): string {
  const raw = error instanceof Error ? error.message : String(error || fallback);
  // 防止报错信息里意外混入 Cookie 或 Token
  return raw
    .replace(/(wr_skey|wr_rt|auth_token|ct0|authorization)=[^;\s]+/gi, "$1=***")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***");
}

export class WereadDesktopService {
  private readonly client: WeReadClient;
  private readonly readReporter: WereadReadReporter;
  private sessionEpoch = 0;

  private readonly log: WereadLogFn = (level, message, data) => {
    const safeDetail =
      data instanceof Error
        ? sanitizeErrorMessage(data)
        : data !== undefined && typeof data === "object"
          ? JSON.stringify(data)
          : data !== undefined
            ? sanitizeErrorMessage(data)
            : "";
    const line = safeDetail ? `[Weread] ${message} ${safeDetail}` : `[Weread] ${message}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.info(line);
  };

  constructor(private readonly deps: WereadServiceDeps) {
    this.client =
      deps.client ??
      new WeReadClient({ cookie: deps.getCookie() }, async (newCookie) => {
        await deps.setCookie(newCookie);
      });

    this.readReporter = new WereadReadReporter({
      log: this.log,
      init: async (bookId, chapterUid, chapterIdx, format) => {
        const now = Math.floor(Date.now() / 1000);
        const pc = now - 10;
        const ps = pc - Math.floor(Math.random() * 5) - 5;
        return this.client.execute(
          web_book_read_init,
          bookId,
          chapterUid,
          chapterIdx,
          0,
          0,
          pc,
          ps,
          format,
        );
      },
      report: async ({ bookId, chapterUid, chapterIdx, format, readerToken, rt }) => {
        const now = Math.floor(Date.now() / 1000);
        const pc = now - 10;
        const ps = pc - Math.floor(Math.random() * 5) - 5;
        return this.client.execute(
          web_book_read,
          bookId,
          chapterUid,
          chapterIdx,
          0,
          0,
          pc,
          ps,
          format,
          readerToken,
          rt,
        );
      },
    });
  }

  public syncCookie(cookie: string) {
    this.sessionEpoch += 1;
    void this.readReporter.stop();
    this.client.setCookie(cookie);
  }

  public setVisible(visible: boolean) {
    if (visible) {
      this.readReporter.resume();
    } else {
      void this.readReporter.pause();
    }
  }

  public async dispose() {
    await this.readReporter.stop();
  }

  private postIfCurrent(epoch: number, message: WebviewMessage) {
    if (epoch !== this.sessionEpoch) return;
    this.deps.postMessage(message);
  }

  public async handleMessage(message: WebviewMessage) {
    const { command = "", payload } = message;
    const epoch = this.sessionEpoch;
    const cookie = this.deps.getCookie();
    this.client.setCookie(cookie);

    if (!cookie && command.startsWith("WEREAD_") && command !== "WEREAD_OPEN_BOOK" && !command.startsWith("WEREAD_READ_")) {
      this.deps.onAuthRequired("请先登录微信读书账号");
      this.postIfCurrent(epoch, {
        command: "WEREAD_ERROR",
        payload: {
          message: "请先在左上角或账号设置中登录微信读书",
          command,
          requestId: parseThoughtRequestId(payload),
        },
      });
      return;
    }

    try {
      switch (command) {
        case "WEREAD_GET_SHELF": {
          const result = await this.client.execute(web_shelf_sync, {});
          this.postIfCurrent(epoch, {
            command: "WEREAD_SHELF_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_OPEN_BOOK": {
          if (payload?.title) {
            this.deps.notify(`正在打开：${String(payload.title)}`);
          }
          break;
        }

        case "WEREAD_GET_CHAPTER": {
          const { bookId, chapterUid } = payload || {};
          const result = await this.client.execute(web_book_chapter_e, bookId, chapterUid);
          this.postIfCurrent(epoch, {
            command: "WEREAD_CHAPTER_DATA",
            payload: { ...result, bookId, chapterUid },
          });
          break;
        }

        case "WEREAD_GET_CATALOG": {
          const { bookId } = payload || {};
          const result = await this.client.execute(web_book_chapterInfos, [bookId]);
          this.postIfCurrent(epoch, {
            command: "WEREAD_CATALOG_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_PROGRESS": {
          const { bookId } = payload || {};
          const result = await this.client.execute(web_book_getProgress, bookId);
          this.postIfCurrent(epoch, {
            command: "WEREAD_PROGRESS_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_UNDERLINES": {
          const { bookId, chapterUid } = payload || {};
          const [result, ownBookmarks, ownThoughts] = await Promise.all([
            this.client.execute(web_book_underlines, bookId, chapterUid),
            this.client
              .execute(web_book_bookmarklist, bookId)
              .then(bookmarks => ownBookmarkMarksForChapter(bookmarks, chapterUid))
              .catch(error => {
                this.log("warn", "拉取我的划线失败，仅展示热门划线", error);
                return [];
              }),
            this.client
              .execute(web_review_list_mine_notes, bookId)
              .then(reviews => ownThoughtRangesForChapter(reviews, chapterUid))
              .catch(error => {
                this.log("warn", "拉取我的想法失败，划线可能不全", error);
                return [] as string[];
              }),
          ]);
          const hot = Array.isArray(result?.underlines) ? result.underlines : [];
          const merged = mergeUnderlineRanges(hot, ownThoughts, ownBookmarks);
          this.postIfCurrent(epoch, {
            command: "WEREAD_UNDERLINES_DATA",
            payload: {
              ...result,
              underlines: merged,
              chapterUid,
            },
          });
          break;
        }

        case "WEREAD_GET_BEST_THOUGHTS": {
          const { bookId, chapterUid, range, ranges } = payload || {};
          const reviewRanges = Array.isArray(ranges) && ranges.length > 0 ? ranges : range;
          const [result, mine] = await Promise.all([
            this.client.execute(web_book_readReviews, bookId, chapterUid, reviewRanges),
            this.client.execute(web_review_list_mine_notes, bookId).catch(error => {
              this.log("warn", "拉取我的想法失败，仅展示热门想法", error);
              return null;
            }),
          ]);
          const own = ownThoughtsMatchingRange(mine, chapterUid, range);
          const hot = parseHotThoughts(result);
          const thoughts = mergeRangeThoughts(own, hot);
          this.postIfCurrent(epoch, {
            command: "WEREAD_BEST_THOUGHTS_DATA",
            payload: { ...result, thoughts, chapterUid, range },
          });
          break;
        }

        case "WEREAD_LIKE_THOUGHT": {
          const { reviewId, isLike } = assertLikeThoughtPayload(payload);
          await this.client.execute(web_review_like, reviewId, isLike);
          this.postIfCurrent(epoch, {
            command: "WEREAD_LIKE_THOUGHT_RESULT",
            payload: { reviewId, isLike },
          });
          break;
        }

        case "WEREAD_ADD_THOUGHT": {
          const input = assertAddThoughtPayload(payload);
          const requestId = parseThoughtRequestId(payload);
          const result = await this.client.execute(web_review_add_thought, input);
          this.postIfCurrent(epoch, {
            command: "WEREAD_ADD_THOUGHT_RESULT",
            payload:
              result && typeof result === "object"
                ? { ...result, requestId }
                : { requestId },
          });
          break;
        }

        case "WEREAD_ADD_UNDERLINE": {
          const input = assertAddUnderlinePayload(payload);
          const requestId = parseThoughtRequestId(payload);
          const result = await this.client.execute(web_book_addBookmark, input);
          this.postIfCurrent(epoch, {
            command: "WEREAD_ADD_UNDERLINE_RESULT",
            payload:
              result && typeof result === "object"
                ? { ...result, requestId }
                : { requestId },
          });
          break;
        }

        case "WEREAD_REMOVE_UNDERLINE": {
          const { bookmarkId } = assertRemoveUnderlinePayload(payload);
          const requestId = parseThoughtRequestId(payload);
          const result = await this.client.execute(web_book_removeBookmark, bookmarkId);
          this.postIfCurrent(epoch, {
            command: "WEREAD_REMOVE_UNDERLINE_RESULT",
            payload:
              result && typeof result === "object"
                ? { ...result, bookmarkId, requestId }
                : { bookmarkId, requestId },
          });
          break;
        }

        case "WEREAD_READ_SESSION_START": {
          const { bookId, chapterUid, chapterIdx, format } = payload || {};
          const normalizedChapterIdx = parseChapterIdx(chapterIdx);
          if (!bookId || chapterUid == null || normalizedChapterIdx == null) {
            break;
          }
          await this.readReporter.start(bookId, chapterUid, format || "epub", normalizedChapterIdx);
          break;
        }

        case "WEREAD_READ_SESSION_SKIPPED": {
          this.log("warn", "webview 未启动阅读会话");
          break;
        }

        case "WEREAD_READ_SESSION_STOP": {
          await this.readReporter.stop();
          break;
        }

        case "WEREAD_READ_ACTIVITY": {
          this.readReporter.markActivity();
          break;
        }

        default:
          break;
      }
    } catch (error: unknown) {
      const safeMsg = sanitizeErrorMessage(error, "微信读书请求失败");
      this.log("error", `处理消息失败 (${command})`, safeMsg);
      if (isWeReadAuthFailure(error) || /登录|cookie|auth|skey|401/i.test(safeMsg)) {
        this.deps.onAuthRequired("微信读书登录已失效，请重新登录");
      }
      this.postIfCurrent(epoch, {
        command: "WEREAD_ERROR",
        payload: {
          message: safeMsg,
          command,
          requestId: parseThoughtRequestId(payload),
        },
      });
    }
  }
}
