# Inoreader Cookie 路径接入方案

面向 **Free / 非 Pro** 用户：不注册 Inoreader App、不走 OAuth / Google Reader 官方 API，用网页登录 Cookie 完成「浏览订阅 → 同步正文 → 回写已读/星标 → 保持登录态」。

证据来自 2026-11-30 对 `www.inoreader.com` 的 CDP 实测（已登录 Free 账号）。本文只记录可复现的协议与 ZFeed 落地设计；真实 Cookie、邮箱、密码不得写入源码、fixture、日志或遥测。

仓库里现有 `src/rss/providers/inoreaderProvider.ts` 仍是 **Bearer Token + `/reader/api/0`** 预备实现，适合 Pro / 自建 GReader 端点。Cookie 路径是并行能力，落地时按凭据形态分流，不要删掉 Token 路径。

---

## 1. 结论

| 能力 | Free Cookie 路径 | 官方 `/reader/api/0` |
| --- | --- | --- |
| 登录 | WebView 登录，拿 `al` / `ssid` | OAuth / 手动 Access Token（需 Pro App） |
| 订阅列表 | `GET /reader/subscriptions/export` → OPML 200 | `subscription/list`（仅 Cookie → 403 `AppId required`） |
| 文章正文 | OPML 得到 `xmlUrl` 后走 **本地 RSS 拉取**（复用 `localProvider`） | `stream/contents/...` |
| 已读回写 | xajax `read_article` | `edit-tag` |
| 星标回写 | xajax `set_fav` | `edit-tag` |
| 未读/aid 对齐（可选） | xajax `print_articles` HTML/`data-aid` | stream categories |

**产品形态**：WebView Cookie 登录 + OPML 同步订阅 + 本地 RSS 拉正文 + xajax 回写已读/星标。可选用 `print_articles` 补齐 Inoreader 侧 `aid` 与未读态。

---

## 2. 官方 API 为何不可用（Free）

实测（同一登录 Cookie）：

| 请求 | 结果 |
| --- | --- |
| `GET /reader/api/0/user-info` + Cookie | **403** `AppId required! Contact app developer. See https://inoreader.dev` |
| `GET /reader/api/0/subscription/list?output=json` + Cookie | 同上 |
| `GET /reader/atom/user/-/state/com.google/reading-list` + Cookie | 同上 |
| 任意假 `AppId` 头 | 仍失败（incorrect / required） |
| 偏好设置 → 开发者 API | Free 仅「升级到 Pro」，无法注册 App |

因此 **不能** 用「网页登录拿 Cookie，再调 GReader API」凑合；Cookie 只能驱动网站自身的 OPML 导出与 xajax。

---

## 3. 登录与 Cookie

### 3.1 网页登录（已实测）

- 入口：`GET https://www.inoreader.com/login`
- 表单：`#login_form` → `POST /login`，`application/x-www-form-urlencoded`

```
warp_action=login
username=<email>
password=<password>
remember_me=on
ohp=<约 54 字节防伪字段>
sendback=
ie=
it=
context=
```

成功后文档落到已登录主页（订阅树可见）。`ohp` 来自登录页，ZFeed **不要**自己拼表单；用 **应用内 WebView** 让用户完成登录，再读 Cookie。

### 3.2 Cookie 清单

| Cookie | httpOnly | 生命周期 | 作用 |
| --- | --- | --- | --- |
| **`al`** | 是 | 持久、Secure、SameSite=Lax，domain `.www.inoreader.com`，约 64 字节 | **登录凭证** |
| **`ssid`** | 是 | 会话级，约 32 字节 | 会话 ID |
| `bsid` | 否 | 持久 | 浏览器侧会话 |
| `cookie_consent` | 否 | 持久 | 同意 |
| `feed_params` / `client_os` / `device_type` 等 | 否 | 持久 | UI 偏好 |

`document.cookie` **读不到** `al` / `ssid`。RN 必须用 `@preeternal/react-native-cookie-manager`（项目已依赖，见 `docs/suisuinian.md`）从 WebView 存储同步 HttpOnly Cookie。

### 3.3 ZFeed 登录态获取

对齐知乎登录模式（概念，不是复制文件）：

