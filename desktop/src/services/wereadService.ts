import {
  WeReadClient,
  WeReadSessionAbortedError,
} from "../../../src/api/weread/client";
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
import { sanitizeChapterCss, sanitizeChapterHtml } from "./chapterSanitizer";
import { ALLOWED_WEREAD_IMAGE_DOMAINS } from "../../../src/core/wereadSanitizer";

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
  clientFactory?: (options: {
    cookie: string;
    onCookieUpdate: (newCookie: string) => void | Promise<void>;
    isAborted: () => boolean;
  }) => WeReadClient;
  reporter?: {
    start: (bookId: string, chapterUid: number, format: string, chapterIdx?: number) => Promise<void>;
    pause: () => Promise<void>;
    resume: () => void;
    stop: () => Promise<void>;
    markActivity: () => void;
  };
}

interface PendingReadSession {
  epoch: number;
  bookId: string;
  chapterUid: number;
  chapterIdx: number;
  format: string;
  started: boolean;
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
  return raw
    .replace(/(wr_skey|wr_rt|auth_token|ct0|authorization)=[^;\s]+/gi, "$1=***")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=%-]+/gi, "Bearer ***")
    .replace(/(x-jike-access-token|x-jike-refresh-token|accessToken|refreshToken)[=:]\s*[^;\s,}"]+/gi, "$1=***")
    .replace(/\/(?:Users|home|private|var|tmp)\/[^\s'"]+/g, "<local-path>");
}

function safeLogSummary(data: unknown): string {
  if (data === undefined || data === null) return "";
  if (data instanceof Error) return data.name || "Error";
  if (typeof data !== "object") return "";
  const record = data as Record<string, unknown>;
  const allowedKeys = ["chapterUid", "chapterIdx", "rt", "reportedSeconds", "errCode"];
  const picked: string[] = [];
  for (const key of allowedKeys) {
    const val = record[key];
    if (typeof val === "number" || typeof val === "boolean") {
      picked.push(`${key}=${String(val)}`);
    }
  }
  return picked.join(" ");
}

export class WereadDesktopService {
  private client: WeReadClient;
  private readonly readReporter: NonNullable<WereadServiceDeps["reporter"]>;
  private sessionEpoch = 0;
  private visible = false;
  private readStartSeq = 0;
  private pendingSession: PendingReadSession | null = null;

  private readonly log: WereadLogFn = (level, message, data) => {
    const detail = safeLogSummary(data);
    const line = detail ? `[Weread] ${message} (${detail})` : `[Weread] ${message}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.info(line);
  };

  constructor(private readonly deps: WereadServiceDeps) {
    this.client = this.createClientForEpoch(this.sessionEpoch, deps.getCookie());

    this.readReporter =
      deps.reporter ??
      new WereadReadReporter({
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

  private createClientForEpoch(epoch: number, cookie: string): WeReadClient {
    const isAborted = () => epoch !== this.sessionEpoch;
    const onCookieUpdate = async (newCookie: string) => {
      if (isAborted()) return;
      await this.deps.setCookie(newCookie);
    };
    if (this.deps.clientFactory) {
      return this.deps.clientFactory({ cookie, onCookieUpdate, isAborted });
    }
    return new WeReadClient({ cookie }, onCookieUpdate, undefined, isAborted);
  }

  private async startReadSessionGuarded(session: PendingReadSession) {
    this.readStartSeq += 1;
    const mySeq = this.readStartSeq;
    session.started = true;
    try {
      await this.readReporter.start(
        session.bookId,
        session.chapterUid,
        session.format,
        session.chapterIdx,
      );
    } catch {
      // 仅在仍为当前序号时回退未启动标记
      if (mySeq === this.readStartSeq && this.pendingSession === session) {
        session.started = false;
      }
      return;
    }

    // 只有自己仍是最新一次 start 序号时才调整状态，避免旧 start 误停新会话
    if (mySeq !== this.readStartSeq) return;
    if (session.epoch !== this.sessionEpoch) {
      await this.readReporter.stop();
    } else if (!this.visible) {
      await this.readReporter.pause();
    }
  }

  public syncCookie(cookie: string) {
    this.sessionEpoch += 1;
    this.readStartSeq += 1;
    this.pendingSession = null;
    void this.readReporter.stop();
    this.client = this.createClientForEpoch(this.sessionEpoch, cookie);
  }

  public setVisible(visible: boolean) {
    this.visible = visible;
    if (visible) {
      if (
        this.pendingSession &&
        !this.pendingSession.started &&
        this.pendingSession.epoch === this.sessionEpoch &&
        this.deps.getCookie()
      ) {
        void this.startReadSessionGuarded(this.pendingSession);
        return;
      }
      this.readReporter.resume();
    } else {
      void this.readReporter.pause();
    }
  }

  public async stopSession() {
    this.readStartSeq += 1;
    this.pendingSession = null;
    await this.readReporter.stop();
  }

  public async dispose() {
    this.visible = false;
    this.readStartSeq += 1;
    this.pendingSession = null;
    await this.readReporter.stop();
  }

  private postIfCurrent(epoch: number, message: WebviewMessage) {
    if (epoch !== this.sessionEpoch) return;
    this.deps.postMessage(message);
  }

  public async handleMessage(message: WebviewMessage) {
    const { command = "", payload } = message;
    const epoch = this.sessionEpoch;
    const client = this.client;
    const cookie = this.deps.getCookie();

    if (
      !cookie &&
      command.startsWith("WEREAD_") &&
      command !== "WEREAD_OPEN_BOOK" &&
      !command.startsWith("WEREAD_READ_")
    ) {
      if (epoch === this.sessionEpoch) {
        this.deps.onAuthRequired("请先登录微信读书账号");
      }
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
          const result = await client.execute(web_shelf_sync, {});
          // 将微信读书官方旧版 http:// 封面地址安全升级为 https://，避免被严格 HTTPS CSP 拦截
          const normalized =
            result && typeof result === "object" && Array.isArray(result.books)
              ? {
                  ...result,
                  books: result.books.map((book: any) => {
                    if (book && typeof book.cover === "string" && book.cover.startsWith("http://")) {
                      try {
                        const parsed = new URL(book.cover);
                        const host = parsed.hostname.toLowerCase();
                        const trusted = ALLOWED_WEREAD_IMAGE_DOMAINS.some(
                          d => host === d || host.endsWith(`.${d}`),
                        );
                        if (trusted) {
                          parsed.protocol = "https:";
                          return { ...book, cover: parsed.toString() };
                        }
                      } catch {
                        // 忽略非法 URL
                      }
                    }
                    return book;
                  }),
                }
              : result;
          this.postIfCurrent(epoch, {
            command: "WEREAD_SHELF_DATA",
            payload: normalized,
          });
          break;
        }

        case "WEREAD_OPEN_BOOK": {
          if (payload?.title && epoch === this.sessionEpoch) {
            this.deps.notify(`正在打开：${String(payload.title)}`);
          }
          break;
        }

        case "WEREAD_GET_CHAPTER": {
          const { bookId, chapterUid } = payload || {};
          const result = await client.execute(web_book_chapter_e, bookId, chapterUid);
          // 主进程先清洗危险标签与 @ 规则/属性（不提前加容器前缀），由前端最终渲染时统一限定作用域一次
          const sanitizedResult =
            result && typeof result === "object"
              ? {
                  ...result,
                  html: typeof result.html === "string" ? sanitizeChapterHtml(result.html) : "",
                  style: typeof result.style === "string" ? sanitizeChapterCss(result.style, "") : "",
                }
              : result;
          this.postIfCurrent(epoch, {
            command: "WEREAD_CHAPTER_DATA",
            payload: { ...sanitizedResult, bookId, chapterUid },
          });
          break;
        }

        case "WEREAD_GET_CATALOG": {
          const { bookId } = payload || {};
          const result = await client.execute(web_book_chapterInfos, [bookId]);
          this.postIfCurrent(epoch, {
            command: "WEREAD_CATALOG_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_PROGRESS": {
          const { bookId } = payload || {};
          const result = await client.execute(web_book_getProgress, bookId);
          this.postIfCurrent(epoch, {
            command: "WEREAD_PROGRESS_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_UNDERLINES": {
          const { bookId, chapterUid } = payload || {};
          const [result, ownBookmarks, ownThoughts] = await Promise.all([
            client.execute(web_book_underlines, bookId, chapterUid),
            client
              .execute(web_book_bookmarklist, bookId)
              .then(bookmarks => ownBookmarkMarksForChapter(bookmarks, chapterUid))
              .catch(() => {
                this.log("warn", "拉取我的划线失败，仅展示热门划线");
                return [];
              }),
            client
              .execute(web_review_list_mine_notes, bookId)
              .then(reviews => ownThoughtRangesForChapter(reviews, chapterUid))
              .catch(() => {
                this.log("warn", "拉取我的想法失败，划线可能不全");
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
            client.execute(web_book_readReviews, bookId, chapterUid, reviewRanges),
            client.execute(web_review_list_mine_notes, bookId).catch(() => {
              this.log("warn", "拉取我的想法失败，仅展示热门想法");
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
          await client.execute(web_review_like, reviewId, isLike);
          this.postIfCurrent(epoch, {
            command: "WEREAD_LIKE_THOUGHT_RESULT",
            payload: { reviewId, isLike },
          });
          break;
        }

        case "WEREAD_ADD_THOUGHT": {
          const input = assertAddThoughtPayload(payload);
          const requestId = parseThoughtRequestId(payload);
          const result = await client.execute(web_review_add_thought, input);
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
          const result = await client.execute(web_book_addBookmark, input);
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
          const result = await client.execute(web_book_removeBookmark, bookmarkId);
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
          if (!cookie) break;
          const { bookId, chapterUid, chapterIdx, format } = payload || {};
          const normalizedChapterIdx = parseChapterIdx(chapterIdx);
          if (!bookId || chapterUid == null || normalizedChapterIdx == null) {
            break;
          }
          const session: PendingReadSession = {
            epoch,
            bookId: String(bookId),
            chapterUid: Number(chapterUid),
            chapterIdx: normalizedChapterIdx,
            format: format || "epub",
            started: false,
          };
          this.pendingSession = session;
          // 视图暂时隐藏时先暂存会话，恢复可见时自动启动，不丢首次计时
          if (!this.visible) break;
          await this.startReadSessionGuarded(session);
          break;
        }

        case "WEREAD_READ_SESSION_SKIPPED": {
          this.log("warn", "webview 未启动阅读会话");
          break;
        }

        case "WEREAD_READ_SESSION_STOP": {
          await this.stopSession();
          break;
        }

        case "WEREAD_READ_ACTIVITY": {
          if (this.visible && cookie) {
            this.readReporter.markActivity();
          }
          break;
        }

        default:
          break;
      }
    } catch (error: unknown) {
      if (error instanceof WeReadSessionAbortedError || epoch !== this.sessionEpoch) {
        return;
      }
      const errorKind = error instanceof Error ? error.name : "UnknownError";
      // 日志仅记录固定命令与错误类型，不输出上游原始报错正文
      this.log("error", `处理消息失败 (${command}:${errorKind})`);
      const safeMsg = sanitizeErrorMessage(error, "微信读书请求失败");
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
