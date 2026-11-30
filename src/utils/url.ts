export function getSafeExternalUrl(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function extractZhihuRedirectTarget(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.hostname === 'link.zhihu.com') {
      const target = parsed.searchParams.get('target');
      const safe = getSafeExternalUrl(target);
      if (safe) return safe;
    }
  } catch {
    // Ignore non-URL inputs and keep raw string.
  }
  return raw;
}

export function sanitizeNavigationUrlForLog(
  raw: string | null | undefined,
): string {
  if (!raw) return '[empty-url]';
  try {
    const parsed = new URL(raw.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) return '[non-web-url]';
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '[invalid-url]';
  }
}

const FEED_PATH_HINTS = [
  /\/feed\/?$/i,
  /\/rss\/?$/i,
  /\/atom\/?$/i,
  /\/feed\.xml$/i,
  /\/rss\.xml$/i,
  /\/atom\.xml$/i,
  /\/index\.xml$/i,
  /\/feed\.json$/i,
  /\.(rss|atom|xml)$/i,
];

export function isLikelyFeedUrl(raw: string | null | undefined): boolean {
  const safe = getSafeExternalUrl(raw);
  if (!safe) return false;
  try {
    const parsed = new URL(safe);
    if (FEED_PATH_HINTS.some((pattern) => pattern.test(parsed.pathname))) {
      return true;
    }
    if (
      parsed.hostname.startsWith('feeds.') ||
      parsed.hostname.startsWith('rss.')
    ) {
      return true;
    }
    return parsed.searchParams.has('feed') || parsed.searchParams.has('rss');
  } catch {
    return false;
  }
}

export function extractFeedSubscriptionUrl(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^feed:\/\//i.test(trimmed)) {
    const remainder = trimmed.slice('feed://'.length);
    const candidate = /^https?:\/\//i.test(remainder)
      ? remainder
      : `https://${remainder}`;
    return getSafeExternalUrl(candidate);
  }
  if (/^feed:https?:\/\//i.test(trimmed)) {
    return getSafeExternalUrl(trimmed.slice('feed:'.length));
  }
  if (isLikelyFeedUrl(trimmed)) {
    return getSafeExternalUrl(trimmed);
  }
  return null;
}

export function isExpoInternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('exp://') ||
    trimmed.startsWith('exps://') ||
    trimmed.includes('expo-development-client')
  ) {
    return true;
  }
  return false;
}

export function parseRichContentDevelopmentUrl(
  url: string | null | undefined,
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  let candidate: string;
  if (/^(zfeed|zhihu--):\/\//i.test(trimmed)) {
    candidate = trimmed.replace(/^(zfeed|zhihu--):\/\//i, '');
  } else if (trimmed.startsWith('/')) {
    candidate = trimmed;
  } else {
    return null;
  }
  if (!candidate.startsWith('/dev/rich-content')) return null;
  const hashIndex = candidate.indexOf('#');
  const withoutHash =
    hashIndex >= 0 ? candidate.slice(0, hashIndex) : candidate;
  const queryIndex = withoutHash.indexOf('?');
  const pathname = (
    queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash
  ).replace(/\/+$/, '');
  if (
    pathname !== '/dev/rich-content' &&
    !pathname.startsWith('/dev/rich-content/')
  ) {
    return null;
  }
  if (pathname !== '/dev/rich-content/prototype' || queryIndex < 0) {
    return pathname;
  }
  const rawSearch = withoutHash.slice(queryIndex + 1);
  for (const part of rawSearch.split('&')) {
    if (!part) continue;
    const eqIndex = part.indexOf('=');
    const rawKey = eqIndex >= 0 ? part.slice(0, eqIndex) : part;
    if (rawKey !== 'caseId' || eqIndex < 0) continue;
    const rawValue = part.slice(eqIndex + 1);
    try {
      const decoded = decodeURIComponent(rawValue.replace(/\+/g, ' '));
      if (/^[A-Za-z0-9_-]{1,64}$/.test(decoded)) {
        return `${pathname}?caseId=${decoded}`;
      }
    } catch {
      return pathname;
    }
    return pathname;
  }
  return pathname;
}

function normalizeInternalRoute(
  pathname: string,
  search: string,
): string | null {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  if (normalizedPath.startsWith('/dev/')) return null;

  if (normalizedPath === '/article' || normalizedPath.startsWith('/article/')) {
    const id = normalizedPath.slice('/article/'.length);
    if (!id) return null;
    return `/article/${encodeURIComponent(decodeURIComponentSafe(id))}`;
  }

  if (normalizedPath === '/feed' || normalizedPath.startsWith('/feed/')) {
    const id = normalizedPath.slice('/feed/'.length);
    if (!id) return null;
    return `/feed/${encodeURIComponent(decodeURIComponentSafe(id))}`;
  }

  if (normalizedPath === '/subscribe') {
    const params = new URLSearchParams(search);
    const subscribeTarget = getSafeExternalUrl(params.get('url'));
    if (subscribeTarget) {
      return `/(tabs)/subscriptions?subscribeUrl=${encodeURIComponent(subscribeTarget)}`;
    }
    return '/(tabs)/subscriptions';
  }

  const allowedExact = new Set([
    '/(tabs)',
    '/(tabs)/subscriptions',
    '/(tabs)/profile',
    '/sources',
    '/sources/configure',
    '/opml',
    '/starred',
    '/search',
    '/history',
    '/about',
    '/releases',
    '/export-content',
    '/settings',
    '/settings/appearance',
    '/settings/app-icon',
    '/settings/filter',
    '/settings/features',
    '/settings/diagnostics',
  ]);
  if (allowedExact.has(normalizedPath)) {
    return `${normalizedPath}${search}`;
  }
  return null;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseAppUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/')) {
    const queryIndex = trimmed.indexOf('?');
    const hashIndex = trimmed.indexOf('#');
    const endPath =
      queryIndex >= 0
        ? queryIndex
        : hashIndex >= 0
          ? hashIndex
          : trimmed.length;
    const endQuery = hashIndex >= 0 ? hashIndex : trimmed.length;
    const path = trimmed.slice(0, endPath);
    const search =
      queryIndex >= 0 && queryIndex < endQuery
        ? trimmed.slice(queryIndex, endQuery)
        : '';
    return normalizeInternalRoute(path, search);
  }

  if (/^feed:/i.test(trimmed)) {
    const feedUrl = extractFeedSubscriptionUrl(trimmed);
    if (feedUrl) {
      return `/(tabs)/subscriptions?subscribeUrl=${encodeURIComponent(feedUrl)}`;
    }
    return null;
  }

  if (/^(zfeed|zhihu--):\/\//i.test(trimmed)) {
    try {
      const normalized = trimmed.replace(
        /^(zfeed|zhihu--):\/\//i,
        'https://app.local/',
      );
      const parsed = new URL(
        normalized.replace('https://app.local//', 'https://app.local/'),
      );
      return normalizeInternalRoute(parsed.pathname, parsed.search);
    } catch {
      return null;
    }
  }

  const feedUrl = extractFeedSubscriptionUrl(trimmed);
  if (feedUrl) {
    return `/(tabs)/subscriptions?subscribeUrl=${encodeURIComponent(feedUrl)}`;
  }

  return null;
}

export const parseZhihuUrl = parseAppUrl;
