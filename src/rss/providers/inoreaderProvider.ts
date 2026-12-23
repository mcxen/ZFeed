import axios from 'axios';
import { parseOpml } from '@/rss/opml';
import {
  buildArticleId,
  buildFeedId,
  extractPlainSummary,
  normalizeArticleLink,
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
  fetchInoreaderWebArticles,
  isInoreaderArticleAid,
  markInoreaderArticleRead,
  normalizeInoreaderBaseUrl,
  requireCookieHeader,
  resolveInoreaderAuthMode,
  setInoreaderArticleStarred,
} from './inoreaderCookieClient';
import { enqueueInoreaderReadSync } from './inoreaderReadSync';
import {
  type InoreaderWebArticle,
  matchInoreaderWebArticles,
} from './inoreaderWebArticles';
import { localProvider } from './localProvider';
import type {
  ConnectionTestResult,
  FeedSourceProvider,
  SourceSyncOptions,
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
/** 后台异步缓存时每轮最多预拉取的 RSS 源数量，优先离线缓存源。 */
const COOKIE_BACKGROUND_FEED_BATCH = 6;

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

function hostnameOf(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase() || null;
  } catch {
    return null;
  }
}

function cookieInboxFeed(account: SourceAccount, now: number): RssFeed {
  const url = `${DEFAULT_INOREADER_BASE_URL}/#unread-${encodeURIComponent(account.id)}`;
  return {
    accountId: account.id,
    id: buildFeedId(url),
    url,
    title: 'Inoreader',
    lastFetchedAt: 0,
    lastError: null,
    createdAt: now,
  };
}

function resolveCookieFeedForWebArticle(
  feeds: readonly RssFeed[],
  web: InoreaderWebArticle,
): RssFeed | undefined {
  if (web.fid) {
    const byFid = feeds.find((feed) => feed.remoteId === web.fid);
    if (byFid) return byFid;
  }
  const host = hostnameOf(web.link);
  if (!host) return undefined;
  return feeds.find((feed) => {
    const feedHost = hostnameOf(feed.siteUrl) || hostnameOf(feed.url);
    return feedHost === host;
  });
}

function mapCookieWebArticleToRss(
  account: SourceAccount,
  feed: RssFeed,
  web: InoreaderWebArticle,
  now: number,
): RssArticle {
  const raw = web.summary?.trim() || web.title;
  const { html } = sanitizeArticleHtml(raw, web.link);
  const summary = extractPlainSummary(html) || web.title;
  return {
    accountId: account.id,
    id: buildArticleId(feed.id, web.aid),
    remoteId: web.aid,
    feedId: feed.id,
    feedTitle: feed.title,
    feedIconUrl: feed.iconUrl,
    folderName: feed.folderName,
    guid: web.aid,
    title: web.title,
    link: web.link,
    summary,
    contentHtml: html || `<p>${web.title}</p>`,
    publishedAt: now,
    fetchedAt: now,
    isRead: web.isRead,
    isStarred: web.isStarred,
    categories: [],
  };
}

function pickCookieDuplicateKeeper(group: readonly RssArticle[]): RssArticle {
  return [...group].sort((left, right) => {
    const byContent = right.contentHtml.length - left.contentHtml.length;
    if (byContent !== 0) return byContent;
    const byAid =
      Number(isInoreaderArticleAid(right.remoteId)) -
      Number(isInoreaderArticleAid(left.remoteId));
    if (byAid !== 0) return byAid;
    return left.id.localeCompare(right.id);
  })[0];
}

/**
 * 未读集合来自 print_articles：对齐已有正文，缺的补成轻量条目。
 * 后台不同步 RSS，所以这里必须把未读写进 SQLite，否则仍要去管理页点同步。
 */
