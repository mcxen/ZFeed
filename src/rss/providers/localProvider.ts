import axios from 'axios';
import {
  buildArticleId,
  buildFeedId,
  discoverFeedUrlsFromHtml,
  normalizeFeedUrl,
  parseFeedDocument,
} from '@/rss/parser';
import { isOfficialRsshubUrl, OFFICIAL_RSSHUB_FORBIDDEN } from '@/rss/rsshub';
import { rssRepository } from '@/storage/rssRepository';
import type { RssArticle, RssFeed, SourceAccount } from '@/types/rss';
import type {
  ConnectionTestResult,
  FeedSourceProvider,
  SourceSyncOptions,
  SubscribeOptions,
  SyncResult,
} from './types';

const FETCH_TIMEOUT_MS = 15_000;
const SYNC_CONCURRENCY = 4;
const BACKGROUND_FEED_FRESH_MS = 15 * 60 * 1000;
const BACKGROUND_FEED_BATCH_SIZE = 12;

const FEED_ACCEPT_HEADER =
  'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5';

function toErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.response?.status) return `HTTP ${error.response.status}`;
    if (error.code === 'ECONNABORTED') return '请求超时';
    return error.message || '网络请求失败';
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }
  return '拉取订阅源失败';
}

function getResponseHeader(
  headers: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  if (!headers) return undefined;
  const target = key.toLowerCase();
  for (const [headerName, headerValue] of Object.entries(headers)) {
    if (
      headerName.toLowerCase() === target &&
      typeof headerValue === 'string'
    ) {
      const trimmed = headerValue.trim();
      return trimmed || undefined;
    }
  }
  return undefined;
}

async function fetchUrlBody(
  url: string,
  conditional?: { etag?: string; lastModified?: string },
): Promise<{
  status: number;
  body: string;
  finalUrl: string;
  etag?: string;
  lastModified?: string;
}> {
  const headers: Record<string, string> = {
    Accept: FEED_ACCEPT_HEADER,
    'User-Agent': 'ZFeed/0.1.0 (RSS Reader; +https://github.com/mcxen/ZFeed)',
  };
  if (conditional?.etag) headers['If-None-Match'] = conditional.etag;
  if (conditional?.lastModified)
    headers['If-Modified-Since'] = conditional.lastModified;

  const response = await axios
    .get<string>(url, {
      timeout: FETCH_TIMEOUT_MS,
      responseType: 'text',
      transformResponse: [
        (data: unknown) =>
          typeof data === 'string' ? data : String(data ?? ''),
      ],
      headers,
      validateStatus: (status) =>
        (status >= 200 && status < 300) || status === 304,
    })
    .catch((error: unknown) => {
      if (
        axios.isAxiosError(error) &&
        error.response?.status === 403 &&
        isOfficialRsshubUrl(url)
      ) {
        throw new Error(OFFICIAL_RSSHUB_FORBIDDEN);
      }
      throw error;
    });

  const responseUrl =
    (response.request as { responseURL?: string } | undefined)?.responseURL ||
    url;
  return {
    status: response.status,
    body: response.data ?? '',
    finalUrl: responseUrl,
    etag: getResponseHeader(
      response.headers as Record<string, unknown>,
      'etag',
    ),
    lastModified: getResponseHeader(
      response.headers as Record<string, unknown>,
      'last-modified',
    ),
  };
}

async function resolveAndParseFeed(
  feedUrl: string,
  conditional?: { etag?: string; lastModified?: string },
): Promise<{
  notModified: boolean;
  resolvedUrl: string;
  etag?: string;
  lastModified?: string;
  parsed?: ReturnType<typeof parseFeedDocument>;
}> {
  const first = await fetchUrlBody(feedUrl, conditional);
  if (first.status === 304) {
    return {
      notModified: true,
      resolvedUrl: feedUrl,
      etag: first.etag ?? conditional?.etag,
      lastModified: first.lastModified ?? conditional?.lastModified,
    };
  }

  try {
    const parsed = parseFeedDocument(first.body, first.finalUrl || feedUrl);
    return {
      notModified: false,
      resolvedUrl: feedUrl,
      etag: first.etag,
      lastModified: first.lastModified,
      parsed,
    };
  } catch (parseError) {
    const discovered = discoverFeedUrlsFromHtml(
      first.body,
      first.finalUrl || feedUrl,
    );
    if (discovered.length === 0) throw parseError;
    const candidateUrl = discovered[0].url;
    const second = await fetchUrlBody(candidateUrl);
    const parsed = parseFeedDocument(
      second.body,
      second.finalUrl || candidateUrl,
    );
    return {
      notModified: false,
      resolvedUrl: candidateUrl,
      etag: second.etag,
      lastModified: second.lastModified,
      parsed,
    };
  }
}

