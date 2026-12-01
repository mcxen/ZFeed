import { rssRepository } from '@/storage/rssRepository';
import {
  getActiveSourceAccount,
  loadSourceCredentials,
  useSourceStore,
} from '@/store/useSourceStore';
import type {
  OpmlOutlineEntry,
  RssArticle,
  RssFeed,
  SourceAccount,
  SourceCredentials,
} from '@/types/rss';
import { cacheFeedArticles, type FeedCacheResult } from './articleCache';
import { parseOpml, serializeOpml } from './opml';
import { getSourceProvider } from './providers/registry';
import type {
  ConnectionTestResult,
  SourceSyncMode,
  SourceSyncOptions,
  SubscribeOptions,
  SyncResult,
} from './providers/types';

/** 首页下拉：拉正文并刷新列表，已读回写走后台。 */
export const USER_FEED_SYNC_OPTIONS: SourceSyncOptions = {
  mode: 'full',
  skipRemotePush: true,
};

/** 进程内闲时同步：轻量拉未读集合 + 回写待上传已读，不刷新 UI。 */
export const BACKGROUND_SOURCE_SYNC_OPTIONS: SourceSyncOptions = {
  mode: 'background',
};

type InflightSync = {
  mode: SourceSyncMode;
  promise: Promise<SyncResult>;
};

const inflightByAccount = new Map<string, InflightSync>();

async function resolveContext(accountId?: string): Promise<{
  account: SourceAccount;
  credentials: SourceCredentials | null;
}> {
  const state = useSourceStore.getState();
  const account = accountId
    ? (state.accounts.find((item) => item.id === accountId) ??
      getActiveSourceAccount())
    : getActiveSourceAccount();
  const provider = getSourceProvider(account.type);
  const credentials = provider.meta.capabilities.requiresCredentials
    ? await loadSourceCredentials(account.id)
    : null;
  return { account, credentials };
}

export async function testSourceConnection(
  account: SourceAccount,
  credentials: SourceCredentials | null,
): Promise<ConnectionTestResult> {
  const provider = getSourceProvider(account.type);
  return provider.testConnection(account, credentials);
}

export async function syncActiveSource(
  accountId?: string,
  options?: SourceSyncOptions,
): Promise<SyncResult> {
  const { account, credentials } = await resolveContext(accountId);
  const requested: SourceSyncMode =
    options?.mode === 'background' ? 'background' : 'full';

  for (;;) {
    const existing = inflightByAccount.get(account.id);
    if (existing) {
      if (requested !== 'full' || existing.mode === 'full') {
        return existing.promise;
      }
      await existing.promise.catch(() => undefined);
      continue;
    }

    const promise = runSourceSync(account, credentials, options).finally(() => {
      if (inflightByAccount.get(account.id)?.promise === promise) {
        inflightByAccount.delete(account.id);
      }
    });
    inflightByAccount.set(account.id, { mode: requested, promise });
    return promise;
  }
}

async function runSourceSync(
  account: SourceAccount,
  credentials: SourceCredentials | null,
  options?: SourceSyncOptions,
): Promise<SyncResult> {
  const provider = getSourceProvider(account.type);
  try {
    const result = await provider.syncAll(account, credentials, options);
    useSourceStore.getState().updateAccountStatus(account.id, {
      authStatus: 'ready',
      lastSyncedAt: Date.now(),
      lastError:
        result.failedFeeds > 0 && result.syncedFeeds === 0
          ? result.errors[0]?.message || '部分订阅源同步失败'
          : null,
    });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : '同步失败';
    useSourceStore.getState().updateAccountStatus(account.id, {
      authStatus: 'error',
      lastError: message,
    });
    throw error;
  }
}

export async function syncSingleFeed(
  feed: RssFeed,
  accountId?: string,
): Promise<number> {
  const { account, credentials } = await resolveContext(
    accountId ?? feed.accountId,
  );
  const provider = getSourceProvider(account.type);
  return provider.syncFeed(account, feed, credentials);
}

export async function subscribeFeed(
  options: SubscribeOptions,
  accountId?: string,
): Promise<RssFeed> {
  const { account, credentials } = await resolveContext(accountId);
  const provider = getSourceProvider(account.type);
  return provider.subscribe(account, options, credentials);
}

export async function unsubscribeFeed(
  feed: RssFeed,
  accountId?: string,
): Promise<void> {
  const { account, credentials } = await resolveContext(
    accountId ?? feed.accountId,
  );
  const provider = getSourceProvider(account.type);
  await provider.unsubscribe(account, feed, credentials);
}

