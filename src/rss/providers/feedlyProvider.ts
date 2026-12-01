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
  SourceSyncOptions,
  SubscribeOptions,
  SyncResult,
} from './types';

export const DEFAULT_FEEDLY_BASE_URL = 'https://cloud.feedly.com/v3';
const REQUEST_TIMEOUT_MS = 15_000;

interface FeedlyProfile {
  id?: string;
  fullName?: string;
  email?: string;
  picture?: string;
}

interface FeedlySubscription {
  id?: string;
  title?: string;
  website?: string;
  iconUrl?: string;
  visualUrl?: string;
  categories?: Array<{ id?: string; label?: string }>;
}

interface FeedlyStreamItem {
  id?: string;
  title?: string;
  author?: string;
  published?: number;
  updated?: number;
  unread?: boolean;
  canonicalUrl?: string;
  alternate?: Array<{ href?: string; type?: string }>;
  origin?: { streamId?: string; title?: string; htmlUrl?: string };
  summary?: { content?: string };
  content?: { content?: string };
  visual?: { url?: string };
  categories?: Array<{ label?: string }>;
  tags?: Array<{ id?: string; label?: string }>;
}

interface FeedlyStreamResponse {
  items?: FeedlyStreamItem[];
}

function getEndpoint(account: SourceAccount): string {
  const base = (account.baseUrl || DEFAULT_FEEDLY_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  return base.endsWith('/v3') ? base : `${base}/v3`;
}

function requireToken(credentials: SourceCredentials | null): string {
  const token = credentials?.accessToken?.trim();
  if (!token) {
    throw new Error('缺少 Feedly Access Token，请先在数据源设置中配置');
  }
  return token;
}

function authHeaders(
  credentials: SourceCredentials | null,
): Record<string, string> {
  return {
    Authorization: `Bearer ${requireToken(credentials)}`,
    'Content-Type': 'application/json',
  };
}

function extractFeedUrlFromStreamId(streamId: string): string {
  if (streamId.startsWith('feed/')) {
    return normalizeFeedUrl(streamId.slice('feed/'.length)) ?? streamId;
  }
  return streamId;
}

function mapFeedlyEntry(
  accountId: string,
  item: FeedlyStreamItem,
  feedMap: Map<string, RssFeed>,
  starredSet: Set<string>,
  now: number,
): RssArticle | null {
  const remoteId = item.id?.trim();
  if (!remoteId) return null;
  const streamId = item.origin?.streamId?.trim() || 'feed/unknown';
  const matchedFeed = feedMap.get(streamId);
  const feedId =
    matchedFeed?.id ?? buildFeedId(extractFeedUrlFromStreamId(streamId));
  const link =
    resolveSafeHttpUrl(
      item.canonicalUrl || item.alternate?.[0]?.href,
      item.origin?.htmlUrl,
    ) ??
    matchedFeed?.siteUrl ??
    'https://feedly.com';
  const rawHtml = item.content?.content || item.summary?.content || '';
  const { html, firstImage } = sanitizeArticleHtml(rawHtml, link);
  const summary =
    extractPlainSummary(item.summary?.content || html) || '点击阅读原文';
  const explicitCover = resolveSafeHttpUrl(item.visual?.url, link);
  const isStarred =
    starredSet.has(remoteId) ||
    Boolean(item.tags?.some((tag) => tag.id?.endsWith('/tag/global.saved')));

  return {
    accountId,
    id: buildArticleId(feedId, remoteId),
    remoteId,
    feedId,
    feedTitle:
      matchedFeed?.title || item.origin?.title?.trim() || 'Feedly 订阅',
    feedIconUrl: matchedFeed?.iconUrl,
    folderName: matchedFeed?.folderName,
    guid: remoteId,
    title: item.title?.trim() || '无标题',
    link,
    author: item.author?.trim() || undefined,
    summary,
    contentHtml: html || `<p>${summary}</p>`,
    coverImage: explicitCover ?? firstImage,
    publishedAt: parseFeedDate(item.published ?? item.updated, now),
    fetchedAt: now,
    isRead: item.unread === false,
    isStarred,
    categories: (item.categories ?? [])
      .map((cat) => cat.label?.trim() || '')
      .filter(Boolean),
  };
}

export const feedlyProvider: FeedSourceProvider = {
  meta: {
    type: 'feedly',
    name: 'Feedly',
    badge: '预备接入',
    description:
      '对接 Feedly Cloud API v3（支持 Personal / Developer Access Token 直连，已预留 OAuth 授权扩展），可同步订阅、阅读流、已读与星标。',
    statusLabel: '支持 Token 直连',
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
    const endpoint = getEndpoint(account);
    const response = await axios.get<FeedlyProfile>(`${endpoint}/profile`, {
      timeout: REQUEST_TIMEOUT_MS,
      headers: authHeaders(credentials),
    });
    return {
      ok: true,
      userName: response.data.fullName || response.data.email || 'Feedly 用户',
      userEmail: response.data.email,
      avatarUrl: response.data.picture,
      message: 'Feedly 连接测试成功',
    };
  },

  async syncAll(
    account: SourceAccount,
    credentials: SourceCredentials | null,
    options?: SourceSyncOptions,
  ): Promise<SyncResult> {
    const endpoint = getEndpoint(account);
    const headers = authHeaders(credentials);
    const now = Date.now();
    const isBackground = options?.mode === 'background';
    const streamCount = isBackground ? 40 : 100;
    const savedCount = isBackground ? 20 : 100;

    const [profileRes, subsRes] = await Promise.all([
      axios.get<FeedlyProfile>(`${endpoint}/profile`, {
        timeout: REQUEST_TIMEOUT_MS,
        headers,
      }),
      axios.get<FeedlySubscription[]>(`${endpoint}/subscriptions`, {
        timeout: REQUEST_TIMEOUT_MS,
        headers,
      }),
    ]);

    const userId = profileRes.data.id || '~';
    const subscriptions = Array.isArray(subsRes.data) ? subsRes.data : [];
    const feedMap = new Map<string, RssFeed>();

    for (const sub of subscriptions) {
      const remoteId = sub.id?.trim();
      if (!remoteId) continue;
      const feedUrl = extractFeedUrlFromStreamId(remoteId);
      const feed: RssFeed = {
        accountId: account.id,
        id: buildFeedId(feedUrl),
        url: feedUrl,
        remoteId,
        siteUrl: resolveSafeHttpUrl(sub.website),
        title: sub.title?.trim() || feedUrl,
        iconUrl: resolveSafeHttpUrl(sub.iconUrl || sub.visualUrl, sub.website),
        folderName: sub.categories?.[0]?.label?.trim() || undefined,
        lastFetchedAt: now,
        lastError: null,
        createdAt: now,
      };
      feedMap.set(remoteId, feed);
      await rssRepository.upsertFeed(feed);
    }

    const encodedAll = encodeURIComponent(`user/${userId}/category/global.all`);
    const encodedSaved = encodeURIComponent(`user/${userId}/tag/global.saved`);
    const [allRes, savedRes] = await Promise.all([
      axios.get<FeedlyStreamResponse>(
        `${endpoint}/streams/contents?streamId=${encodedAll}&count=${streamCount}`,
        { timeout: REQUEST_TIMEOUT_MS, headers },
      ),
      axios
        .get<FeedlyStreamResponse>(
          `${endpoint}/streams/contents?streamId=${encodedSaved}&count=${savedCount}`,
          { timeout: REQUEST_TIMEOUT_MS, headers },
        )
        .catch(() => ({ data: { items: [] } as FeedlyStreamResponse })),
    ]);

    const starredItems = Array.isArray(savedRes.data?.items)
      ? savedRes.data.items
      : [];
    const starredSet = new Set(
      starredItems.map((item) => item.id?.trim() || '').filter(Boolean),
    );
    const mergedMap = new Map<string, RssArticle>();
    for (const rawItem of [...starredItems, ...(allRes.data?.items ?? [])]) {
      const mapped = mapFeedlyEntry(
        account.id,
        rawItem,
        feedMap,
        starredSet,
        now,
      );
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
    const endpoint = getEndpoint(account);
    const headers = authHeaders(credentials);
    const now = Date.now();
    const streamId = feed.remoteId || `feed/${feed.url}`;
    const res = await axios.get<FeedlyStreamResponse>(
      `${endpoint}/streams/contents?streamId=${encodeURIComponent(streamId)}&count=50`,
      { timeout: REQUEST_TIMEOUT_MS, headers },
    );
    const feedMap = new Map([[streamId, feed]]);
    const articles = (res.data?.items ?? [])
      .map((item) => mapFeedlyEntry(account.id, item, feedMap, new Set(), now))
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
    const endpoint = getEndpoint(account);
    const remoteId = `feed/${normalizedUrl}`;
    const now = Date.now();
    await axios.post(
      `${endpoint}/subscriptions`,
      {
        id: remoteId,
        title: options.title?.trim() || undefined,
      },
      { timeout: REQUEST_TIMEOUT_MS, headers: authHeaders(credentials) },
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
    const endpoint = getEndpoint(account);
    const remoteId = feed.remoteId || `feed/${feed.url}`;
    await axios.delete(
      `${endpoint}/subscriptions/${encodeURIComponent(remoteId)}`,
      { timeout: REQUEST_TIMEOUT_MS, headers: authHeaders(credentials) },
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
      const endpoint = getEndpoint(account);
      await axios.post(
        `${endpoint}/markers`,
        {
          action: isRead ? 'markAsRead' : 'keepUnread',
          type: 'entries',
          entryIds: validRemoteIds,
        },
        { timeout: REQUEST_TIMEOUT_MS, headers: authHeaders(credentials) },
      );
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
      const endpoint = getEndpoint(account);
      await axios.post(
        `${endpoint}/markers`,
        {
          action: isStarred ? 'markAsSaved' : 'markAsUnsaved',
          type: 'entries',
          entryIds: [remoteId],
        },
        { timeout: REQUEST_TIMEOUT_MS, headers: authHeaders(credentials) },
      );
    }
    await rssRepository.setArticleStarred(account.id, articleId, isStarred);
  },
};
