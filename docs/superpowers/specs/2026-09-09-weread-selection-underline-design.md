# 微信读书选区划线 — 设计

日期：2026-09-09  
规格：`.tasks/weread-selection-underline/spec.md`  
预览：`output/weread-selection-underline-demo.html`

## 背景

选中正文目前只有「写想法」。用户要在同一菜单里划线，划完在插件正文用背景色标出，并同步到微信读书账号。

写想法仍然只打 `/web/review/add`。划线是官方另一条能力：`/web/book/addBookmark`。

## 交互

选区附近工具条：**划线** / **取消划线** | **写想法**。

- 写想法：现役 `ThoughtComposer`，不改可见范围。
- 划线：同一套 `range` / `markText`；成功关菜单、清选区、toast；正文注入自己的马克笔 span（背景色）。热门/想法划线保持虚线；与自己的马克笔重叠时，留下的更宽 span 也带黄背景。
- 选区与已有自己的划线重叠时，按钮改为「取消划线」。点带背景的划线打开想法面板时，底部同样提供「取消划线」。只删官方划线 bookmark，不删想法。

## 数据流

Webview `WEREAD_ADD_UNDERLINE` → Host `web_book_addBookmark` → 官方 `POST /web/book/addBookmark`。成功后重新拉本章 `bookmarklist`（及现役三路合并），再注入。

取消：`WEREAD_REMOVE_UNDERLINE` → `POST /web/book/removeBookmark`，body 只有官方 `{ bookmarkId }`。

官方网页阅读器划线 payload（`ADD_BOOKMARK`，`type: 1`）：

| 字段          | 值                                    |
| ------------- | ------------------------------------- |
| `bookId`      | 当前书                                |
| `chapterUid`  | 当前章                                |
| `chapterIdx`  | `currentChapter.chapterIdx`（有则带） |
| `bookVersion` | `bookInfo.version`（有则带）          |
| `type`        | `1`                                   |
| `style`       | `1`（`mark`）                         |
| `colorStyle`  | `5`（`WR_YELLOW`）                    |
| `range`       | 官方 `start-end` 字符串               |
| `markText`    | 选区原文                              |

`type: 0` 是书签，本需求不用。

## 不做

改色、直线/波浪、写想法顺带划线、新依赖。取消划线只删 bookmark，不调删除想法接口。