async function ingestCookieWebArticles(
  account: SourceAccount,
  feeds: readonly RssFeed[],
  webArticles: readonly InoreaderWebArticle[],
): Promise<number> {
  if (webArticles.length === 0) return 0;
  const now = Date.now();
  const local = await rssRepository.queryArticles({
    accountId: account.id,
    filter: 'all',
    limit: 2000,
  });
  const matches = matchInoreaderWebArticles(local, webArticles);
  const matchedAids = new Set(matches.map(({ web }) => web.aid));

  if (matches.length > 0) {
    await rssRepository.bindArticleRemoteIds(
      account.id,
      matches.map(({ local: article, web }) => ({
        id: article.id,
        remoteId: web.aid,
      })),
    );
    await rssRepository.applyRemoteReadIfNotPending(
      account.id,
      matches
        .filter(({ local: article }) => !article.remoteSyncPending)
        .map(({ local: article, web }) => ({
          id: article.id,
          isRead: web.isRead,
        })),
    );
  }

  const workingFeeds = feeds.map((feed) => ({ ...feed }));
  const feedById = new Map(
    workingFeeds.map((feed) => [feed.id, feed] as const),
  );
  const seenFeedIds = new Set<string>();
  for (const { local: article, web } of matches) {
    if (!web.fid || seenFeedIds.has(article.feedId)) continue;
    const feed = feedById.get(article.feedId);
    if (!feed || feed.remoteId === web.fid) continue;
    seenFeedIds.add(article.feedId);
    const updated = { ...feed, remoteId: web.fid };
    feedById.set(feed.id, updated);
    const index = workingFeeds.findIndex((item) => item.id === feed.id);
    if (index >= 0) workingFeeds[index] = updated;
    await rssRepository.upsertFeed(updated);
  }

  const unmatched = webArticles.filter((web) => !matchedAids.has(web.aid));
  if (unmatched.length === 0) return matches.length;

  let inbox: RssFeed | undefined;
  const stubs: RssArticle[] = [];
  for (const web of unmatched) {
    let feed = resolveCookieFeedForWebArticle(workingFeeds, web);
    if (!feed) {
      if (!inbox) {
        inbox = cookieInboxFeed(account, now);
        await rssRepository.upsertFeed(inbox);
      }
      feed = inbox;
    } else if (
      web.fid &&
      feed.remoteId !== web.fid &&
      !seenFeedIds.has(feed.id)
    ) {
      seenFeedIds.add(feed.id);
      const updated = { ...feed, remoteId: web.fid };
      const index = workingFeeds.findIndex((item) => item.id === updated.id);
      if (index >= 0) workingFeeds[index] = updated;
      feed = updated;
      await rssRepository.upsertFeed(updated);
    }
    stubs.push(
      mapCookieWebArticleToRss(account, feed, web, now - stubs.length * 1000),
    );
  }

  if (stubs.length > 0) {
    await rssRepository.upsertArticles(account.id, stubs);
  }
  return matches.length + stubs.length;
}

async function mergeCookieDuplicateArticlesByLink(
  accountId: string,
): Promise<void> {
  const local = await rssRepository.queryArticles({
    accountId,
    filter: 'all',
    limit: 5000,
  });
  const groups = new Map<string, RssArticle[]>();
  for (const article of local) {
    const key = normalizeArticleLink(article.link);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(article);
    else groups.set(key, [article]);
  }

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const keeper = pickCookieDuplicateKeeper(group);
    const others = group.filter((item) => item.id !== keeper.id);
    const aidSource = group.find((item) =>
      isInoreaderArticleAid(item.remoteId),
    );
    const pendingSource = group.find((item) => item.remoteSyncPending);
    const aid = aidSource?.remoteId;

    if (aidSource && isInoreaderArticleAid(aid) && keeper.remoteId !== aid) {
      await rssRepository.bindArticleRemoteIds(accountId, [
        { id: keeper.id, remoteId: aid },
      ]);
    }
    if (pendingSource) {
      await rssRepository.setArticlesRead(
        accountId,
        [keeper.id],
        pendingSource.isRead,
      );
      await rssRepository.setArticlesRemoteSyncPending(
        accountId,
        [keeper.id],
        true,
      );
    } else if (aidSource && aidSource.id !== keeper.id) {
      await rssRepository.applyRemoteReadIfNotPending(accountId, [
        { id: keeper.id, isRead: aidSource.isRead },
      ]);
      if (aidSource.isStarred !== keeper.isStarred) {
        await rssRepository.setArticleStarred(
          accountId,
          keeper.id,
          aidSource.isStarred,
        );
      }
    }
    await rssRepository.deleteArticles(
      accountId,
      others.map((item) => item.id),
    );
  }
}

