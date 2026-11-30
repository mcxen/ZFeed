# 版权与衍生声明 (NOTICE)

**知新 (ZFeed)** 基于开源项目 **知乎-- (`huamurui/zhihu-minus-minus`)** 进行修改与衍生开发，修改日期：**2026-11-30**。

- 上游项目：<https://github.com/huamurui/zhihu-minus-minus>
- 本项目仓库：<https://github.com/mcxen/ZFeed>
- 开源许可证：**GNU General Public License v3.0 (GPL-3.0)**（完整条款见 [`LICENSE`](./LICENSE)）

## 致谢 `zhihu-minus-minus`

特别感谢 `huamurui` 及 `zhihu-minus-minus` 全体贡献者对原项目做出的卓越工程与设计贡献。ZFeed（知新）保留并延续了原项目的核心基础设施与交互设计：

- **Expo SDK 58 / React Native 0.88 架构与双端构建链路**（含 Android ABI Splits、Gradle 内存插件、iOS 无签名 IPA 构建与 Mach-O 符号裁剪脚本 `strip-ios-app.py`、AltStore/SideStore 订阅源生成脚本）；
- **原生富文本渲染引擎 (`tiqian-super-mini` / `zhihu-rich-text`) 与离线 KaTeX 公式排版**，以及 WebView 备选渲染与图片画廊/长按保存；
- **视觉与主题引擎**（HSL 自定义主题色、多款阅读背景、对比度与表面层次、iOS 26+ Liquid Glass 双胶囊导航、自定义毛玻璃胶囊底栏、灵动岛/挖孔个人页动效、12 套可切换桌面图标）；
- **自适应双栏布局 (`adaptive-layout`)** 与 **Android 14+ 预测性返回原生模块**、**iOS/Android 原生触感下拉刷新 (`pull-refresh`)**；
- **RE2 安全正则内容过滤引擎**、**多格式内容导出（Markdown / 离线 HTML / PDF / 分段长图）** 与 **脱敏本机报错日志系统**。
