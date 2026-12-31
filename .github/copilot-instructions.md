## TouchFish 协作速记

仓库现役产品是独立 macOS 桌面客户端 **TouchFish**，模块为 **微信读书 + 小宇宙 + X**。不要再按 VS Code / Cursor 插件维护。

- **入口**：桌面主进程在 `desktop/src/main/index.ts`。三个前端分别在 `weread/`、`xiaoyuzhou/`、`x/`，构建后由 `desktop/scripts/build.mjs` 拷到 `desktop/dist/webviews/`。
- **共享能力**：接口与纯逻辑在 `src/api/*`、`src/core/*`、`src/utils/xImageGuard.ts`。前端仍通过 `acquireVsCodeApi` 桥接 Electron preload。
- **凭据**：微信读书 Cookie、小宇宙 token、X Cookie / Authorization 都走 `desktop/src/main/secretStore.ts`，用 macOS 钥匙串加密保存。
- **微信读书时长**：Host 时钟在 `src/api/weread/readSession.ts`，Webview 只发 `WEREAD_READ_SESSION_START` / `STOP` / `ACTIVITY`。现役说明：`docs/weread-reading-time.md`。
- **微信读书想法**：点赞与发表走官方 `/web/review/like`、`/web/review/add`。「屏蔽好友」字段是 `notVisibleToFriends`。
- **微信读书划线**：选区「划线」走官方 `/web/book/addBookmark`，取消走 `/web/book/removeBookmark`。
- **X**：请求走 `src/api/x.ts`。Query ID 默认写在代码常量里，轮换后用 `pnpm update-x-ids` 更新。
- **测试**：`pnpm test` 依次运行 `src/test/*.test.ts` 与 `desktop/test/*.test.ts`。
- **打包**：`pnpm package:mac` 产出 `desktop/release/TouchFish.app`。
