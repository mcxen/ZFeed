import axios from 'axios';

export const DEFAULT_INOREADER_BASE_URL = 'https://www.inoreader.com';
export const INOREADER_OPML_EXPORT_PATH = '/reader/subscriptions/export';
export const REQUEST_TIMEOUT_MS = 20_000;

export type InoreaderAuthMode = 'api' | 'cookie' | 'none';

export type XajaxArg =
  | string
  | number
  | boolean
  | Record<string, unknown>
  | unknown[];

export function resolveInoreaderAuthMode(
  credentials:
    | { accessToken?: string; cookieHeader?: string }
    | null
    | undefined,
): InoreaderAuthMode {
  if (credentials?.accessToken?.trim()) return 'api';
  if (credentials?.cookieHeader?.trim()) return 'cookie';
  return 'none';
}

export function requireCookieHeader(
  credentials: { cookieHeader?: string } | null | undefined,
): string {
  const header = credentials?.cookieHeader?.trim();
  if (!header) {
    throw new Error('缺少 Inoreader 登录 Cookie，请先完成网页登录');
  }
  if (!/(?:^|;\s*)al=/i.test(header)) {
    throw new Error('Inoreader Cookie 无效（缺少 al），请重新登录');
  }
  return header;
}

export function normalizeInoreaderBaseUrl(baseUrl?: string | null): string {
  return (baseUrl || DEFAULT_INOREADER_BASE_URL).trim().replace(/\/+$/, '');
}

export function buildCookieRequestHeaders(
  cookieHeader: string,
  accept = 'application/json, text/xml, */*',
): Record<string, string> {
  return {
    Cookie: cookieHeader,
    Accept: accept,
    'X-Requested-With': 'XMLHttpRequest',
    'User-Agent': 'ZFeed/0.1.0 (RSS Reader; +https://github.com/mcxen/ZFeed)',
  };
}

/**
 * xajax 参数编码：数字 → N…，布尔 → B…，字符串原样（可含 S 前缀），对象/数组 → JSON。
 */
export function encodeXajaxArg(value: XajaxArg): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `N${value}`;
  }
  if (typeof value === 'boolean') {
    return `B${value}`;
  }
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * 组装 xajax 表单。键名必须保留字面量 `xjxargs[]`：
 * `URLSearchParams` 会把 `[]` 编成 `%5B%5D`，Inoreader 的 `read_article` 会直接 400。
 */
export function buildXajaxBody(fun: string, args: readonly XajaxArg[]): string {
  const parts = [
    `xjxfun=${encodeURIComponent(fun)}`,
    `xjxr=${encodeURIComponent(String(Date.now()))}`,
  ];
  for (const arg of args) {
    parts.push(`xjxargs[]=${encodeURIComponent(encodeXajaxArg(arg))}`);
  }
  return parts.join('&');
}

export function isInoreaderOpmlBody(body: string): boolean {
  const trimmed = body.trim();
  if (!trimmed) return false;
  if (/<opml\b/i.test(trimmed)) return true;
  return false;
}

export function looksLikeInoreaderLoginHtml(body: string): boolean {
  const lower = body.slice(0, 4000).toLowerCase();
  return (
    lower.includes('id="login_form"') ||
    lower.includes('warp_action=login') ||
    (lower.includes('/login') && lower.includes('password'))
  );
}

export async function fetchInoreaderOpml(
  baseUrl: string,
  cookieHeader: string,
): Promise<string> {
  const root = normalizeInoreaderBaseUrl(baseUrl);
  const response = await axios.get<string>(
    `${root}${INOREADER_OPML_EXPORT_PATH}`,
    {
      timeout: REQUEST_TIMEOUT_MS,
      responseType: 'text',
      transformResponse: [
        (data: unknown) =>
          typeof data === 'string' ? data : String(data ?? ''),
      ],
      headers: buildCookieRequestHeaders(
        cookieHeader,
        'text/x-opml, application/xml, text/xml, */*',
      ),
      maxRedirects: 5,
      validateStatus: (status) => status >= 200 && status < 400,
    },
  );

  if (response.status >= 300 && response.status < 400) {
    throw new Error('Inoreader 登录已失效，请重新网页登录');
  }

  const finalUrl =
    (response.request as { responseURL?: string } | undefined)?.responseURL ||
    '';
  if (/\/login\b/i.test(finalUrl)) {
    throw new Error('Inoreader 登录已失效，请重新网页登录');
  }

  const body = response.data ?? '';
  if (looksLikeInoreaderLoginHtml(body) || !isInoreaderOpmlBody(body)) {
    throw new Error('Inoreader 登录已失效，请重新网页登录');
  }
  return body;
}

export async function postInoreaderXajax(
  baseUrl: string,
  cookieHeader: string,
  fun: string,
  args: readonly XajaxArg[],
): Promise<unknown> {
  const root = normalizeInoreaderBaseUrl(baseUrl);
  const response = await axios.post<string>(
    `${root}/?xjxfun=${encodeURIComponent(fun)}`,
    buildXajaxBody(fun, args),
    {
      timeout: REQUEST_TIMEOUT_MS,
      responseType: 'text',
      transformResponse: [
        (data: unknown) =>
          typeof data === 'string' ? data : String(data ?? ''),
      ],
      headers: {
        ...buildCookieRequestHeaders(cookieHeader),
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      },
      validateStatus: (status) => status >= 200 && status < 300,
    },
  );

  const body = response.data ?? '';
  if (looksLikeInoreaderLoginHtml(body)) {
    throw new Error('Inoreader 登录已失效，请重新网页登录');
  }

  const trimmed = body.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

/** 最小 feed_params：实测单篇 read_article 可带精简对象；失败时再扩展。 */
export function buildMinimalReadFeedParams(): Record<string, unknown> {
  return {
    view_unread: '0',
    filter_type: 'all_articles',
    filter_id: -3,
    articles_order: '0',
    view_style: '4',
    group_article_list: '0',
    show_saved_group: 0,
    open_original: 0,
  };
}

export async function markInoreaderArticleRead(
  baseUrl: string,
  cookieHeader: string,
  aid: string,
): Promise<void> {
  const id = aid.trim();
  if (!id) return;
  // 网页 xajax_read_article(id, multiple_type, params, do_not_ask, unread)
  // 未传的末两参在线上编码为字面量 `*`；缺省会导致 Cloudflare/服务端 400。
  await postInoreaderXajax(baseUrl, cookieHeader, 'read_article', [
    { [id]: 2 },
    0,
    buildMinimalReadFeedParams(),
    '*',
    '*',
  ]);
}

export async function setInoreaderArticleStarred(
  baseUrl: string,
  cookieHeader: string,
  aid: string,
  isStarred: boolean,
): Promise<void> {
  const id = aid.trim();
  if (!id) return;
  await postInoreaderXajax(baseUrl, cookieHeader, 'set_fav', [
    `S${id}`,
    isStarred ? 1 : 0,
    { progress: isStarred ? '' : null, undo: 0 },
  ]);
}

/** Inoreader 网页文章 aid 为十进制数字字符串。 */
export function isInoreaderArticleAid(remoteId: string | undefined): boolean {
  if (!remoteId) return false;
  return /^\d{6,}$/.test(remoteId.trim());
}
