# 把 X 平台搬回 SideThread — 设计

日期：2026-12-24  
规格：`.tasks/x-platform-port/spec.md`  
来源：TouchFish 17.9.1 的 X 模块

## 背景

`side-thread` 现在只保留微信读书和小宇宙。用户要把 TouchFish 17.9.1 的 X 支持完整加回来，做法是搬现成模块，再接到 SideThread 的配置、侧栏和构建上。

## 交互

- 活动栏新增 `SideThread-X`，图标沿用 `assets/x.svg`。
- 视图内保持 TouchFish X 现有界面：推荐 / 关注、搜索、主页、评论、发帖。
- 未登录时沿用现役输入框收集 Cookie 和 Authorization；Cookie 必须包含 `ct0`。
- 设置里可开关 X，可填写 Cookie、Authorization。不新增 Query ID 设置项。

## 数据流

Webview 发 `{ command, payload, uuid }` → `XProvider` → `src/api/x.ts` → `https://x.com`。  
凭证来自 `sidethread.xCookie` / `sidethread.xAuthorization`，`ct0` 从 Cookie 提取。  
视图齿轮和命令面板走 `sidethread.setXToken`。  
请求头继续带 `x-client-transaction-id`。

## 构建

- 开发：X 前端 Vite 端口 `5179`
- 生产：`pnpm --filter x build` 产出 `x/dist`
- `pnpm dev`、`pnpm build-webviews`、`pnpm vsix` 都要带上 X

## 验收

见 `.tasks/x-platform-port/spec.md`。微信读书和小宇宙做回归，确认入口和主路径仍可用。
