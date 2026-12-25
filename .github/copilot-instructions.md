## SideThread 协作速记

仓库现役能力是 **微信读书 + 小宇宙 + X**。`package.json` 的 `activationEvents` 为 `onView:weread`、`onView:xiaoyuzhou`、`onView:x`。不要按旧的微博/知乎/新闻树管线往下加功能。

- **入口**：`src/extension.ts` 懒加载 `WereadProvider`、`XiaoyuzhouProvider`、`XProvider`。新视图要同步 `package.json` 的 `views` / `commands`。
- **配置**：Cookie/Token 经 `setConfigByKey`（`src/core/config.ts`）写用户级设置。微信读书用 `sidethread.wereadCookie`。X 用 `sidethread.xCookie` / `sidethread.xAuthorization`，Cookie 必须包含 `ct0`。
- **Webview**：公共逻辑在 `src/Providers/baseWebviewProvider.ts`。开发模式走 Vite：小宇宙 **5178**、微信读书 **5183**、X **5179**。生产构建：`pnpm build-webviews` 产出 `weread/dist`、`xiaoyuzhou/dist`、`x/dist`。
- **本地联调**：`pnpm dev` 并行三个 Vite，主扩展 F5。
- **微信读书时长**：Host 时钟在 `src/api/weread/readSession.ts`，Webview 只发 `WEREAD_READ_SESSION_START` / `STOP` / `ACTIVITY`。同一章不翻页也计时；180s 无操作停止；侧栏隐藏 pause。现役说明：`docs/weread-reading-time.md`。不要恢复切章固定 `rt=60` 或「进度已保存」toast。
- **微信读书想法**：点赞与发表走官方 `/web/review/like`、`/web/review/add`（划线想法 `type=1`）。「屏蔽好友」字段是 `notVisibleToFriends`，不是自造名。官方划选写想法不另打划线接口。现役说明：`docs/superpowers/specs/2026-08-31-weread-thoughts-like-comment-design.md`。面板样式用 `--vscode-*`（主色/焦点用 `button.background`），不要 antd 默认蓝；可见范围只出现在撰写控件旁。
- **微信读书划线**：选区菜单「划线」走官方 `/web/book/addBookmark`（`type: 1`、`style: 1` 马克笔、`colorStyle: 5` 黄，`markText` 为官方 Base64）。取消走 `/web/book/removeBookmark`（body 只有 `bookmarkId`）。不要自造路径或字段。现役说明：`docs/superpowers/specs/2026-09-09-weread-selection-underline-design.md`。自己的划线用背景色，热门划线仍用虚线；与想法划线重叠时更宽 span 也要带背景。
- **X**：请求走 `src/api/x.ts`，请求头带 `x-client-transaction-id`。Query ID 默认写在代码常量里，轮换后用 `pnpm update-x-ids` 更新；不在 `package.json` 新增 `xQueryIds` 设置项。凭证不要写入代码、注释或日志。
- **测试**：`pnpm test` → `compile-tests` + `compile` + `lint`，Mocha 在 `src/test/*.test.ts`，输出 `out/src/test/`。时长相关补 `src/test/wereadReadSession.test.ts`。X 接口补 `src/test/xApi.test.ts`。
- **发布**：本地打包一条命令 `pnpm vsix`（webview → webpack → vsce）。`pnpm changelog` 走 Conventional Commits + SemVer。`weread`/`xiaoyuzhou`/`x` 的 version 由 `.versionrc` 同步。`pnpm build-publish` 为 `pnpm vsix` → changelog → vsce/ovsx。
- **异常**：失败用中文提示；时长上报失败只 `console.error`，不打断阅读。
