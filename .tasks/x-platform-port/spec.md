# Spec

## Feature Description

把 TouchFish 17.9.1 的 X 模块完整搬回 `side-thread`。用户在 SideThread 侧栏打开 X，用 Cookie + Authorization 登录后，可以刷推荐/关注、搜索、看主页和评论，并完成点赞、转发、关注、发帖、传图、翻译。微信读书和小宇宙保持现役行为。

来源仓库：`/Users/abnersun/Downloads/code/touchFish`（17.9.1）。  
目标仓库：`/Users/abnersun/Downloads/code/side-thread`。

## Acceptance Criteria

- [ ] 活动栏出现 `SideThread-X`，视图名 `X`；`sidethread.enableX` 为 false 时入口消失。
- [ ] 未配置或 Cookie 缺少 `ct0` 时，走现役设置命令提示，不假装已登录。
- [ ] 配置写入 `sidethread.xCookie`、`sidethread.xAuthorization`；启动时若新键为空，从 `touchfish.xCookie` / `touchfish.xAuthorization` / `touchfish.enableX` 迁移，已有新值不覆盖。
- [ ] 配好凭证且网络可达 x.com 时：推荐、关注时间线可刷新和翻页；可搜索；可打开用户主页和推文评论。
- [ ] 点赞、取消点赞、转发、关注、取消关注、回复评论、查看关注列表、发帖、传图、翻译、图片下载与 TouchFish 17.9.1 行为一致。
- [ ] 开发模式加载 Vite `5179`；生产模式加载 `x/dist`。`pnpm dev`、`pnpm build-webviews`、`pnpm vsix` 都包含 X。
- [ ] `pnpm test` 包含并跑过迁入的 `src/test/xApi.test.ts`；微信读书、小宇宙现有测试仍通过。
- [ ] Cookie / Authorization 不写入代码、注释、日志。
- [ ] 微信读书、小宇宙的入口、配置、播放和阅读行为不被这次改动改变。

## Edge Cases

- Cookie 无效或过期：提示失败，必要时再次弹出凭证输入；不把失败当成功。
- Query ID 被 X 轮换导致 404：继续沿用 TouchFish 代码里读取 `xQueryIds` 的逻辑；不在 `package.json` 新增这项设置。默认 ID 靠仓库内常量和 `update-x-ids` 脚本更新。
- 用户关掉 `enableX`：侧栏不注册可见入口。
- 图片下载走现有保存对话框；失败给中文提示。
- 无外网或 x.com 不可达：请求失败并提示，不卡死侧栏。

## Non-goals

- 不恢复微博、知乎、B 站等其他已移除平台。
- 不改走 X 官方开放平台 OAuth。
- 不重做 X 前端视觉，不先出新 Demo。
- 不改微信读书想法/划线、小宇宙播放逻辑。
- 不在这次改动里发版或推送。

## Implementation Notes

从 TouchFish 迁入：

- `x/` 前端
- `src/api/x.ts`
- `src/Providers/xProvider.ts`
- `types/x.ts`
- `src/utils/imageDownload.ts`
- `assets/x.svg`
- `src/test/xApi.test.ts`
- `src/commands/commands.ts` 中的 `setXTokenCommand`（含 Cookie 必须带 `ct0` 的校验）
- `tools/update_x_ids.js`、`tools/update_x_ids.test.js`

接到 side-thread 时必须改：

- 配置命名空间 `touchfish` → `sidethread`
- 命令 `touchfish.setXToken` → `sidethread.setXToken`
- `package.json` 按现役微信读书/小宇宙条目补齐：
  - `activationEvents` 增加 `onView:x`
  - `viewsContainers.activitybar` 增加 `{ id: "x", title: "SideThread-X", icon: "assets/x.svg", when: "config.sidethread.enableX" }`
  - `views.x` 增加 webview 视图，`id` 为 `x`，`when` 为 `config.sidethread.enableX`
  - 配置项：`sidethread.enableX`、`sidethread.xCookie`、`sidethread.xAuthorization`
  - 命令：`sidethread.setXToken`
  - `view/title` 菜单：`command` 为 `sidethread.setXToken`，`when` 为 `view == x`
  - 脚本：`dev`、`build-webviews` 纳入 `x`；增加 `"update-x-ids": "node tools/update_x_ids.js"`
  - 不新增 `sidethread.xQueryIds` 设置项
- `pnpm-workspace.yaml` 增加 `x`
- 更新根目录 `pnpm-lock.yaml`，保证 `pnpm install --frozen-lockfile` 能装上新依赖和 workspace
- `.versionrc` 如需同步 webview 版本则加上 `x/package.json`
- `.vscodeignore` 排除 `x` 源码，保留 `x/dist`
- 新增生产依赖 `x-client-transaction-id`
- 恢复 `update-x-ids` 所需的 `playwright` 开发依赖和脚本
- `.github/workflows/update-x-ids.yml` 的 checkout 从 `test` 改为 side-thread 实际分支 `main`
- `src/core/config.ts` 迁移键补上 `enableX`、`xCookie`、`xAuthorization`
- `src/extension.ts` 同时 `registerWebviewViewProvider("x", …)` 和注册 `setXTokenCommand()`
- `.github/copilot-instructions.md`、README 改成三平台现役说明

`types/commands.ts` 里 X 相关命令目前还在，缺什么补什么，不借机清理其他旧平台命令。

## Risks

- 高风险：登录凭证存取、新增生产依赖、构建/打包脚本、主进程与 Webview 通信。
- 动手前需负责人确认本规格；新增依赖和锁文件变更一并确认。
