# AGENTS.md

本文件是 **知新 (ZFeed)** 的仓库级开发指南。面向用户的介绍与安装说明见 [`README.md`](./README.md)，衍生版权与致谢见 [`NOTICE.md`](./NOTICE.md)。本地原生调试与构建基线可参考 [`docs/DEVELOPMENT.md`](./docs/DEVELOPMENT.md)、[`docs/BUILD_WINDOWS.md`](./docs/BUILD_WINDOWS.md) 与 [`docs/RELEASING.md`](./docs/RELEASING.md)。

## 项目概况

知新（ZFeed）是基于 `huamurui/zhihu-minus-minus` 架构改造的跨平台多源 RSS 阅读器，使用 Expo SDK 58 / React Native 0.88 / React 19.3 与严格模式 TypeScript 6：

- **路由与布局**：Expo Router（`src/app/`），启用 typed routes，结合 `src/features/adaptive-layout/` 实现宽屏自适应双栏；
- **多源 RSS 引擎**：`src/rss/` 提供 RSS 2.0 / Atom 1.0 / RDF / JSON Feed 解析器、HTML 自动发现、OPML 2.0 导入导出以及可插拔数据源（`local` 默认离线源含兴趣引导与 RSSHub 路由，见 `docs/RSSHUB.md`；预备的 `feedly`；`inoreader` Cookie/Token 双模式，见 `docs/INOREADER_COOKIE.md`）；
- **状态与存储**：TanStack Query v5 + Zustand（`src/store/useSourceStore.ts`、`useSettingsStore.ts`、`useThemeStore.ts`、`useProgressStore.ts`、`useSearchStore.ts`、`useTelemetryStore.ts`），本地数据集中保存在 Expo SQLite（`src/storage/localDatabase.ts`、`src/storage/rssRepository.ts`）；
- **富文本与导出**：保留 `src/features/rich-content/` 原生 `tiqian-super-mini` 排版引擎与 `src/features/content-export/` 多格式导出（Markdown / HTML / PDF / 长图）；
- **本地过滤**：`src/utils/feedFilter.ts` 与 `src/utils/feedRegex.ts` 提供基于线性时间 RE2 的安全内容过滤；
- **原生模块与插件**：`modules/` 与 `plugins/` 完整继承自 `zhihu-minus-minus`；`android/`、`ios/`、`.expo/` 为 prebuild 生成物，不提交到仓库。

## 安全与隐私

- Feedly / Inoreader 等数据源的 Access Token、AppKey、网页登录 Cookie（`cookieHeader`）属于敏感凭据，必须独立存入 `SecureStore`（`zfeed-cred-<accountId>`），不得写入 Zustand 元数据持久化文件、日志、Toast 或错误上报；
- 远程遥测默认关闭（`EXPO_PUBLIC_TELEMETRY_REMOTE_ENABLED` 未开启时不初始化 Sentry / Firebase）；`useTelemetryStore` 默认 `enabled: false`，本机诊断日志可留存但不自动上传；
- 富文本渲染与 OPML/Feed 解析需清洗危险协议（仅允许 `http:` / `https:`）与脚本标签。

## 质量门禁

```bash
npm ci
npm run check
```

`npm run check` 依次执行 TypeScript 类型检查（`npm run typecheck`）、只读 Biome 检查（`npm run lint`）、全部 Jest 测试（`npm test`）和富文本 fixture 分析（`npm run analyze:rich-content`）。