1. `sources/configure` 对 Inoreader 提供「网页登录」入口，打开 `https://www.inoreader.com/login`（应用内 WebView）。
2. 导航到已登录页面（例如根路径出现订阅树，或 URL 离开 `/login`）后，用 CookieManager 读取 `https://www.inoreader.com` 下的 Cookie。
3. 至少要求存在非空 **`al`**；建议同时保留 `ssid`。
4. 将 `Cookie` 请求头字符串（或结构化 `{ al, ssid, ... }`）写入 SecureStore：`zfeed-cred-<accountId>`，字段见 §6。
5. 退出 / 删除账号时：清 SecureStore + CookieManager 清除 `inoreader.com` Cookie。

登录态探活：带 Cookie 请求 OPML 导出；`200` 且 body 含 `<opml` → 有效；`302` 到 login 或非 OPML → `needs_auth`。

---

## 4. 网页私有接口清单（已冻结）

### 4.1 订阅导出（P0，已通）

```
GET https://www.inoreader.com/reader/subscriptions/export
Cookie: al=…; ssid=…
```

| 项 | 实测 |
| --- | --- |
| 状态 | **200** |
| `Content-Type` | OPML / XML |
| 体量示例 | ~12 KB，**89** 个 `<outline>`，其中 **37** 个带 `xmlUrl`（其余为文件夹） |
| 结构 | 标准 OPML 2.0：文件夹 outline 无 `xmlUrl`，子节点 `type="rss"` 带 `xmlUrl` / `htmlUrl` / `text` |

`?output=opml` 与无 query 行为一致。仓库已有 `parseOpml`（`src/rss/opml.ts`），可直接吃这份 XML。

**不要**把 OPML URL 当公开 API 宣传；它依赖登录 Cookie，且 Inoreader 可能随时改路径。

### 4.2 xajax 传输约定（P0）

```
POST https://www.inoreader.com/?xjxfun=<name>
Content-Type: application/x-www-form-urlencoded; charset=UTF-8
Cookie: al=…; ssid=…
X-Requested-With: XMLHttpRequest   # 网页有；是否强制未做负向验证，实现时带上

xjxfun=<name>
xjxr=<毫秒时间戳>
xjxargs[]=<arg0>
xjxargs[]=<arg1>
…
```

参数编码（xajax 习惯）：

| 前缀 | 含义 | 示例 |
| --- | --- | --- |
| （无 / JSON） | 对象或字符串，常直接 URL 编码 JSON | `%7B%22aid%22…` |
| `N` | 数字 | `N1`、`N0`、`N51331299372` |
| `S` | 字符串 | `S51331500698` |
| `B` | 布尔 | `Bfalse`、`Btrue` |

成功响应多为：

```json
{ "xjxobj": [ { "cmd": "jc", "func": "…", "data": […] }, … ] }
```

空成功可见 `{"xjxobj":[]}`（`set_fav`）。

### 4.3 标记已读：`read_article`（P0，已通）

页面包装：`xajax_read_article` / `read_article(id, multiple_type, params, …)`。

单篇打开 / 标已读（CDP 捕获）：

```
xjxfun=read_article
xjxr=<ms>
xjxargs[]={"51331500698":2}     // key=aid（字符串数字），value=2 表示已读动作
xjxargs[]=N0                    // multiple_type
xjxargs[]={                     // feed_params 快照（可精简，见下）
  "view_unread":"0",
  "filter_type":"all_articles",
  "filter_id":-3,
  "articles_order":"0",
  "view_style":"4",
  …
  "current_feed_ids":["444","2355",…],
  "last_load_date":1796022060.84901
}
```

实现建议（P0 最小集）：

- 表单键名必须是字面量 `xjxargs[]=`（不要用 `URLSearchParams`，否则会变成 `xjxargs%5B%5D=` 并触发 `read_article` 400）
- `xjxargs[0]`：`JSON.stringify({ [aid]: 2 })`
- `xjxargs[1]`：`N0`
- `xjxargs[2]`：至少带 `filter_type: "all_articles"`、`filter_id: -3`
- `xjxargs[3]`、`xjxargs[4]`：字面量 `*`（对应 `do_not_ask` / `unread` 缺省）；缺少这两项时外站请求会 400

全部标已读走 `id === false` 分支（`xajax_read_article(false, …)`），参数更重，**P1** 再冻。

### 4.4 星标：`set_fav`（P0，已通）

