# 📡 知新 (ZFeed)

[![CI](https://github.com/mcxen/ZFeed/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mcxen/ZFeed/actions/workflows/ci.yml)
[![版本](https://img.shields.io/badge/version-v0.0.2-blue)](./package.json)
![平台](https://img.shields.io/badge/platform-Android%20%7C%20iOS-brightgreen)
[![许可证](https://img.shields.io/badge/license-GPL--3.0-blue)](./LICENSE)

一款轻量、纯净、跨平台的多源 RSS 阅读器，支持 **Android 与 iOS**。

![ZFeed](./src/assets/images/favicon.svg)

## ✨ 核心特性

- **多源模式（可插拔 Provider 架构）**：
  - **本地 RSS（默认启用）**：开箱即用、无需登录，支持 RSS 2.0 / RSS 1.0 (RDF) / Atom 1.0 / JSON Feed 1.0/1.1 解析、网页地址自动发现 RSS 订阅源、HTTP `ETag` / `Last-Modified` 增量更新与 SQLite 本地持久化；内置精选中文/技术默认订阅源，支持零配置立即体验。
  - **Feedly（预备接入）**：内置 Feedly Cloud API v3 适配器（订阅拉取、阅读流同步、在线订阅/退订、远端已读/星标同步），支持通过 Personal / Developer Access Token 连接（已预留 OAuth 扩展边界）。
  - **Inoreader**：支持 Free 网页 Cookie 登录（OPML 同步订阅 + 本地 RSS 拉正文 + xajax 回写已读/星标），以及 Pro / 自建 GReader（Access Token、`AppId`/`AppKey`）路径。详见 [`docs/INOREADER_COOKIE.md`](./docs/INOREADER_COOKIE.md)。
  - **后续扩展**：架构天然兼容 FreshRSS、Miniflux 等标准阅读器后端。
- **纯净阅读与原生排版**：保留 `zhihu-minus-minus` 打造的 `tiqian-super-mini` 原生富文本排版引擎（支持离线 KaTeX 数学公式、代码块、表格、引用、图片画廊预览与长按保存），并保留 WebView 备选渲染、阅读进度自动保存与恢复、无图模式、字号/行高调节及性能模式。
- **高效订阅管理**：支持 OPML 2.0 导入与导出（粘贴文本 / 剪贴板 / URL 抓取导入，按分组导出分享）、订阅源分组管理、单源阅读列表、全文/订阅源本地搜索、一键标为已读与本地阅读历史。
- **内容过滤与多格式导出**：沿用线性时间 **RE2** 安全正则过滤引擎与关键词/推广/空正文过滤（支持折叠占位与直接隐藏），支持将任意文章导出为 **Markdown、离线 HTML、PDF 或分段长图**。
- **精致设计与大屏双栏**：完整保留主题色与 HSL 自定义调色板、4 套阅读背景、深浅色模式、iOS 26+ Liquid Glass 双胶囊导航与原生底部 Tab、Android 预测性返回、原生触感下拉刷新、12 套可切换 App 图标以及宽屏自适应双栏阅读（≥ 840pt）。

## 🙏 致谢 zhihu-minus-minus

> [!IMPORTANT]
> 本项目 **ZFeed（知新）** 基于 **[@huamurui](https://github.com/huamurui)** 开源的 **[zhihu-minus-minus](https://github.com/huamurui/zhihu-minus-minus)** 衍生构建，遵循原项目的 **GNU GPL-3.0** 开源许可证。

由衷感谢 **`zhihu-minus-minus`** 作者及所有贡献者提供的优秀架构与原生能力沉淀，包括但不限于：
- `tiqian-super-mini` 双端原生富文本引擎与 KaTeX 离线公式链路
- 自适应双栏路由与 iOS/Android 导航/下拉/返回原生模块
- 主题 Token 系统、内容导出管线、RE2 内容过滤与跨平台 CI 打包体系

更多衍生与版权说明见 [`NOTICE.md`](./NOTICE.md) 与 [`LICENSE`](./LICENSE)。

## 🚀 快速开始

基础环境（与上游保持一致）：

- **Node.js 24.x**（兼容 `^22.13.0 || ^24.3.0 || >=26.0.0`）、npm
- **Android**：JDK 17、Android SDK、ADB 或模拟器
- **iOS**：macOS + Xcode + CocoaPods（最低部署版本 **iOS 16.4**）

1. **安装依赖**

```bash
git clone https://github.com/mcxen/ZFeed.git
cd ZFeed
npm ci
```

2. **生成原生工程并运行**

```bash
npm run prebuild
npm run android
# 或 iOS（真机请先修改 app.json 中的 expo.ios.bundleIdentifier）
(cd ios && pod install)
npm run ios
```

3. **本地构建未签名 iOS IPA**

```bash
bash scripts/build-unsigned-ipa.sh
```

将在根目录生成 `zfeed-v<version>-unsigned.ipa`，可用于 SideStore / AltStore Classic 或本地自签安装。

4. **提交前全量质量检查**

```bash
npm run check
```

正式发版（tag + APK/IPA）见 [`docs/RELEASING.md`](./docs/RELEASING.md)。

## 📄 开源协议

本项目沿用原项目许可证：**[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)**。