function toStoredArticles(
  accountId: string,
  feed: RssFeed,
  parsed: ReturnType<typeof parseFeedDocument>,
  now: number,
): RssArticle[] {
  return parsed.items.map((item) => ({
    accountId,
    id: buildArticleId(feed.id, item.guid || item.link),
    feedId: feed.id,
    feedTitle: feed.title,
    feedIconUrl: feed.iconUrl,
    folderName: feed.folderName,
    guid: item.guid,
    title: item.title,
    link: item.link,
    author: item.author,
    summary: item.summary,
    contentHtml: item.contentHtml,
    coverImage: item.coverImage,
    publishedAt: item.publishedAt,
    fetchedAt: now,
    isRead: false,
    isStarred: false,
    categories: item.categories,
  }));
}

export const localProvider: FeedSourceProvider = {
  meta: {
    type: 'local',
    name: '本地 RSS',
    badge: '默认',
    description:
      '本地直连解析 RSS / Atom / JSON Feed，文章持久化于本机 SQLite，无需账号即可离线阅读。',
    statusLabel: '本地可用',
    capabilities: {
      supportsDirectFeedSubscribe: true,
      supportsRemoteSync: false,
      supportsRemoteReadState: false,
      supportsRemoteStarState: false,
      requiresCredentials: false,
      supportsCustomEndpoint: false,
    },
  },

  async testConnection(): Promise<ConnectionTestResult> {
    return {
      ok: true,
      userName: '本地 RSS',
      message: '本地离线存储与解析器就绪',
    };
  },

  async syncFeed(account: SourceAccount, feed: RssFeed): Promise<number> {
    const now = Date.now();
    try {
      const result = await resolveAndParseFeed(feed.url, {
        etag: feed.etag,
        lastModified: feed.lastModified,
      });
      if (result.notModified || !result.parsed) {
        await rssRepository.updateFeedMetadata(
          account.id,
          feed.id,
          {
            etag: result.etag,
            lastModified: result.lastModified,
            lastFetchedAt: now,
            lastError: null,
          },
          feed.url,
        );
        return 0;
      }

      const nextTitle =
        feed.title && feed.title !== feed.url
          ? feed.title
          : result.parsed.title || feed.url;
      const updatedFeed: RssFeed = {
        ...feed,
        title: nextTitle,
        siteUrl: result.parsed.siteUrl ?? feed.siteUrl,
        description: result.parsed.description ?? feed.description,
        iconUrl: result.parsed.iconUrl ?? feed.iconUrl,
        etag: result.etag,
        lastModified: result.lastModified,
        lastFetchedAt: now,
        lastError: null,
      };
      const stillCurrent = await rssRepository.updateFeedMetadata(
        account.id,
        feed.id,
        {
          title: updatedFeed.title,
          siteUrl: updatedFeed.siteUrl,
          description: updatedFeed.description,
          iconUrl: updatedFeed.iconUrl,
          etag: updatedFeed.etag,
          lastModified: updatedFeed.lastModified,
          lastFetchedAt: now,
          lastError: null,
        },
        feed.url,
      );
      if (stillCurrent === false) return 0;
      const articles = toStoredArticles(
        account.id,
        updatedFeed,
        result.parsed,
        now,
      );
      await rssRepository.upsertArticles(account.id, articles);
      return articles.length;
    } catch (error) {
      const message = toErrorMessage(error);
      const stillCurrent = await rssRepository.updateFeedMetadata(
        account.id,
        feed.id,
        {
          lastFetchedAt: now,
          lastError: message,
        },
        feed.url,
      );
      if (stillCurrent === false) return 0;
      throw new Error(message);
    }
  },

  async syncAll(
    account: SourceAccount,
    _credentials: unknown,
    options?: SourceSyncOptions,
  ): Promise<SyncResult> {
    await rssRepository.ensureLocalDefaultFeeds(account.id);
    const feeds = await rssRepository.listFeeds(account.id);
    if (feeds.length === 0) {
      return {
        syncedFeeds: 0,
        failedFeeds: 0,
        addedOrUpdatedArticles: 0,
        errors: [],
      };
    }

    const now = Date.now();
    const isBackground = options?.mode === 'background';
    const targetFeeds = isBackground
      ? feeds
          .filter(
            (feed) =>
              now - (feed.lastFetchedAt || 0) >= BACKGROUND_FEED_FRESH_MS,
          )
          .sort(
            (a, b) =>
              (a.offlineCache ? 0 : 1) - (b.offlineCache ? 0 : 1) ||
              (a.lastFetchedAt || 0) - (b.lastFetchedAt || 0) ||
              a.title.localeCompare(b.title),
          )
          .slice(0, BACKGROUND_FEED_BATCH_SIZE)
      : feeds;

    if (targetFeeds.length === 0) {
      return {
        syncedFeeds: feeds.length,
        failedFeeds: 0,
        addedOrUpdatedArticles: 0,
        errors: [],
      };
    }

    let cursor = 0;
    let syncedFeeds = isBackground ? feeds.length - targetFeeds.length : 0;
    let failedFeeds = 0;
    let addedOrUpdatedArticles = 0;
    const errors: Array<{ feedTitle: string; message: string }> = [];

    const workers = Array.from(
      { length: Math.min(SYNC_CONCURRENCY, targetFeeds.length) },
      async () => {
        while (cursor < targetFeeds.length) {
          const index = cursor;
          cursor += 1;
          const feed = targetFeeds[index];
          try {
            const count = await this.syncFeed(account, feed, null);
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

    await Promise.all(workers);
    return { syncedFeeds, failedFeeds, addedOrUpdatedArticles, errors };
  },

  async subscribe(
    account: SourceAccount,
    options: SubscribeOptions,
  ): Promise<RssFeed> {
    const normalizedUrl = normalizeFeedUrl(options.url);
    if (!normalizedUrl) {
      throw new Error('请输入有效的 HTTP / HTTPS 订阅链接');
    }
    const now = Date.now();
    const resolved = await resolveAndParseFeed(normalizedUrl);
    if (!resolved.parsed) {
      throw new Error('无法从该地址读取到有效的订阅源');
    }
    const finalFeedUrl = resolved.resolvedUrl;
    const feedId = buildFeedId(finalFeedUrl);
    const feed: RssFeed = {
      accountId: account.id,
      id: feedId,
      url: finalFeedUrl,
      siteUrl: resolved.parsed.siteUrl,
      title: options.title?.trim() || resolved.parsed.title || finalFeedUrl,
      description: resolved.parsed.description,
      iconUrl: resolved.parsed.iconUrl,
      folderName: options.folderName?.trim() || undefined,
      etag: resolved.etag,
      lastModified: resolved.lastModified,
      lastFetchedAt: now,
      lastError: null,
      createdAt: now,
    };

    await rssRepository.upsertFeed(feed);
    const articles = toStoredArticles(account.id, feed, resolved.parsed, now);
    await rssRepository.upsertArticles(account.id, articles);
    return feed;
  },

  async unsubscribe(account: SourceAccount, feed: RssFeed): Promise<void> {
    await rssRepository.deleteFeed(account.id, feed.id);
  },

  async setReadState(
    account: SourceAccount,
    articleIds: readonly string[],
    _remoteIds: readonly string[],
    isRead: boolean,
  ): Promise<void> {
    await rssRepository.setArticlesRead(account.id, articleIds, isRead);
  },

  async setStarredState(
    account: SourceAccount,
    articleId: string,
    _remoteId: string | undefined,
    isStarred: boolean,
  ): Promise<void> {
    await rssRepository.setArticleStarred(account.id, articleId, isStarred);
  },
};
