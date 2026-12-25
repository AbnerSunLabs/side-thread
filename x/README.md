# SideThread X

编辑器内的 X 客户端，由主扩展 `xProvider` 转发接口。

## 能力

- 推荐 / 关注时间线、搜索、用户主页、评论
- 点赞、转发、关注、发帖、传图、翻译、图片下载

开发端口：**5179**。根目录执行 `pnpm --filter x dev` 或 `pnpm dev`。

## 脚本

| 命令         | 说明               |
| ------------ | ------------------ |
| `pnpm dev`   | Vite 开发服务      |
| `pnpm build` | 生产构建到 `dist/` |
| `pnpm lint`  | ESLint             |

## 结构

```
src/
├── components/    # X 卡片、抽屉等
├── data/          # Tab 等静态数据
├── hooks/         # 请求与操作
├── store/
├── style/
└── utils/
```
