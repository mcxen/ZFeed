import axios from 'axios';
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
import type {
  ConnectionTestResult,
  FeedSourceProvider,
  SubscribeOptions,
  SyncResult,
} from './types';

export const DEFAULT_INOREADER_BASE_URL = 'https://www.inoreader.com';
const REQUEST_TIMEOUT_MS = 15_000;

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
  return (account.baseUrl || DEFAULT_INOREADER_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
}

function requireToken(credentials: SourceCredentials | null): string {
  const token = credentials?.accessToken?.trim();
  if (!token) {
    throw new Error('缺少 Inoreader Access Token，请先在数据源设置中配置');
  }
  return token;
}

function buildHeaders(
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
    'https://www.inoreader.com';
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

export const inoreaderProvider: FeedSourceProvider = {
  meta: {
    type: 'inoreader',
    name: 'Inoreader',
    badge: '预备接入',
    description:
      '基于 Inoreader / Google Reader API（支持 Access Token、可选 AppId/AppKey 及兼容 GReader 的 FreshRSS / Miniflux 地址）。',
    statusLabel: '支持 GReader / Token',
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
    const baseUrl = getBaseUrl(account);
    const res = await axios.get<InoreaderUserInfo>(
      `${baseUrl}/reader/api/0/user-info`,
      {
        timeout: REQUEST_TIMEOUT_MS,
        headers: buildHeaders(credentials),
      },
    );
    return {
      ok: true,
      userName: res.data.userName || res.data.userEmail || 'Inoreader 用户',
      userEmail: res.data.userEmail,
      message: 'Inoreader / GReader API 连接成功',
    };
  },

  async syncAll(
    account: SourceAccount,
    credentials: SourceCredentials | null,
  ): Promise<SyncResult> {
    const baseUrl = getBaseUrl(account);
    const headers = buildHeaders(credentials);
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
  },

  async syncFeed(
    account: SourceAccount,
    feed: RssFeed,
    credentials: SourceCredentials | null,
  ): Promise<number> {
    const baseUrl = getBaseUrl(account);
    const headers = buildHeaders(credentials);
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
          ...buildHeaders(credentials),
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
          ...buildHeaders(credentials),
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
    const validRemoteIds = remoteIds.filter(Boolean);
    if (validRemoteIds.length > 0 && credentials?.accessToken?.trim()) {
      const baseUrl = getBaseUrl(account);
      const body = new URLSearchParams();
      body.set(isRead ? 'a' : 'r', 'user/-/state/com.google/read');
      for (const remoteId of validRemoteIds) {
        body.append('i', remoteId);
      }
      await axios.post(`${baseUrl}/reader/api/0/edit-tag`, body.toString(), {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          ...buildHeaders(credentials),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    }
    await rssRepository.setArticlesRead(account.id, articleIds, isRead);
  },

  async setStarredState(
    account: SourceAccount,
    articleId: string,
    remoteId: string | undefined,
    isStarred: boolean,
    credentials: SourceCredentials | null,
  ): Promise<void> {
    if (remoteId && credentials?.accessToken?.trim()) {
      const baseUrl = getBaseUrl(account);
      const body = new URLSearchParams({
        [isStarred ? 'a' : 'r']: 'user/-/state/com.google/starred',
        i: remoteId,
      });
      await axios.post(`${baseUrl}/reader/api/0/edit-tag`, body.toString(), {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
          ...buildHeaders(credentials),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
    }
    await rssRepository.setArticleStarred(account.id, articleId, isStarred);
  },
};
