import axios from 'axios';
import { parseOpml } from '@/rss/opml';
import {
  buildArticleId,
  buildFeedId,
  extractPlainSummary,
  normalizeFeedUrl,
  parseFeedDate,
  resolveSafeHttpUrl,
  sanitizeArticleHtml,
} from '@/rss/parser';
import { rssRepository } from '@/storage/rssRepository';
import type {
  RssArticle,
  RssFeed,
  SourceAccount,
  SourceCredentials,
} from '@/types/rss';
import {
  DEFAULT_INOREADER_BASE_URL,
  fetchInoreaderOpml,
  isInoreaderArticleAid,
  markInoreaderArticleRead,
  normalizeInoreaderBaseUrl,
  requireCookieHeader,
  resolveInoreaderAuthMode,
  setInoreaderArticleStarred,
} from './inoreaderCookieClient';
import { enqueueInoreaderReadSync } from './inoreaderReadSync';
import { localProvider } from './localProvider';
import type {
  ConnectionTestResult,
  FeedSourceProvider,
  SubscribeOptions,
  SyncResult,
} from './types';

export { DEFAULT_INOREADER_BASE_URL };

const REQUEST_TIMEOUT_MS = 15_000;
/** Cookie 模式拉本地 RSS：提高并发，避免刷新长时间卡住。 */
const COOKIE_SYNC_CONCURRENCY = 8;
/** 单源超时；超时计失败并继续，避免一个慢源拖死整次同步。 */
const COOKIE_FEED_TIMEOUT_MS = 12_000;
/** 距上次成功拉取不足该时间的源，普通刷新可跳过。 */
const COOKIE_FEED_FRESH_MS = 15 * 60 * 1000;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} 超时（${Math.round(ms / 1000)}s）`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

interface InoreaderUserInfo {
  userId?: string;
  userName?: string;
  userEmail?: string;
}

interface InoreaderSubscription {
  id?: string;
  title?: string;
  url?: string;
  htmlUrl?: string;
  iconUrl?: string;
  categories?: Array<{ id?: string; label?: string }>;
}

interface InoreaderSubscriptionListResponse {
  subscriptions?: InoreaderSubscription[];
}

interface InoreaderStreamItem {
  id?: string;
  title?: string;
  author?: string;
  published?: number;
  updated?: number;
  categories?: string[];
  canonical?: Array<{ href?: string }>;
  alternate?: Array<{ href?: string }>;
  summary?: { content?: string };
  content?: { content?: string };
  origin?: { streamId?: string; title?: string; htmlUrl?: string };
}

interface InoreaderStreamResponse {
  items?: InoreaderStreamItem[];
}

function getBaseUrl(account: SourceAccount): string {
  return normalizeInoreaderBaseUrl(account.baseUrl);
}

function requireToken(credentials: SourceCredentials | null): string {
  const token = credentials?.accessToken?.trim();
  if (!token) {
    throw new Error('缺少 Inoreader Access Token，请先在数据源设置中配置');
  }
  return token;
}

function requireAuthCredentials(
  credentials: SourceCredentials | null,
): SourceCredentials {
  const mode = resolveInoreaderAuthMode(credentials);
  if (mode === 'none' || !credentials) {
    throw new Error(
      '缺少 Inoreader 凭证：请网页登录（Free）或配置 Access Token（Pro / 自建）',
    );
  }
  return credentials;
}

function buildApiHeaders(
  credentials: SourceCredentials | null,
): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${requireToken(credentials)}`,
  };
  if (credentials?.appId?.trim()) headers.AppId = credentials.appId.trim();
  if (credentials?.appKey?.trim()) headers.AppKey = credentials.appKey.trim();
  return headers;
}

function extractFeedUrl(remoteStreamId: string, explicitUrl?: string): string {
  if (explicitUrl) {
    const normalized = normalizeFeedUrl(explicitUrl);
    if (normalized) return normalized;
  }
  if (remoteStreamId.startsWith('feed/')) {
    return (
      normalizeFeedUrl(remoteStreamId.slice('feed/'.length)) ?? remoteStreamId
    );
  }
  return remoteStreamId;
}

