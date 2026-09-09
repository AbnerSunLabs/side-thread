# Spec

## Feature Description

在微信读书阅读器里，选中正文后，选区菜单在现有「写想法」旁增加「划线」。点「划线」把这段同步成微信读书账号下的官方划线，并在插件正文用背景色标出这段文字。写想法流程不变。

## Acceptance Criteria

- [ ] 选中非空正文后，选区附近同时出现「划线」和「写想法」；点「写想法」仍打开现役作曲器。
- [ ] 点「划线」且能算出官方 `range` 时，Host 调用官方 `POST https://weread.qq.com/web/book/addBookmark`（官方网页划线，不是自造路径）。
- [ ] 请求体只使用官方字段：`bookId`、`chapterUid`、`chapterIdx`（目录里有则带）、`bookVersion`（书信息里已有 `version` 才带）、`type: 1`、`style: 1`（官方 `mark` 马克笔）、`colorStyle: 5`（官方 `WR_YELLOW`）、`range`、`markText`（选中原文）。
- [ ] 成功后关闭选区菜单、清除选区；该段以背景色画出（自己的马克笔），与热门划线的虚线下划线区分。
- [ ] 选区落在已有想法/热门划线上时，点「划线」仍能看到黄背景（重叠 span 继承 own-mark）。
- [ ] 已有自己的划线：选区菜单和想法面板可「取消划线」，走官方 `POST /web/book/removeBookmark`（仅 `bookmarkId`）；成功后背景消失，想法仍在。
- [ ] 同一账号在微信读书 App「我的划线」能看到这条；插件刷新本章划线后仍能看到背景。
- [ ] 算不出 `range`：提示换选，不发请求，不涂色。
- [ ] 接口失败：toast 失败，正文不涂色；不假装成功。

## Edge Cases

- 选区落在已有热门划线或已有想法划线内：仍按现役选区规则；能算出 range 则照常请求官方。重叠注入仍留更宽 span，但要把自己的马克笔背景和 `bookmarkId` 带到留下的那条上。
- 已有自己的划线：选区菜单按钮改为「取消划线」；点划线打开的想法面板底部也提供同一动作。
- 点选区菜单时用 `preventDefault` 避免选区被点掉（与现役「写想法」一致）。
- 未登录 / Cookie 失效：走现有登录失效提示，不划线、不涂色。
- 操作频繁等官方 `succ !== 1`：提示失败（官方有「划线失败，请重试」一类文案则沿用官方含义，不自造成功）。

## Non-goals

- 颜色选择器、直线（`style: 0`）、波浪线（`style: 2`）、改色。取消划线只删 bookmark，不删想法。
- 写想法时顺带 `addBookmark`。
- 热门划线改成背景色。
- 新生产依赖；改书架、时长、目录。

## Constraints

- 接口、字段名、枚举以官方网页阅读器为准（`wrwebnjlogic` 的 `ADD_BOOKMARK`）。禁止自造字段。
- `range` 与写想法同一套：展示 HTML 文本偏移 → 未 strip 原文下标。
- UI 跟 VS Code 主题变量；选区菜单两个按钮并排，不另做一套皮肤。
- 先 Demo HTML 确认，再改 `weread/` 与 Host。

## Notes

官方枚举（网页阅读器）：`type` 1=划线、0=书签；`style` 0=直线、1=马克笔、2=波浪；`colorStyle` 0=默认、1=红、2=紫、3=蓝、4=绿、5=黄。本需求固定马克笔黄。

预览：`output/weread-selection-underline-demo.html`
