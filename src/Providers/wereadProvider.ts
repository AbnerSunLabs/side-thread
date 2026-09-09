import { ExtensionContext, WebviewView, workspace, window } from "vscode";
import { BaseWebviewProvider, IncomingMessage } from "./baseWebviewProvider";
import { WeReadClient } from "../api/weread/client";
import { web_shelf_sync } from "../api/weread/api/shelf";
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
} from "../api/weread/api/book";
import {
  web_review_add_thought,
  web_review_like,
  web_review_list_mine_notes,
} from "../api/weread/api/review";
import { setConfigByKey } from "../core/config";
import {
  assertAddUnderlinePayload,
  assertRemoveUnderlinePayload,
  mergeUnderlineRanges,
  ownBookmarkMarksForChapter,
  ownThoughtRangesForChapter,
} from "../core/wereadBookmarks";
import {
  assertAddThoughtPayload,
  assertLikeThoughtPayload,
  mergeRangeThoughts,
  ownThoughtsMatchingRange,
  parseHotThoughts,
  parseThoughtRequestId,
} from "../core/wereadThoughts";
import { WereadLogFn, WereadReadReporter } from "../api/weread/readSession";

function stringifyWereadLogData(data: unknown): string {
  if (data === undefined) return "";
  if (data instanceof Error) {
    return ` ${data.message}`;
  }
  try {
    return ` ${JSON.stringify(data)}`;
  } catch {
    return ` ${String(data)}`;
  }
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

export class WereadProvider extends BaseWebviewProvider {
  private client: WeReadClient;
  private readReporter: WereadReadReporter;
  private webviewView: WebviewView | null = null;
  private readonly wereadLogChannel = window.createOutputChannel(
    "SideThread 微信读书",
  );

  private wereadLog: WereadLogFn = (level, message, data) => {
    this.wereadLogChannel.appendLine(
      `${new Date().toISOString()} [${level}] [Weread] ${message}${stringifyWereadLogData(data)}`,
    );
    const safeData = data instanceof Error ? data.message : data;
    const args =
      safeData === undefined
        ? [`[Weread] ${message}`]
        : [`[Weread] ${message}`, safeData];
    if (level === "error") console.error(...args);
    else if (level === "warn") console.warn(...args);
    else console.info(...args);
  };

  constructor(context: ExtensionContext) {
    super(context, {
      distPath: "weread/dist",
      devPort: 5183,
      title: "微信读书",
      scrollKey: "wereadScrollPosition",
      restoreCommand: "WEREAD_RESTORE_SCROLL_POSITION",
      saveCommand: "WEREAD_SAVE_SCROLL_POSITION",
    });

    const cookie =
      workspace.getConfiguration("sidethread").get<string>("wereadCookie") || "";

    this.client = new WeReadClient({ cookie }, async (newCookie) => {
      await setConfigByKey("wereadCookie", newCookie);
    });

    context.subscriptions.push(this.wereadLogChannel);
    this.wereadLog("info", "微信读书 Provider 已初始化");

    this.readReporter = new WereadReadReporter({
      log: this.wereadLog,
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
      report: async ({
        bookId,
        chapterUid,
        chapterIdx,
        format,
        readerToken,
        rt,
      }) => {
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

    context.subscriptions.push(
      workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration("sidethread.wereadCookie")) return;
        const configuredCookie =
          workspace.getConfiguration("sidethread").get<string>("wereadCookie") || "";
        this.client.setCookie(configuredCookie);
      }),
    );
  }

  public override resolveWebviewView(webviewView: WebviewView) {
    this.webviewView = webviewView;
    const resolved = super.resolveWebviewView(webviewView);
    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        this.readReporter.resume();
        return;
      }
      void this.readReporter.pause();
    });
    webviewView.onDidDispose(() => {
      void this.readReporter.stop();
      this.webviewView = null;
    });
    return resolved;
  }

  protected async handleCustomMessage(
    message: IncomingMessage,
    webviewView: WebviewView,
  ) {
    const { command, payload } = message;

    try {
      switch (command) {
        case "WEREAD_GET_SHELF": {
          const result = await this.client.execute(web_shelf_sync, {});
          webviewView.webview.postMessage({
            command: "WEREAD_SHELF_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_OPEN_BOOK": {
          const { title } = payload;
          window.showInformationMessage(`正在打开: ${title}`);
          break;
        }

        case "WEREAD_GET_CHAPTER": {
          const { bookId, chapterUid } = payload;
          const result = await this.client.execute(
            web_book_chapter_e,
            bookId,
            chapterUid,
          );

          webviewView.webview.postMessage({
            command: "WEREAD_CHAPTER_DATA",
            payload: { ...result, bookId, chapterUid },
          });
          break;
        }

        case "WEREAD_GET_CATALOG": {
          const { bookId } = payload;
          // 注意：chapterInfos 接收数组
          const result = await this.client.execute(web_book_chapterInfos, [
            bookId,
          ]);
          webviewView.webview.postMessage({
            command: "WEREAD_CATALOG_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_PROGRESS": {
          const { bookId } = payload;
          const result = await this.client.execute(
            web_book_getProgress,
            bookId,
          );
          webviewView.webview.postMessage({
            command: "WEREAD_PROGRESS_DATA",
            payload: result,
          });
          break;
        }

        case "WEREAD_GET_UNDERLINES": {
          const { bookId, chapterUid } = payload;
          // 官方阅读器的「我的划线」= 划线(bookmarklist) + 带 range 的我的想法
          const [result, ownBookmarks, ownThoughts] = await Promise.all([
            this.client.execute(web_book_underlines, bookId, chapterUid),
            this.client
              .execute(web_book_bookmarklist, bookId)
              .then(bookmarks =>
                ownBookmarkMarksForChapter(bookmarks, chapterUid),
              )
              .catch(error => {
                this.wereadLog("warn", "拉取我的划线失败，仅展示热门划线", error);
                return [];
              }),
            this.client
              .execute(web_review_list_mine_notes, bookId)
              .then(reviews => ownThoughtRangesForChapter(reviews, chapterUid))
              .catch(error => {
                this.wereadLog("warn", "拉取我的想法失败，划线可能不全", error);
                return [] as string[];
              }),
          ]);
          const hot = Array.isArray(result?.underlines)
            ? result.underlines
            : [];
          const merged = mergeUnderlineRanges(hot, ownThoughts, ownBookmarks);
          this.wereadLog("info", "章节划线已合并", {
            chapterUid,
            hot: hot.length,
            ownBookmarks: ownBookmarks.length,
            ownThoughts: ownThoughts.length,
            merged: merged.length,
          });
          webviewView.webview.postMessage({
            command: "WEREAD_UNDERLINES_DATA",
            // 带回请求时的 chapterUid，便于前端丢弃过期响应
            payload: {
              ...result,
              underlines: merged,
              chapterUid,
            },
          });
          break;
        }

        case "WEREAD_GET_BEST_THOUGHTS": {
          const { bookId, chapterUid, range, ranges } = payload;
          const reviewRanges = Array.isArray(ranges) && ranges.length > 0
            ? ranges
            : range;
          // 官方 handleClickRange：自己的想法先上，再拼热门 pageReviews
          const [result, mine] = await Promise.all([
            this.client.execute(
              web_book_readReviews,
              bookId,
              chapterUid,
              reviewRanges,
            ),
            this.client
              .execute(web_review_list_mine_notes, bookId)
              .catch(error => {
                this.wereadLog("warn", "拉取我的想法失败，仅展示热门想法", error);
                return null;
              }),
          ]);
          const own = ownThoughtsMatchingRange(mine, chapterUid, range);
          const hot = parseHotThoughts(result);
          const thoughts = mergeRangeThoughts(own, hot);
          this.wereadLog("info", "划线想法已合并", {
            chapterUid,
            range,
            reviewRanges: Array.isArray(reviewRanges)
              ? reviewRanges
              : [reviewRanges],
            own: own.length,
            hot: hot.length,
            merged: thoughts.length,
          });
          webviewView.webview.postMessage({
            command: "WEREAD_BEST_THOUGHTS_DATA",
            payload: { ...result, thoughts, chapterUid, range },
          });
          break;
        }

        case "WEREAD_LIKE_THOUGHT": {
          const { reviewId, isLike } = assertLikeThoughtPayload(payload);
          await this.client.execute(web_review_like, reviewId, isLike);
          webviewView.webview.postMessage({
            command: "WEREAD_LIKE_THOUGHT_RESULT",
            payload: { reviewId, isLike },
          });
          break;
        }

        case "WEREAD_ADD_THOUGHT": {
          const input = assertAddThoughtPayload(payload);
          const requestId = parseThoughtRequestId(payload);
          const result = await this.client.execute(
            web_review_add_thought,
            input,
          );
          webviewView.webview.postMessage({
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
          const result = await this.client.execute(
            web_book_addBookmark,
            input,
          );
          webviewView.webview.postMessage({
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
          const result = await this.client.execute(
            web_book_removeBookmark,
            bookmarkId,
          );
          webviewView.webview.postMessage({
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
          if (
            !bookId ||
            chapterUid == null ||
            normalizedChapterIdx == null
          ) {
            this.wereadLog(
              "warn",
              "START 缺少有效的 bookId/chapterUid/chapterIdx，忽略",
              {
                bookId,
                chapterUid,
                chapterIdx,
                format,
              },
            );
            break;
          }
          await this.readReporter.start(
            bookId,
            chapterUid,
            format || "epub",
            normalizedChapterIdx,
          );
          break;
        }
        case "WEREAD_READ_SESSION_SKIPPED": {
          this.wereadLog("warn", "webview 未启动阅读会话", payload);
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
      this.wereadLog("error", "处理消息失败", error);
      webviewView.webview.postMessage({
        command: "WEREAD_ERROR",
        payload: {
          message: error instanceof Error ? error.message : "请求失败",
          command: message.command,
          requestId: parseThoughtRequestId(message.payload),
        },
      });
    }
  }
}
