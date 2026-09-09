# Handoff

## Task

微信读书选区划线（选区菜单「划线」+ 正文背景色）

## Current Stage

Coder → Reviewer

## Git

- Branch: 当前工作区（相对 `44c65199` 未提交）
- Commit: 无；改动在 working tree

## Completed

- 官方 `POST /web/book/addBookmark`：`type: 1`、`style: 1`、`colorStyle: 5`，`markText` 按官方 Base64
- Webview `WEREAD_ADD_UNDERLINE` / `RESULT`；选区菜单「划线 | 写想法」
- 我的划线注入 `hot-underline own-mark` 背景色；热门仍虚线
- 单测 98 passing；`weread` `tsc -b` + `vite build` 通过
- CR 后补：`succ !== 1` 不当成功；`GET_UNDERLINES` 用 `retainOwnMarks` 避免刷新冲掉刚划的背景
- 文档：README、copilot-instructions、想法 PRD/设计、本功能 spec/设计

## Remaining

- Reviewer / Verifier（含 App 真机：插件划线后 App「我的划线」能看到）
- 未提交，需用户要求再 commit

## Notes

写想法仍不打 `addBookmark`。`bookVersion` 仅在 payload 带来时才发；书架 Book 类型目前没有 `version`，故第一版不传。
