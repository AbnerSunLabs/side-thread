# 更新历史

## [17.11.0](https://github.com/AbnerSunLabs/side-thread/compare/v17.10.0...v17.11.0) (2026-12-22)


### 📑 Documentation | 文档

* 补充微信读书时长上报节点说明 ([0563d3a](https://github.com/AbnerSunLabs/side-thread/commit/0563d3afcac43e7eeb629e08aff1ef7025d4fa9a))


### 📝 Chores | 其他更新

* 清理已完成想法任务稿与未使用 logo.svg ([4919d2b](https://github.com/AbnerSunLabs/side-thread/commit/4919d2b36ccb01b24098d477576c7b64c36c69aa))


### ✨ Features | 新功能

* **weread:** 想法面板跟主题并展示目录小节 ([44c6519](https://github.com/AbnerSunLabs/side-thread/commit/44c65199c4f756dee53997e3521737667191c137))
* **weread:** 选区划线走官方接口并支持取消 ([5a3a3e4](https://github.com/AbnerSunLabs/side-thread/commit/5a3a3e42eb11aa01d42a3d8401df37cbde5e6c11))
* 优化logo ([7ba7218](https://github.com/AbnerSunLabs/side-thread/commit/7ba721834b6cc31f4755791cbda3beb0cfe8cdf6))
* 对齐微信读书官方想法可见范围与点赞状态映射 ([4bc6ff9](https://github.com/AbnerSunLabs/side-thread/commit/4bc6ff96ff6ef0a3bf0c5c27ef70fe34959fa09c))
* 将产品标识从 TouchFish 迁移为 SideThread ([56d9e3d](https://github.com/AbnerSunLabs/side-thread/commit/56d9e3d3b15ef86626d68e579722e5638d091f0f))
* 按章节 HTML 偏移计算划线想法 range ([1634606](https://github.com/AbnerSunLabs/side-thread/commit/16346065e2547444f7709d90e3b9a2c221750fb2))
* 接入微信读书官方点赞与划线想法发表接口 ([fae9c09](https://github.com/AbnerSunLabs/side-thread/commit/fae9c0996406dd874b21002e6ac049dbe0fd4158))
* 热门想法支持点赞并在划线下发表 ([f43a8b3](https://github.com/AbnerSunLabs/side-thread/commit/f43a8b3ef72a8412b8ab07ab76aa69e872dce9d8))
* 选中正文可发表划线想法 ([d9b15fe](https://github.com/AbnerSunLabs/side-thread/commit/d9b15fe0e71361d729761753ee8c8e4540045d65))
* 阅读器 Host 转发想法点赞与发表 ([5d50cf3](https://github.com/AbnerSunLabs/side-thread/commit/5d50cf35ada342d3c689c38a219eae2dfd66ccc8))


### 🐰 Bug Fixes | Bug 修复

* **weread:** 修复目录重复显示 ([b1a9a58](https://github.com/AbnerSunLabs/side-thread/commit/b1a9a58177aab48a8c7492186869eb4eda9d5b31))
* 修复想法发表清空、错列表插入与点赞误回滚 ([9665cfb](https://github.com/AbnerSunLabs/side-thread/commit/9665cfb1466e153d6fd7522b5b16412fe3174921))
* 修正微信读书时长上报的章节索引与成功判定 ([e9e8ce8](https://github.com/AbnerSunLabs/side-thread/commit/e9e8ce8f42aec8abd020222b532f1a5a69bc1d9b))
* 按展示 HTML 映射选区 range 并用 requestId 隔离发表回包 ([f35cf15](https://github.com/AbnerSunLabs/side-thread/commit/f35cf1570a89d8a9056d85298841a90decebf4c3))
* 按正文起点映射选区 range 并重置可见范围 ([ed7dfbf](https://github.com/AbnerSunLabs/side-thread/commit/ed7dfbfb5635e96539b8159cefbb1482d5d81b7b))
* 点划线展示自己的想法且仅在写想法时出现输入框 ([4bb86b9](https://github.com/AbnerSunLabs/side-thread/commit/4bb86b9d96ebc93eb2582881d1f49d826412a825))
* 热门想法气泡锚定阅读区并随划线滚动 ([96987b2](https://github.com/AbnerSunLabs/side-thread/commit/96987b232bc19d8a2af1a69a4f3efa3fcf60d46d))

## [17.10.0](https://github.com/AbnerSunLabs/side-thread/releases/tag/v17.10.0) (2026-08-14)

### ❤️ Code Refactoring | 代码重构

- 精简为微信读书与小宇宙双平台并修复划线截断 ([c6936d8](https://github.com/AbnerSunLabs/side-thread/commit/c6936d8))

### ✨ Features | 新功能

- 微信读书 Host 侧接入阅读时长会话 ([911bdce](https://github.com/AbnerSunLabs/side-thread/commit/911bdce))
- 微信读书阅读器按真实阅读生命周期上报时长 ([3bcb52f](https://github.com/AbnerSunLabs/side-thread/commit/3bcb52f))
- 新增微信读书阅读时长上报会话 ([c5f79eb](https://github.com/AbnerSunLabs/side-thread/commit/c5f79eb))
- 新增微信读书阅读时长时钟纯函数 ([95fffd8](https://github.com/AbnerSunLabs/side-thread/commit/95fffd8))

### 🐰 Bug Fixes | Bug 修复

- 修正微信读书时长上报的章节索引与成功判定 ([e9e8ce8](https://github.com/AbnerSunLabs/side-thread/commit/e9e8ce8))
- 修复阅读时长会话竞态并区分空闲与侧栏隐藏 ([e0010ae](https://github.com/AbnerSunLabs/side-thread/commit/e0010ae))
- 修正 flushSession 少报时长并加强空闲断言 ([a2afcd1](https://github.com/AbnerSunLabs/side-thread/commit/a2afcd1))
- 修正 flushSession 空闲边界并补充 Reporter 状态机测试 ([38a61f8](https://github.com/AbnerSunLabs/side-thread/commit/38a61f8))

### 📑 Documentation | 文档

- 补充微信读书时长上报节点与现役协议说明
- 按双平台现役能力更新说明与更改日志 ([637f01b](https://github.com/AbnerSunLabs/side-thread/commit/637f01b))
- 补充微信读书阅读时长同步说明 ([9fc4be4](https://github.com/AbnerSunLabs/side-thread/commit/9fc4be4))

### 📝 Chores | 其他更新

- 发版时同步 webview 包版本并明确 SemVer 约定 ([b011759](https://github.com/AbnerSunLabs/side-thread/commit/b011759))
