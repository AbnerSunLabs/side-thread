<div align="center">

<img src="logo.png" width="200" height="200" alt="SideThread Logo">

# SideThread

**一款专为打工人设计的 VS Code / Cursor 摸鱼插件：在编辑器里读微信读书、听小宇宙播客、刷 X。**

[![VS Code Marketplace Version](https://img.shields.io/visual-studio-marketplace/v/ylw.side-thread?style=for-the-badge&logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=ylw.side-thread)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/ylw.side-thread?style=for-the-badge)](https://marketplace.visualstudio.com/items?itemName=ylw.side-thread)
[![Ratings](https://img.shields.io/visual-studio-marketplace/r/ylw.side-thread?style=for-the-badge)](https://marketplace.visualstudio.com/items?itemName=ylw.side-thread)

</div>

> [!Important]
> 已经开源,欢迎Star 本项目: [https://github.com/AbnerSunLabs/side-thread](https://github.com/AbnerSunLabs/side-thread)

## 🔥open-vsx 地址

**Cursor、Trae、CodeBuddy、Qorder、Antigravity市场链接**

https://open-vsx.org/extension/ylw/side-thread

## ✨ 核心功能

- **微信读书**: 书架同步、阅读进度云同步、**阅读时长同步到微信读书账号**、章节目录、划线与热门想法（可点赞；选中正文可「划线」或「写想法」，已有划线可取消；点划线后也可写想法；可见范围走官方四档，默认屏蔽好友）、自定义字体。同一章不翻页也会记时长；累计满约 60 秒会上报一次，切章、回书架、挂机约 3 分钟会把余量报出；切走侧栏只暂停，余量回来再继续。机制与上报节点见 [docs/weread-reading-time.md](docs/weread-reading-time.md)。划线想法见 [docs/superpowers/specs/2026-08-31-weread-thoughts-like-comment-design.md](docs/superpowers/specs/2026-08-31-weread-thoughts-like-comment-design.md)；选区划线见 [docs/superpowers/specs/2026-09-09-weread-selection-underline-design.md](docs/superpowers/specs/2026-09-09-weread-selection-underline-design.md)。
- **小宇宙播客**: 发现页、订阅列表、收件箱、节目/单集详情、订阅/取消订阅、播放进度同步、Shownotes、状态栏字幕。
- **X**: 推荐 / 关注时间线、搜索、用户主页、评论、点赞、转发、关注、发帖、传图、翻译、图片下载。
- **主题适配**: 界面跟随编辑器亮色/暗色主题。
- **开关**: `sidethread.enableWeread` / `sidethread.enableXiaoyuzhou` / `sidethread.enableX` 可分别关闭模块。

## 🚀 功能展示

#### 🎙️ 小宇宙播客

![xiaoyuzhou](https://github.com/user-attachments/assets/2a13d8e5-0b5d-4179-97cd-4fb614743187)

### 📗 微信读书

![weread](https://github.com/user-attachments/assets/9146d4e5-e1e1-4372-a7de-20c6952c3bff)

### 🎮 暗色主题

![主题](https://oss.qmsznj.com/prod/2025/08/13/800c066c-bce9-4041-a6d0-fbb1bf459855_20250813173043A282.png)

## 🛠️ 安装

### 独立 macOS 桌面客户端（TouchFish）

无需打开编辑器，直接复用微信读书与 X 真实能力，采用 macOS 液态毛玻璃外壳与原生交互，微信读书支持扫码登录，X 支持网页登录及粘贴 cURL / 凭据兜底，账号凭据通过 macOS 钥匙串加密保存：

```bash
# 开发运行
pnpm desktop:dev

# 打包 macOS 应用（产物位于 desktop/release/TouchFish.app）
pnpm desktop:package:mac

# 打包并安装到 /Applications/TouchFish.app
pnpm desktop:install:mac
```

常用快捷键：`⌘1` 切换微信读书、`⌘2` 切换 X、`⌘⇧T` 切换深浅色、`⌘⇧P` 窗口置顶、`⌘,` 打开账号与偏好设置。

### 编辑器扩展（SideThread）

1. 打开 **编辑器**。
2. 进入 **扩展** 视图 (`Ctrl+Shift+X`)。
3. 搜索 `SideThread`。
4. 点击 **安装**。

或者，[直接访问 Marketplace](https://marketplace.visualstudio.com/items?itemName=ylw.side-thread)。

## ⚙️ 配置与使用

### 快捷配置

1. 打开 **微信读书**、**小宇宙** 或 **X** 视图。
2. 点击视图右上角的 **齿轮图标 (⚙️)**。
3. 按提示粘贴微信读书 Cookie、完成小宇宙登录，或填写 X 的 Cookie 与 Authorization。

### 手动配置

在设置中 (`Ctrl+,`) 搜索 `sidethread`：

> 从 TouchFish 迁过来时，首次激活会把已有的 `touchfish.*` 全局配置拷到 `sidethread.*`（不覆盖已填写的新值）。Marketplace 扩展 ID 为 `ylw.side-thread`，不会自动接替旧的 `ylw.touchfish`。

- `sidethread.wereadCookie`: 微信读书 Cookie（书架、进度、阅读时长同步都依赖它）。
- `sidethread.xiaoyuzhouAccessToken` / `sidethread.xiaoyuzhouRefreshToken`: 小宇宙令牌（也可短信登录，不必手填）。
- `sidethread.xCookie` / `sidethread.xAuthorization`: X 登录凭证。Cookie 必须包含 `ct0`。
- `sidethread.xiaoyuzhouStatusBarShowLyric`: 状态栏显示播客字幕（关闭则显示标题）。
- `sidethread.enableWeread` / `sidethread.enableXiaoyuzhou` / `sidethread.enableX`: 是否启用对应模块。
- `sidethread.fontSize`: 全局字体大小。
- `sidethread.showImg`: 是否显示图片。

## ⚠️ 注意事项

- **微信读书 Cookie**: 未配置时仍可打开阅读器，但进度和时长不会同步到 APP。
- **小宇宙**: 支持手机短信验证码登录，无需手动配 Cookie。
- **X Cookie**: 未配置或 Cookie 缺少 `ct0` 时，打开视图会提示填写凭证，不会假装已经登录。
- **播客没有声音**：编辑器内置的 Electron 可能缺少 AAC 等音频解码器。替换插件或调音量无效，需要给**实际运行 SideThread 的编辑器**安装与其 Electron 版本一致的 FFmpeg。

  > [!WARNING]
  > 操作前请完全退出编辑器（包括后台进程）。脚本会修改编辑器安装目录；macOS 还会用 ad-hoc 签名替换应用的官方签名。请确认你理解风险后再执行。重新安装编辑器可以恢复官方文件和签名。

  **先检查，不修改文件**

  Windows PowerShell：

  ```powershell
  Invoke-RestMethod https://raw.githubusercontent.com/ylw1997/touchFish/refs/heads/main/reaplace-ffmpeg.py | python - --check
  ```

  Linux / macOS：

  ```bash
  curl https://raw.githubusercontent.com/ylw1997/touchFish/refs/heads/main/reaplace-ffmpeg.py | python3 - --check
  ```

  检查结果中的 `Installed SHA-256` 和 `Expected SHA-256` 不一致，表示当前媒体库不是与 Electron 匹配的版本。

  **执行替换**

  Windows PowerShell：

  ```powershell
  Invoke-RestMethod https://raw.githubusercontent.com/ylw1997/touchFish/refs/heads/main/reaplace-ffmpeg.py | python
  ```

  Linux / macOS：

  ```bash
  curl https://raw.githubusercontent.com/ylw1997/touchFish/refs/heads/main/reaplace-ffmpeg.py | python3
  ```

  脚本会自动读取编辑器和 Electron 版本、下载对应架构的官方 Electron 构建、备份原媒体库、替换并比较 SHA-256；macOS 会在替换后重新签名并验证应用。看到 `Replacement and hash verification succeeded.` 才表示替换完成。备份保存在用户目录下的 `.touchfish/ffmpeg-backups`（脚本仍托管在上游 TouchFish 仓库）。

  **替换后仍然没有声音**
  1. 确认脚本打印的 `Installation` 就是当前打开的编辑器。终端中的 `code` 命令可能指向 Cursor 或其他编辑器，不能据此判断。
  2. 完全退出并重新启动编辑器，仅执行“重新加载窗口”不够。
  3. 再运行一次 `--check`；如果两个哈希不同，说明替换没有成功或已失效。
  4. **编辑器升级会重新写入自带的 FFmpeg**。如果声音在升级后再次消失，请针对新 Electron 版本重新运行脚本。
  5. 非标准安装路径可在运行脚本时指定。例如 macOS：

     ```bash
     curl https://raw.githubusercontent.com/ylw1997/touchFish/refs/heads/main/reaplace-ffmpeg.py | VSCODE_INSTALLATION="/Applications/Visual Studio Code.app" python3
     ```

  如果替换或签名失败，脚本会自动恢复备份。无法启动编辑器时，建议重新安装官方版本以恢复原始签名，然后再重新执行上述步骤。

- **问题反馈**: 如果遇到任何 Bug 或有功能建议，欢迎在 [GitHub Issues](https://github.com/AbnerSunLabs/side-thread/issues) 中提出。

## 友链

- [https://linux.do/](https://linux.do/u/ylw/summary)