```
xjxfun=set_fav
xjxr=<ms>
xjxargs[]=S<aid>                // 或偶发 N<aid>；实现统一用 S<aid>
xjxargs[]=N1                    // 1=加星，0=取消
xjxargs[]={"progress":"","undo":0}   // 取消时 progress 可为 null
```

响应：`{"xjxobj":[]}`，HTTP 200。

页面 JS：`set_fav(id, new_state, undo)` → 最终 `xajax_set_fav(id, set, params)`。

### 4.5 文章列表 / aid：`print_articles`（P1，已通）

页面包装：`print_articles(num, offset, start_from_date)` → `xajax_print_articles`。

滚动触发示例参数：

```
xjxargs[]=Bfalse
xjxargs[]=[aid,aid,…]           // 已展示的 aid 列表（JSON 数组）
xjxargs[]={ …feed_params… }     // 含 current_feed_ids、last_load_date、filter_*
```

| 项 | 实测 |
| --- | --- |
| 状态 | 200 |
| 响应体 | ~585 KB，`xjxobj` 内含 `set_seen_ids`、插入 HTML 等 |
| DOM 属性（列表项 `.ar[data-aid]`） | 见下表 |

列表项关键属性（实测样例）：

| 属性 | 含义 |
| --- | --- |
| `data-aid` | Inoreader **文章数字 ID**（回写已读/星标用） |
| `data-oid` | 短 hash，对应网页 URL `/article/<oid>-` |
| `data-fid` | Inoreader **订阅/源数字 ID**（与 OPML 无直接字段，需映射表） |
| `data-suid` | 订阅用户侧 ID |
| `data-read` | `0` / `1` |
| `data-fav` | `0` / `1` |
| 链接 | 原文 `href`（外链） |

`print_articles` 适合：补齐 `aid`、同步远端未读/星标、做 fid↔feed 映射。P0 **可以不做**；本地 RSS 先按 link/guid 存文，回写前再解析或懒加载 aid。

### 4.6 其它相关 xajax（未逐条打通，供 P1/P2）

页面全局存在大量 `xajax_*` 包装，与订阅/状态相关的包括（名称来自页面枚举，**参数未全部冻结**）：

| 函数名 | 预期用途 | 优先级 |
| --- | --- | --- |
| `save_subscription` / `delete_subscription` / `change_subscription_status` | 增删改订阅 | P1 |
| `download_opml_backup` / `catalog_opml_actions` / `delete_opml_import` | OPML 备份/导入 | P2（已有 GET export） |
| `edit_subscription_folders` / `delete_folder` / `change_folder_visibility` | 文件夹 | P2 |
| `do_bulk_subscription_operation` | 批量订阅操作 | P2 |
| `clear_recently_read` | 清最近已读 | P2 |
| `checksum` | 列表校验/增量 | P2 |
| `get_rss_feed` | 可能返回源信息 | 调研 |

P0 **订阅增删** 可先做「仅本地 + 下次 OPML 对账」，或引导用户去网页操作；远程 subscribe 等参数冻结后再接。

### 4.7 明确不可用（仅 Cookie）

- `/reader/api/0/*`
- `/reader/atom/*`
- 任意「伪造 AppId」绕过

---

## 5. ZFeed 架构设计

### 5.1 混合同步流水线

```
┌─────────────────┐     Cookie      ┌──────────────────────────────┐
│ WebView 登录     │ ───────────────►│ SecureStore cookieHeader     │
└─────────────────┘                 └──────────────┬───────────────┘
                                                   │
                     ┌─────────────────────────────┼─────────────────────────────┐
                     ▼                             ▼                             ▼
            GET …/subscriptions/export      本地 RSS 拉取（按 xmlUrl）     POST ?xjxfun=…
            parseOpml → upsertFeed          复用 local 解析/清洗            read_article / set_fav
                     │                             │                             │
                     └────────────► SQLite rssRepository ◄───────────────────────┘
                                   （feeds / articles / isRead / isStarred）
```

可选 P1：

```
print_articles → 解析 data-aid / data-read / data-fav / 原文 href
              → 按 link（或 oid）对齐本地 article.remoteId = aid
              → 可选 syncRemoteFlags
```

### 5.2 Provider 分流

`inoreaderProvider` 内部按凭据选择后端：