async function flushPendingInoreaderCookieReads(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<void> {
  const pending = await rssRepository.listArticlesPendingRemoteSync(account.id);
  if (pending.length === 0) return;
  const cookieHeader = requireCookieHeader(credentials);
  const baseUrl = getBaseUrl(account);
  for (const article of pending) {
    if (!isInoreaderArticleAid(article.remoteId)) continue;
    const aid = article.remoteId;
    const articleId = article.id;
    const isRead = article.isRead;
    const dedupeKey = `ino-cookie:${account.id}:${articleId}:${isRead ? 1 : 0}`;
    enqueueInoreaderReadSync(async () => {
      try {
        await markInoreaderArticleRead(baseUrl, cookieHeader, aid, isRead);
        await rssRepository.setArticlesRemoteSyncPending(
          account.id,
          [articleId],
          false,
        );
      } catch {
        // 本地已读保留；下次同步再试。
      }
    }, dedupeKey);
  }
}

async function flushPendingInoreaderApiReads(
  account: SourceAccount,
  credentials: SourceCredentials,
): Promise<void> {
  if (!credentials.accessToken?.trim()) return;
  const pending = await rssRepository.listArticlesPendingRemoteSync(account.id);
  if (pending.length === 0) return;

  const baseUrl = getBaseUrl(account);
  const headers = {
    ...buildApiHeaders(credentials),
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  for (const targetRead of [true, false]) {
    const group = pending.filter(
      (item) => item.isRead === targetRead && Boolean(item.remoteId?.trim()),
    );
    if (group.length === 0) continue;
    const body = new URLSearchParams();
    body.set(targetRead ? 'a' : 'r', 'user/-/state/com.google/read');
    for (const item of group) {
      if (item.remoteId) body.append('i', item.remoteId);
    }
    const articleIds = group.map((item) => item.id);
    const payload = body.toString();
    const dedupeKey = `ino-api-flush:${account.id}:${targetRead ? 1 : 0}:${articleIds.length}`;
    enqueueInoreaderReadSync(async () => {
      try {
        await axios.post(`${baseUrl}/reader/api/0/edit-tag`, payload, {
          timeout: REQUEST_TIMEOUT_MS,
          headers,
        });
        await rssRepository.setArticlesRemoteSyncPending(
          account.id,
          articleIds,
          false,
        );
      } catch {
        // 本地已读保留；下次同步再试。
      }
    }, dedupeKey);
  }
}

async function loadInoreaderWebArticles(
  account: SourceAccount,
  cookieHeader: string,
  errors: Array<{ feedTitle: string; message: string }>,
): Promise<InoreaderWebArticle[]> {
  try {
    const [unread, recent] = await Promise.all([
      fetchInoreaderWebArticles(getBaseUrl(account), cookieHeader, {
        unreadOnly: true,
        maxPages: 3,
      }),
      fetchInoreaderWebArticles(getBaseUrl(account), cookieHeader, {
        unreadOnly: false,
        maxPages: 1,
      }),
    ]);
    const merged = new Map<string, InoreaderWebArticle>();
    for (const item of [...recent, ...unread]) {
      merged.set(item.aid, item);
    }
    return Array.from(merged.values());
  } catch (error) {
    errors.push({
      feedTitle: 'Inoreader',
      message: `同步未读列表失败：${toErrorMessage(error)}`,
    });
    return [];
  }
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
  options?: SourceSyncOptions,
): Promise<SyncResult> {
  const cookieHeader = requireCookieHeader(credentials);
  const now = Date.now();
  const isBackground = options?.mode === 'background';
  const skipRemotePush = options?.skipRemotePush === true;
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
      remoteId: previous?.remoteId,
      siteUrl: entry.siteUrl || previous?.siteUrl,
      title: entry.title || previous?.title || entry.url,
      description: previous?.description,
      iconUrl: previous?.iconUrl,
      folderName: entry.folderName || previous?.folderName,
      etag: previous?.etag,
      lastModified: previous?.lastModified,
      // 保留上次正文拉取时间，供增量刷新跳过新鲜源。
      lastFetchedAt: previous?.lastFetchedAt || 0,
      lastError: previous?.lastError ?? null,
      createdAt: previous?.createdAt || now,
      offlineCache: previous?.offlineCache,
      lastCachedAt: previous?.lastCachedAt,
    };
    feeds.push(feed);
    await rssRepository.upsertFeed(feed);
  }

  for (const feed of existingBefore) {
    if (!keepUrls.has(feed.url)) {
      await rssRepository.deleteFeed(account.id, feed.id);
    }
  }

  // 后台按优先级分批预缓存过期源（优先用户指定的离线缓存源）；用户刷新全量拉过期源。已读回写不夹在刷新里。
  const staleFeeds = feeds
    .slice()
    .filter((feed) => {
      const last = feed.lastFetchedAt || 0;
      return now - last >= COOKIE_FEED_FRESH_MS;
    })
    .sort(
      (a, b) =>
        (a.offlineCache ? 0 : 1) - (b.offlineCache ? 0 : 1) ||
        (a.lastFetchedAt || 0) - (b.lastFetchedAt || 0) ||
        a.title.localeCompare(b.title),
    );
  const pendingFeeds = isBackground
    ? staleFeeds.slice(0, COOKIE_BACKGROUND_FEED_BATCH)
    : staleFeeds;

  const skippedFresh = feeds.length - pendingFeeds.length;
  let cursor = 0;
  let syncedFeeds = skippedFresh;
  let failedFeeds = 0;
  const errors: Array<{ feedTitle: string; message: string }> = [];
  const statsBefore = await rssRepository.getAccountStats(account.id);
  const webArticlesPromise = loadInoreaderWebArticles(
    account,
    cookieHeader,
    errors,
  );

  let webArticles: InoreaderWebArticle[];
  if (pendingFeeds.length > 0) {
    const workers = Array.from(
      { length: Math.min(COOKIE_SYNC_CONCURRENCY, pendingFeeds.length) },
      async () => {
        while (cursor < pendingFeeds.length) {
          const index = cursor;
          cursor += 1;
          const feed = pendingFeeds[index];
          try {
            await withTimeout(
              localProvider.syncFeed(account, feed, null),
              COOKIE_FEED_TIMEOUT_MS,
              feed.title,
            );
            syncedFeeds += 1;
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
    webArticles = (
      await Promise.all([webArticlesPromise, Promise.all(workers)])
    )[0];
  } else {
    webArticles = await webArticlesPromise;
  }

  await ingestCookieWebArticles(account, feeds, webArticles);
  await mergeCookieDuplicateArticlesByLink(account.id);
  if (!skipRemotePush) {
    await flushPendingInoreaderCookieReads(account, credentials);
  }

  const statsAfter = await rssRepository.getAccountStats(account.id);
  return {
    syncedFeeds,
    failedFeeds,
    addedOrUpdatedArticles: Math.max(
      0,
      statsAfter.articleCount - statsBefore.articleCount,
    ),
    errors,
  };
}

async function syncAllApi(
  account: SourceAccount,
  credentials: SourceCredentials,
  options?: SourceSyncOptions,
): Promise<SyncResult> {
  const baseUrl = getBaseUrl(account);
  const headers = buildApiHeaders(credentials);
  const now = Date.now();
  const isBackground = options?.mode === 'background';
  const readingLimit = isBackground ? 40 : 100;
  const starredLimit = isBackground ? 20 : 100;

  if (options?.skipRemotePush !== true) {
    await flushPendingInoreaderApiReads(account, credentials);
  }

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
      `${baseUrl}/reader/api/0/stream/contents/user/-/state/com.google/reading-list?n=${readingLimit}`,
      { timeout: REQUEST_TIMEOUT_MS, headers },
    ),
    axios
      .get<InoreaderStreamResponse>(
        `${baseUrl}/reader/api/0/stream/contents/user/-/state/com.google/starred?n=${starredLimit}`,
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
    options?: SourceSyncOptions,
  ): Promise<SyncResult> {
    const creds = requireAuthCredentials(credentials);
    if (resolveInoreaderAuthMode(creds) === 'cookie') {
      return syncAllCookie(account, creds, options);
    }
    return syncAllApi(account, creds, options);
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
    await rssRepository.setArticlesRemoteSyncPending(
      account.id,
      articleIds,
      true,
    );

    const mode = resolveInoreaderAuthMode(credentials);
    const stored = await rssRepository.getArticlesByIds(account.id, articleIds);
    const aidByArticleId = new Map<string, string>();
    for (const article of stored) {
      if (isInoreaderArticleAid(article.remoteId)) {
        aidByArticleId.set(article.id, article.remoteId);
      }
    }
    if (aidByArticleId.size === 0) {
      for (const [index, remoteId] of remoteIds.entries()) {
        if (!isInoreaderArticleAid(remoteId)) continue;
        const articleId = articleIds[index] ?? articleIds[0];
        if (articleId) aidByArticleId.set(articleId, remoteId);
      }
    }

    if (mode === 'cookie') {
      const cookieHeader = requireCookieHeader(credentials);
      const baseUrl = getBaseUrl(account);
      for (const [articleId, aid] of aidByArticleId) {
        const dedupeKey = `ino-cookie:${account.id}:${articleId}:${isRead ? 1 : 0}`;
        enqueueInoreaderReadSync(async () => {
          try {
            await markInoreaderArticleRead(baseUrl, cookieHeader, aid, isRead);
            await rssRepository.setArticlesRemoteSyncPending(
              account.id,
              [articleId],
              false,
            );
          } catch {
            // 本地已读保留；下次同步对齐 aid 后再试。
          }
        }, dedupeKey);
      }
      return;
    }

    if (mode === 'api') {
      const validRemoteIds = Array.from(
        new Set([...aidByArticleId.values(), ...remoteIds].filter(Boolean)),
      );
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
        const dedupeKey = `ino-api:${account.id}:${isRead ? 1 : 0}:${validRemoteIds.join(',')}`;
        enqueueInoreaderReadSync(async () => {
          try {
            await axios.post(`${baseUrl}/reader/api/0/edit-tag`, payload, {
              timeout: REQUEST_TIMEOUT_MS,
              headers,
            });
            await rssRepository.setArticlesRemoteSyncPending(
              account.id,
              articleIds,
              false,
            );
          } catch {
            // 下次同步再试。
          }
        }, dedupeKey);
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
          remoteId,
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
