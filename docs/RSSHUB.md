# RSSHub 接入说明

知新支持把 [RSSHub](https://docs.rsshub.app/) 路由当作普通 RSS 订阅：

```
{实例域名}{路由}
例如：https://rsshub.app/zhihu/hotlist
```

## 产品入口

1. **首次本地引导**（`/onboarding/feeds`）：按兴趣分类批量加入精选 RSS + RSSHub 热门路由。
2. **订阅页**：
   - 「添加链接」支持完整 URL 或以 `/` 开头的 RSSHub 路由；
   - 「精选源库」可搜索知乎热榜、B 站排行、GitHub Trending 等。
3. **设置 → 功能与阅读习惯 → RSSHub**：切换官方或公共实例，也可填自建地址。

公共实例列表见官方文档 [Public Instances](https://docs.rsshub.app/guide/instances.html)。公共实例可能限流或临时不可用，重要订阅建议自建。