| 凭据 | 模式 | 行为 |
| --- | --- | --- |
| `accessToken` 非空 | **api**（现有） | `/reader/api/0` + Bearer；适合 Pro / FreshRSS |
| `cookieHeader`（或 `al`）非空且无 Token | **cookie**（本文） | OPML + 本地 RSS + xajax |
| 两者皆空 | `needs_auth` | 配置页引导登录或填 Token |

`meta` 文案区分：「Cookie 网页登录（Free）」与「GReader / Token（Pro / 自建）」。

### 5.3 与 `FeedSourceProvider` 的映射

| 方法 | Cookie 模式实现 |
| --- | --- |
| `testConnection` | OPML GET；成功则 `ok`，可用 OPML `<title>` 或占位用户名 |
| `syncAll` | OPML → upsert feeds；对每个 `xmlUrl` 并发拉 RSS（复用 local 的 fetch/parse，限制并发）；写 articles；**默认不**覆盖本地已读（除非跑过 aid 对齐） |
| `syncFeed` | 单源 RSS 拉取 |
| `subscribe` / `unsubscribe` | P0：只改本地 + 标记「待远端」；P1：xajax `save_subscription` / `delete_subscription` |
| `setReadState` | 本地立刻更新；有 `remoteId`(aid) 则 `read_article`；无 aid 则入队，待对齐后补发 |
| `setStarredState` | 同上，调 `set_fav` |

### 5.4 aid ↔ 本地文章映射

Inoreader `aid` 与 RSS `guid` **不是**同一体系。推荐对齐键优先级：

1. **原文 URL**（规范化后的 `link`）——列表 DOM / `print_articles` HTML 都有外链  
2. `data-oid` ↔ 网页路径 `/article/<oid>`（仅网页打开时有用）  
3. 标题 + 发布时间模糊匹配（最后手段，易误伤）

存储：

- `RssArticle.remoteId` = Inoreader `aid` 字符串（cookie 模式约定）
- 可选后续加 `remoteExtra` / 独立表存 `fid`、`oid`（P1，若类型扩展成本低）

无 `remoteId` 时：本地已读/星标仍生效；远端回写进队列，在下次 `print_articles` 或打开详情解析到 aid 后重试。

### 5.5 feed id 映射

OPML 只有 `xmlUrl`，xajax `feed_params.current_feed_ids` / `data-fid` 是数字。P0 回写可不传完整 `current_feed_ids`。P1 若必须：

- 从 `print_articles` HTML 收集 `data-fid` + 原文域名/标题，或  
- 再抓一版订阅树接口（若存在稳定 JSON）写入 `RssFeed.remoteId = String(fid)`

---

## 6. 凭据与安全

### 6.1 `SourceCredentials` 扩展

```ts
export interface SourceCredentials {
  accessToken?: string;
  refreshToken?: string;
  appId?: string;
  appKey?: string;
  expiresAt?: number;
  /** Cookie 模式：完整 Cookie 请求头，例如 "al=…; ssid=…" */
  cookieHeader?: string;
}
```

规则（与 `AGENTS.md` 一致）：

- 只进 SecureStore `zfeed-cred-<accountId>`
- 禁止写入 Zustand 元数据、日志、Toast、telemetry
- UI 只显示「已登录 / 需重新登录」，不展示 Cookie 片段

### 6.2 请求头组装

```ts
headers: {
  Cookie: credentials.cookieHeader!,
  Accept: 'application/json, text/xml, */*',
  'X-Requested-With': 'XMLHttpRequest',
  'User-Agent': 'ZFeed/…', // 与 local RSS 拉取可共用产品 UA
}
```

OPML 用 `Accept: text/x-opml, application/xml, text/xml, */*`。

### 6.3 会话失效

- OPML 或 xajax 返回登录页 HTML、`401/403`、或明确未登录 → `authStatus = 'needs_auth'`，提示重新 WebView 登录
- 不自动用邮箱密码静默登录（无 `ohp`、且不应存密码）

---

## 7. UI / 配置页

`src/app/sources/configure.tsx` 现状偏 Token + AppId/AppKey。Cookie 路径改动：

1. Inoreader 增加模式切换或默认：**网页登录（推荐 Free）** / **Access Token（Pro / 自建）**
2. 网页模式：主按钮「登录 Inoreader」→ WebView；成功后展示账号名/「Cookie 已保存」与「重新登录」「退出」
3. Token 模式：保留现有 Token / AppId / AppKey / baseUrl（FreshRSS）
4. `testConnection` 按模式调用

