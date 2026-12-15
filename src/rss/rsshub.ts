/** RSSHub 公共/自建实例接入辅助。文档：https://docs.rsshub.app/zh/guide/ */

export const DEFAULT_RSSHUB_INSTANCE = 'https://rsshub.app';

export const PUBLIC_RSSHUB_INSTANCES: readonly {
  url: string;
  label: string;
  region: string;
}[] = [
  { url: 'https://rsshub.app', label: '官方', region: 'US' },
  { url: 'https://rsshub.rssforever.com', label: 'rssforever', region: 'AE' },
  { url: 'https://hub.slarker.me', label: 'Slarker', region: 'US' },
  { url: 'https://rsshub.pseudoyu.com', label: 'pseudoyu', region: 'FR' },
  { url: 'https://rsshub.ktachibana.party', label: 'KTachibana', region: 'US' },
  { url: 'https://rss.owo.nz', label: 'owo', region: 'DE' },
];

export function normalizeRsshubInstance(baseUrl?: string | null): string {
  const trimmed = (baseUrl || DEFAULT_RSSHUB_INSTANCE).trim();
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password
    ) {
      return DEFAULT_RSSHUB_INSTANCE;
    }
    return (
      `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` || parsed.origin
    );
  } catch {
    return DEFAULT_RSSHUB_INSTANCE;
  }
}

export function isOfficialRsshubUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname.replace(/\.$/, '') === 'rsshub.app'
    );
  } catch {
    return false;
  }
}

export const OFFICIAL_RSSHUB_FORBIDDEN =
  'HTTP 403：RSSHub 官方实例拒绝访问。请配置自有 RSSHub 实例，或使用原站 RSS。';

/** Remap only URLs on the original public host. Do not move credentials. */
export function remapOfficialRsshubFeed(
  feedUrl: string,
  instance: string,
): string | null {
  const base = normalizeRsshubInstance(instance);
  if (!isOfficialRsshubUrl(feedUrl) || isOfficialRsshubUrl(base)) return null;
  const feed = new URL(feedUrl);
  if (feed.username || feed.password || feed.search || feed.pathname === '/')
    return null;
  return buildRsshubFeedUrl(feed.pathname, base);
}

/** 把 RSSHub 路由拼成完整订阅 URL。route 形如 `/zhihu/hotlist`。 */
export function buildRsshubFeedUrl(
  route: string,
  instanceUrl?: string | null,
): string {
  const instance = normalizeRsshubInstance(instanceUrl);
  const path = route.startsWith('/') ? route : `/${route}`;
  return `${instance}${path}`;
}

export function isRsshubRoute(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const url = new URL(trimmed);
    return /rsshub/i.test(url.hostname) || url.pathname.length > 1;
  } catch {
    return false;
  }
}

/**
 * 用户输入可能是完整 URL、RSSHub 路由，或「实例 + 路由」。
 * 返回可用于订阅的 http(s) URL。
 */
export function resolveUserFeedInput(
  input: string,
  instanceUrl?: string | null,
): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.startsWith('/')) {
    return buildRsshubFeedUrl(raw, instanceUrl);
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // fall through
  }
  // 允许省略协议的 rsshub.app/xxx
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(raw)) {
    try {
      return new URL(`https://${raw}`).toString();
    } catch {
      return null;
    }
  }
  return null;
}