export async function toggleArticleReadState(
  article: Pick<RssArticle, 'accountId' | 'id' | 'remoteId' | 'isRead'>,
  nextRead = !article.isRead,
): Promise<boolean> {
  const { account, credentials } = await resolveContext(article.accountId);
  const provider = getSourceProvider(account.type);
  await provider.setReadState(
    account,
    [article.id],
    article.remoteId ? [article.remoteId] : [],
    nextRead,
    credentials,
  );
  return nextRead;
}

export async function markArticlesReadState(
  articles: ReadonlyArray<Pick<RssArticle, 'accountId' | 'id' | 'remoteId'>>,
  isRead: boolean,
  accountId?: string,
): Promise<void> {
  if (articles.length === 0) return;
  const resolvedAccountId = accountId ?? articles[0].accountId;
  const { account, credentials } = await resolveContext(resolvedAccountId);
  const provider = getSourceProvider(account.type);
  await provider.setReadState(
    account,
    articles.map((item) => item.id),
    articles
      .map((item) => item.remoteId)
      .filter((id): id is string => Boolean(id)),
    isRead,
    credentials,
  );
}

export async function markFeedOrAllRead(
  scope: { feedId?: string; folderName?: string } = {},
  accountId?: string,
): Promise<void> {
  const { account, credentials } = await resolveContext(accountId);
  const provider = getSourceProvider(account.type);
  if (provider.meta.capabilities.supportsRemoteReadState) {
    const unread = await rssRepository.queryArticles({
      accountId: account.id,
      filter: 'unread',
      feedId: scope.feedId,
      folderName: scope.folderName,
      limit: 500,
      offset: 0,
    });
    if (unread.length > 0) {
      await provider.setReadState(
        account,
        unread.map((item) => item.id),
        unread
          .map((item) => item.remoteId)
          .filter((id): id is string => Boolean(id)),
        true,
        credentials,
      );
      return;
    }
  }
  await rssRepository.markAllRead(account.id, scope);
}

export async function toggleArticleStarState(
  article: Pick<RssArticle, 'accountId' | 'id' | 'remoteId' | 'isStarred'>,
  nextStarred = !article.isStarred,
): Promise<boolean> {
  const { account, credentials } = await resolveContext(article.accountId);
  const provider = getSourceProvider(account.type);
  await provider.setStarredState(
    account,
    article.id,
    article.remoteId,
    nextStarred,
    credentials,
  );
  return nextStarred;
}

export interface OpmlImportSummary {
  total: number;
  imported: number;
  failed: number;
  errors: Array<{ url: string; message: string }>;
}

export async function importOpmlEntries(
  entries: readonly OpmlOutlineEntry[],
  accountId?: string,
): Promise<OpmlImportSummary> {
  const { account, credentials } = await resolveContext(accountId);
  const provider = getSourceProvider(account.type);
  let imported = 0;
  let failed = 0;
  const errors: Array<{ url: string; message: string }> = [];

  for (const entry of entries) {
    try {
      await provider.subscribe(
        account,
        {
          url: entry.url,
          title: entry.title,
          folderName: entry.folderName,
        },
        credentials,
      );
      imported += 1;
    } catch (error) {
      failed += 1;
      errors.push({
        url: entry.url,
        message: error instanceof Error ? error.message : '导入失败',
      });
    }
  }

  return { total: entries.length, imported, failed, errors };
}

export async function importOpmlXml(
  xml: string,
  accountId?: string,
): Promise<OpmlImportSummary> {
  const entries = parseOpml(xml);
  return importOpmlEntries(entries, accountId);
}

export async function exportAccountOpml(accountId?: string): Promise<string> {
  const { account } = await resolveContext(accountId);
  const feeds = await rssRepository.listFeeds(account.id);
  return serializeOpml(feeds, `知新 (ZFeed) · ${account.name}`);
}

export async function setFeedOfflineCache(
  feed: Pick<RssFeed, 'accountId' | 'id'>,
  enabled: boolean,
  accountId?: string,
): Promise<void> {
  const resolvedAccountId = accountId ?? feed.accountId;
  await rssRepository.setFeedOfflineCache(resolvedAccountId, feed.id, enabled);
}

export async function cacheSingleFeed(
  feed: RssFeed,
  accountId?: string,
  options: { limit?: number } = {},
): Promise<FeedCacheResult> {
  const resolvedAccountId = accountId ?? feed.accountId;
  return cacheFeedArticles(resolvedAccountId, feed, {
    limit: options.limit,
    syncFeed: () => syncSingleFeed(feed, resolvedAccountId),
  });
}