徽章文案建议：`预备接入` → Cookie 模式落地后改为 `Cookie 同步` 或 `网页登录`。

---

## 8. 实现分期

### P0（可交付 Free 闭环）

1. `SourceCredentials.cookieHeader` + SecureStore 读写（已有 save/load 管道）
2. Inoreader WebView 登录页 + CookieManager 导出 `al`/`ssid`
3. Cookie 客户端：OPML GET、`xajaxPost(fun, args)`
4. `inoreaderProvider` cookie 分支：`testConnection` / `syncAll` / `syncFeed` / `setReadState` / `setStarredState`
5. 正文：按 OPML `xmlUrl` 走现有 RSS 解析（共享 local 拉取逻辑，避免复制粘贴过大）
6. 配置页 Free 登录入口；无 aid 时本地状态仍可用，回写跳过并记 pending
7. 单测：OPML fixture、xajax body 编码、凭据分流；**禁止**真实 Cookie fixture

### P1

1. `print_articles` 解析 → aid/未读/星标对齐  
2. pending 回写队列  
3. 远程 subscribe/unsubscribe（冻 `save_subscription` / `delete_subscription` 参数后）  
4. 精简 `read_article` 的 `feed_params` 最小必填集（用 ego 再验一次）

### P2

1. 全部标已读、文件夹、OPML 备份类 xajax  
2. `checksum` 增量  
3. 与官方 API 模式在 UI 上的清晰互斥说明  
4. 监控 Inoreader 改版（OPML 路径或 xajax 改名）的降级文案

---

## 9. 风险与约束

| 风险 | 应对 |
| --- | --- |
| 非官方协议，随时变更 | 集中封装 `inoreaderCookieClient.ts`；失败时明确「需更新适配」 |
| ToS / 账号风控 | 个人客户端、合理频率、产品 UA；不做批量爬取 |
| aid 缺失导致无法回写 | 本地优先；P1 对齐；UI 可提示「未关联远端文章」 |
| HttpOnly 只能原生读 | 开发构建，不能靠 Expo Go（已有说明） |
| `print_articles` 响应巨大 | 仅 P1、限频、只解析属性不存整页 HTML |
| 与 Token 模式混淆 | 凭据互斥 + 配置页分模式 |

---

## 10. 验证清单（落地时）

1. Free 账号 WebView 登录 → SecureStore 有 `cookieHeader`，无明文密码  
2. `testConnection` → OPML 200，订阅数与网页一致量级  
3. `syncAll` → SQLite 出现对应 feeds/articles，正文可打开  
4. 对已对齐 `remoteId` 的文章：标已读 / 加星 → 网页端状态一致  
5. 清除 Cookie / 过期 → `needs_auth`，重新登录恢复  
6. Token 模式回归：原有 `tests/rssProviders.test.ts` 仍通过  
7. `npm run check`

---

## 11. 关键文件（建议）

| 路径 | 职责 |
| --- | --- |
| `docs/INOREADER_COOKIE.md` | 本文 |
| `src/rss/providers/inoreaderCookieClient.ts` | OPML + xajax 编解码与请求 |
| `src/rss/providers/inoreaderProvider.ts` | api / cookie 分流 |
| `src/types/rss.ts` | `cookieHeader` |
| `src/app/sources/configure.tsx` + 登录 WebView 路由 | Free 登录 UX |
| `src/rss/providers/localProvider.ts` 或共享 `fetchFeed.ts` | 正文拉取复用 |
| `tests/inoreaderCookieClient.test.ts` | 编码与 OPML fixture |

实现前若需再冻参数：用 ego 对 `save_subscription`、最小 `feed_params`、`read_article(false, …)` 各打一轮，把结果追加到本文 §4。

---

## 12. 实现状态（`feat/inoreader-cookie`）

P0 已在分支落地：

- `SourceCredentials.cookieHeader`
- `inoreaderCookieClient.ts` / `inoreaderSession.ts`
- `inoreaderProvider` 按 Token / Cookie 分流；Cookie 模式 OPML + `localProvider` 拉正文 + xajax 已读/星标
- `sources/inoreader-login` WebView 登录；`configure` 支持 Free 网页登录与 Token 双模式
- 单测：`tests/inoreaderCookieClient.test.ts` 与 provider cookie 用例

仍属 P1：`print_articles` aid 对齐、远端 subscribe xajax、未读态双向同步。