function mapInoreaderItem(
  accountId: string,
  item: InoreaderStreamItem,
  feedMap: Map<string, RssFeed>,
  now: number,
): RssArticle | null {
  const remoteId = item.id?.trim();
  if (!remoteId) return null;
  const streamId = item.origin?.streamId?.trim() || 'feed/unknown';
  const matchedFeed = feedMap.get(streamId);
  const feedId = matchedFeed?.id ?? buildFeedId(extractFeedUrl(streamId));
  const link =
    resolveSafeHttpUrl(
      item.canonical?.[0]?.href || item.alternate?.[0]?.href,
      item.origin?.htmlUrl,
    ) ??
    matchedFeed?.siteUrl ??
    DEFAULT_INOREADER_BASE_URL;
  const rawHtml = item.content?.content || item.summary?.content || '';
  const { html, firstImage } = sanitizeArticleHtml(rawHtml, link);
  const summary =
    extractPlainSummary(item.summary?.content || html) || '点击阅读原文';
  const categories = Array.isArray(item.categories) ? item.categories : [];
  const isRead = categories.some((cat) =>
    cat.endsWith('/state/com.google/read'),
  );
  const isStarred = categories.some((cat) =>
    cat.endsWith('/state/com.google/starred'),
  );
  const labelCategories = categories
    .filter((cat) => cat.includes('/label/'))
    .map((cat) => cat.split('/label/')[1] ?? '')
    .filter(Boolean);

  return {
    accountId,
    id: buildArticleId(feedId, remoteId),
    remoteId,
    feedId,
    feedTitle:
      matchedFeed?.title || item.origin?.title?.trim() || 'Inoreader 订阅',
    feedIconUrl: matchedFeed?.iconUrl,
    folderName: matchedFeed?.folderName,
    guid: remoteId,
    title: item.title?.trim() || '无标题',
    link,
    author: item.author?.trim() || undefined,
    summary,
    contentHtml: html || `<p>${summary}</p>`,
    coverImage: firstImage,
    publishedAt: parseFeedDate(item.published ?? item.updated, now),
    fetchedAt: now,
    isRead,
    isStarred,
    categories: labelCategories,
  };
}

function toErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status) return `HTTP ${error.response.status}`;
    if (error.code === 'ECONNABORTED') return '请求超时';
    return error.message || '网络请求失败';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return 'Inoreader 请求失败';
}

