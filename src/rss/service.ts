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
import { parseOpml, serializeOpml } from './opml';
import { getSourceProvider } from './providers/registry';
import type {
  ConnectionTestResult,
  SubscribeOptions,
  SyncResult,
} from './providers/types';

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
): Promise<SyncResult> {
  const { account, credentials } = await resolveContext(accountId);
  const provider = getSourceProvider(account.type);
  try {
    const result = await provider.syncAll(account, credentials);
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
