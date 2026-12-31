<div align="center">

<img src="logo.png" width="200" height="200" alt="TouchFish Logo">

# TouchFish

**独立 macOS 桌面客户端：在一块液态玻璃窗口里读微信读书、听小宇宙播客、刷 X。**

</div>

## 核心模块

- **微信读书**：书架、章节阅读、划线想法、阅读时长同步。登录使用扫码。
- **小宇宙播客**：发现、订阅、收件箱、榜单、搜索、节目/单集详情、逐字稿与播放控制。登录支持小宇宙 App 扫码与官方页手机号登录。切换到其他标签后，播客会在后台继续播放。
- **X**：推荐 / 关注时间线、搜索、用户主页、评论、点赞、转发、关注、发帖、传图、翻译、图片下载。支持网页登录，也可手动导入登录信息。

外观采用 macOS 液态玻璃外壳，支持深色 / 浅色、字号、图片显示和窗口置顶。

## 快捷键

- `⌘1` 微信读书
- `⌘2` 小宇宙
- `⌘3` X
- `⌘⇧T` 切换深浅色
- `⌘⇧P` 窗口置顶
- `⌘,` 打开设置
- `⌘R` 刷新

## 安装与开发

需要 Node.js 与 pnpm。

```bash
# 安装依赖
pnpm install

# 开发运行
pnpm desktop:dev

# 打包 macOS 应用（产物位于 desktop/release/TouchFish.app）
pnpm package:mac

# 打包并安装到 /Applications/TouchFish.app
pnpm install:mac
```

其他常用命令：

```bash
pnpm build-webviews   # 构建三个前端
pnpm typecheck        # 类型检查
pnpm test             # 运行核心与桌面端测试
pnpm update-x-ids     # 更新 X Query ID
```

## 安全说明

登录信息仅安全保存在 macOS 钥匙串中，不写入明文文件；钥匙串暂不可用时会拒绝保存，避免信息落盘。

## 问题反馈

如果遇到问题或有功能建议，欢迎在 [GitHub Issues](https://github.com/AbnerSunLabs/side-thread/issues) 中提出。