async function testConnectionCookie(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<ConnectionTestResult> {
  const cookieHeader = requireCookieHeader(credentials);
  const opml = await fetchInoreaderOpml(getBaseUrl(account), cookieHeader);
  const entries = parseOpml(opml);
  return {
    ok: true,
    userName: account.userName || account.name || 'Inoreader 用户',
    userEmail: account.userEmail,
    message: `Cookie 登录有效，OPML 含 ${entries.length} 个订阅源`,
  };
}

async function testConnectionApi(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<ConnectionTestResult> {
  const baseUrl = getBaseUrl(account);
  const res = await axios.get<InoreaderUserInfo>(
    `${baseUrl}/reader/api/0/user-info`,
    {
      timeout: REQUEST_TIMEOUT_MS,
      headers: buildApiHeaders(credentials),
    },
  );
  return {
    ok: true,
    userName: res.data.userName || res.data.userEmail || 'Inoreader 用户',
    userEmail: res.data.userEmail,
    message: 'Inoreader / GReader API 连接成功',
  };
}

async function syncAllCookie(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<SyncResult> {
  const cookieHeader = requireCookieHeader(credentials);
  const now = Date.now();
  const opml = await fetchInoreaderOpml(getBaseUrl(account), cookieHeader);
  const entries = parseOpml(opml);
  if (entries.length === 0) {
    return {
      syncedFeeds: 0,
      failedFeeds: 0,
      addedOrUpdatedArticles: 0,
      errors: [],
    };
  }

  const existingBefore = await rssRepository.listFeeds(account.id);
  const existingByUrl = new Map(
    existingBefore.map((feed) => [feed.url, feed] as const),
  );
  const keepUrls = new Set<string>();
  const feeds: RssFeed[] = [];
  for (const entry of entries) {
    keepUrls.add(entry.url);
    const previous = existingByUrl.get(entry.url);
    const feed: RssFeed = {
      accountId: account.id,
      id: previous?.id || buildFeedId(entry.url),
      url: entry.url,
      siteUrl: entry.siteUrl || previous?.siteUrl,
      title: entry.title || previous?.title || entry.url,
      folderName: entry.folderName || previous?.folderName,
      // 保留上次正文拉取时间，供增量刷新跳过新鲜源。
      lastFetchedAt: previous?.lastFetchedAt || 0,
      lastError: previous?.lastError ?? null,
      createdAt: previous?.createdAt || now,
    };
    feeds.push(feed);
    await rssRepository.upsertFeed(feed);
  }

  for (const feed of existingBefore) {
    if (!keepUrls.has(feed.url)) {
      await rssRepository.deleteFeed(account.id, feed.id);
    }
  }

  // 优先刷新更旧的源；刚同步过的可跳过，缩短下拉刷新体感。
  const pendingFeeds = feeds
    .slice()
    .sort(
      (a, b) =>
        (a.lastFetchedAt || 0) - (b.lastFetchedAt || 0) ||
        a.title.localeCompare(b.title),
    )
    .filter((feed) => {
      const last = feed.lastFetchedAt || 0;
      return now - last >= COOKIE_FEED_FRESH_MS;
    });

  const skippedFresh = feeds.length - pendingFeeds.length;
  let cursor = 0;
  let syncedFeeds = skippedFresh;
  let failedFeeds = 0;
  let addedOrUpdatedArticles = 0;
  const errors: Array<{ feedTitle: string; message: string }> = [];

  const workers = Array.from(
    { length: Math.min(COOKIE_SYNC_CONCURRENCY, pendingFeeds.length || 1) },
    async () => {
      while (cursor < pendingFeeds.length) {
        const index = cursor;
        cursor += 1;
        const feed = pendingFeeds[index];
        try {
          const count = await withTimeout(
            localProvider.syncFeed(account, feed, null),
            COOKIE_FEED_TIMEOUT_MS,
            feed.title,
          );
          syncedFeeds += 1;
          addedOrUpdatedArticles += count;
        } catch (error) {
          failedFeeds += 1;
          errors.push({
            feedTitle: feed.title,
            message: toErrorMessage(error),
          });
        }
      }
    },
  );

  if (pendingFeeds.length > 0) {
    await Promise.all(workers);
  }
  return { syncedFeeds, failedFeeds, addedOrUpdatedArticles, errors };
}

async function syncAllApi(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<SyncResult> {
  const baseUrl = getBaseUrl(account);
  const headers = buildApiHeaders(credentials);
  const now = Date.now();

  const subsRes = await axios.get<InoreaderSubscriptionListResponse>(
    `${baseUrl}/reader/api/0/subscription/list?output=json`,
    { timeout: REQUEST_TIMEOUT_MS, headers },
  );

  const subscriptions = subsRes.data?.subscriptions ?? [];
  const feedMap = new Map<string, RssFeed>();
  for (const sub of subscriptions) {
    const remoteId = sub.id?.trim();
    if (!remoteId) continue;
    const feedUrl = extractFeedUrl(remoteId, sub.url);
    const feed: RssFeed = {
      accountId: account.id,
      id: buildFeedId(feedUrl),
      url: feedUrl,
      remoteId,
      siteUrl: resolveSafeHttpUrl(sub.htmlUrl),
      title: sub.title?.trim() || feedUrl,
      iconUrl: resolveSafeHttpUrl(sub.iconUrl, sub.htmlUrl),
      folderName: sub.categories?.[0]?.label?.trim() || undefined,
      lastFetchedAt: now,
      lastError: null,
      createdAt: now,
    };
    feedMap.set(remoteId, feed);
    await rssRepository.upsertFeed(feed);
  }

  const [readingRes, starredRes] = await Promise.all([
    axios.get<InoreaderStreamResponse>(
      `${baseUrl}/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=100`,
      { timeout: REQUEST_TIMEOUT_MS, headers },
    ),
    axios
      .get<InoreaderStreamResponse>(
        `${baseUrl}/reader/api/0/stream/contents/user/-/state/com.google/starred?n=100`,
        { timeout: REQUEST_TIMEOUT_MS, headers },
      )
      .catch(() => ({ data: { items: [] } as InoreaderStreamResponse })),
  ]);

  const mergedMap = new Map<string, RssArticle>();
  for (const rawItem of [
    ...(starredRes.data?.items ?? []),
    ...(readingRes.data?.items ?? []),
  ]) {
    const mapped = mapInoreaderItem(account.id, rawItem, feedMap, now);
    if (mapped) mergedMap.set(mapped.id, mapped);
  }

  const articles = Array.from(mergedMap.values());
  await rssRepository.upsertArticles(account.id, articles, {
    syncRemoteFlags: true,
  });

  return {
    syncedFeeds: feedMap.size,
    failedFeeds: 0,
    addedOrUpdatedArticles: articles.length,
    errors: [],
  };
}

export const inoreaderProvider: FeedSourceProvider = {
  meta: {
    type: 'inoreader',
    name: 'Inoreader',
    badge: 'Cookie / API',
    description:
      'Free 用户可用网页登录 Cookie 同步订阅与回写已读/星标；Pro / 自建 GReader（FreshRSS / Miniflux）可继续使用 Access Token。',
    statusLabel: 'Cookie 或 Token',
    capabilities: {
      supportsDirectFeedSubscribe: true,
      supportsRemoteSync: true,
      supportsRemoteReadState: true,
      supportsRemoteStarState: true,
      requiresCredentials: true,
      supportsCustomEndpoint: true,
    },
  },

  async testConnection(
    account: SourceAccount,
    credentials: SourceCredentials | null,
  ): Promise<ConnectionTestResult> {
    const creds = requireAuthCredentials(credentials);
    const mode = resolveInoreaderAuthMode(creds);
    if (mode === 'cookie') {
      return testConnectionCookie(account, creds);
    }
    return testConnectionApi(account, creds);
  },

  async syncAll(
    account: SourceAccount,
    credentials: SourceCredentials | null,
  ): Promise<SyncResult> {
    const creds = requireAuthCredentials(credentials);
    if (resolveInoreaderAuthMode(creds) === 'cookie') {
      return syncAllCookie(account, creds);
    }
    return syncAllApi(account, creds);
  },

  async syncFeed(
    account: SourceAccount,
    feed: RssFeed,
    credentials: SourceCredentials | null,
  ): Promise<number> {
    const creds = requireAuthCredentials(credentials);
    if (resolveInoreaderAuthMode(creds) === 'cookie') {
      return localProvider.syncFeed(account, feed, null);
    }

    const baseUrl = getBaseUrl(account);
    const headers = buildApiHeaders(creds);
    const now = Date.now();
    const streamId = feed.remoteId || `feed/${feed.url}`;
    const res = await axios.get<InoreaderStreamResponse>(
      `${baseUrl}/reader/api/0/stream/contents/${encodeURIComponent(streamId)}?n=50`,
      { timeout: REQUEST_TIMEOUT_MS, headers },
    );
    const feedMap = new Map([[streamId, feed]]);
    const articles = (res.data?.items ?? [])
      .map((item) => mapInoreaderItem(account.id, item, feedMap, now))
      .filter((item): item is RssArticle => item !== null);
    await rssRepository.updateFeedMetadata(account.id, feed.id, {
      lastFetchedAt: now,
      lastError: null,
    });
    await rssRepository.upsertArticles(account.id, articles, {
      syncRemoteFlags: true,
    });
    return articles.length;
  },

  async subscribe(
    account: SourceAccount,
    options: SubscribeOptions,
    credentials: SourceCredentials | null,
  ): Promise<RssFeed> {
    const creds = requireAuthCredentials(credentials);
    if (resolveInoreaderAuthMode(creds) === 'cookie') {
      // P0：仅本地订阅；下次 OPML 同步会与网页端对账。
      return localProvider.subscribe(account, options, null);
    }

    const normalizedUrl = normalizeFeedUrl(options.url);
    if (!normalizedUrl) {
      throw new Error('请输入有效的订阅链接');
    }
    const baseUrl = getBaseUrl(account);
    const remoteId = `feed/${normalizedUrl}`;
    const now = Date.now();
    const body = new URLSearchParams({
      s: remoteId,
      ac: 'subscribe',
    });
    if (options.title?.trim()) body.set('t', options.title.trim());
    if (options.folderName?.trim())
      body.set('a', `user/-/label/${options.folderName.trim()}`);

    await axios.post(
      `${baseUrl}/reader/api/0/subscription/edit`,
      body.toString(),
      {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          ...buildApiHeaders(creds),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
    );

    const feed: RssFeed = {
      accountId: account.id,
      id: buildFeedId(normalizedUrl),
      url: normalizedUrl,
      remoteId,
      title: options.title?.trim() || normalizedUrl,
      folderName: options.folderName?.trim() || undefined,
      lastFetchedAt: now,
      lastError: null,
      createdAt: now,
    };
    await rssRepository.upsertFeed(feed);
    return feed;
  },

  async unsubscribe(
    account: SourceAccount,
    feed: RssFeed,
    credentials: SourceCredentials | null,
  ): Promise<void> {
    const creds = requireAuthCredentials(credentials);
    if (resolveInoreaderAuthMode(creds) === 'cookie') {
      await localProvider.unsubscribe(account, feed, null);
      return;
    }

    const baseUrl = getBaseUrl(account);
    const remoteId = feed.remoteId || `feed/${feed.url}`;
    const body = new URLSearchParams({
      s: remoteId,
      ac: 'unsubscribe',
    });
    await axios.post(
      `${baseUrl}/reader/api/0/subscription/edit`,
      body.toString(),
      {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          ...buildApiHeaders(creds),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
    );
    await rssRepository.deleteFeed(account.id, feed.id);
  },

  async setReadState(
    account: SourceAccount,
    articleIds: readonly string[],
    remoteIds: readonly string[],
    isRead: boolean,
    credentials: SourceCredentials | null,
  ): Promise<void> {
    // 先落本地，打开文章和「全部已读」不再等 Inoreader 网络往返。
    await rssRepository.setArticlesRead(account.id, articleIds, isRead);

    const mode = resolveInoreaderAuthMode(credentials);
    if (mode === 'cookie' && isRead) {
      const cookieHeader = requireCookieHeader(credentials);
      const baseUrl = getBaseUrl(account);
      for (const remoteId of remoteIds) {
        if (!isInoreaderArticleAid(remoteId)) continue;
        const aid = remoteId;
        enqueueInoreaderReadSync(async () => {
          try {
            await markInoreaderArticleRead(baseUrl, cookieHeader, aid);
          } catch {
            // 本地已读保留；远端失败下次打开或全部已读时再试。
          }
        });
      }
      return;
    }

    if (mode === 'api') {
      const validRemoteIds = remoteIds.filter(Boolean);
      if (validRemoteIds.length > 0 && credentials?.accessToken?.trim()) {
        const baseUrl = getBaseUrl(account);
        const body = new URLSearchParams();
        body.set(isRead ? 'a' : 'r', 'user/-/state/com.google/read');
        for (const remoteId of validRemoteIds) {
          body.append('i', remoteId);
        }
        const payload = body.toString();
        const headers = {
          ...buildApiHeaders(credentials),
          'Content-Type': 'application/x-www-form-urlencoded',
        };
        enqueueInoreaderReadSync(async () => {
          await axios.post(`${baseUrl}/reader/api/0/edit-tag`, payload, {
            timeout: REQUEST_TIMEOUT_MS,
            headers,
          });
        });
      }
    }
  },

  async setStarredState(
    account: SourceAccount,
    articleId: string,
    remoteId: string | undefined,
    isStarred: boolean,
    credentials: SourceCredentials | null,
  ): Promise<void> {
    const mode = resolveInoreaderAuthMode(credentials);
    if (mode === 'cookie' && isInoreaderArticleAid(remoteId)) {
      const cookieHeader = requireCookieHeader(credentials);
      try {
        await setInoreaderArticleStarred(
          getBaseUrl(account),
          cookieHeader,
          remoteId as string,
          isStarred,
        );
      } catch {
        // 本地星标仍更新。
      }
    } else if (mode === 'api' && remoteId && credentials?.accessToken?.trim()) {
      const baseUrl = getBaseUrl(account);
      const body = new URLSearchParams({
        [isStarred ? 'a' : 'r']: 'user/-/state/com.google/starred',
        i: remoteId,
      });
      await axios.post(`${baseUrl}/reader/api/0/edit-tag`, body.toString(), {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          ...buildApiHeaders(credentials),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    }
    await rssRepository.setArticleStarred(account.id, articleId, isStarred);
  },
};
