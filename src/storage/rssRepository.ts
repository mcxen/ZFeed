import type { CuratedFeedPreset } from '@/rss/defaultFeeds';
import { resolveCuratedFeedUrl } from '@/rss/defaultFeeds';
import { buildFeedId } from '@/rss/parser';
import type {
  ArticleListFilter,
  RssAccountStats,
  RssArticle,
  RssFeed,
} from '@/types/rss';
import { localDatabase } from './localDatabase';

interface FeedRow {
  account_id: string;
  id: string;
  url: string;
  remote_id: string | null;
  site_url: string | null;
  title: string;
  description: string | null;
  icon_url: string | null;
  folder_name: string | null;
  etag: string | null;
  last_modified: string | null;
  last_fetched_at: number | null;
  last_error: string | null;
  created_at: number;
  offline_cache?: number;
  last_cached_at?: number | null;
  unread_count: number | null;
  article_count: number | null;
}

interface ArticleRow {
  account_id: string;
  id: string;
  remote_id: string | null;
  feed_id: string;
  feed_title: string;
  feed_icon_url: string | null;
  folder_name: string | null;
  guid: string;
  title: string;
  link: string;
  author: string | null;
  summary: string;
  content_html: string;
  cover_image: string | null;
  published_at: number;
  fetched_at: number;
  is_read: number;
  is_starred: number;
  read_at: number | null;
  categories_json: string;
  read_sync_pending?: number;
  is_cached?: number;
}

export interface QueryArticlesParams {
  accountId: string;
  filter?: ArticleListFilter | 'history';
  feedId?: string;
  folderName?: string;
  searchQuery?: string;
  limit?: number;
  offset?: number;
}

function mapFeedRow(row: FeedRow): RssFeed {
  return {
    accountId: row.account_id,
    id: row.id,
    url: row.url,
    remoteId: row.remote_id ?? undefined,
    siteUrl: row.site_url ?? undefined,
    title: row.title,
    description: row.description ?? undefined,
    iconUrl: row.icon_url ?? undefined,
    folderName: row.folder_name ?? undefined,
    etag: row.etag ?? undefined,
    lastModified: row.last_modified ?? undefined,
    lastFetchedAt: row.last_fetched_at ?? undefined,
    lastError: row.last_error,
    createdAt: row.created_at,
    offlineCache: Number(row.offline_cache ?? 0) === 1,
    lastCachedAt: row.last_cached_at ?? undefined,
    unreadCount: Number(row.unread_count ?? 0),
    articleCount: Number(row.article_count ?? 0),
  };
}

function parseCategories(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function mapArticleRow(row: ArticleRow): RssArticle {
  return {
    accountId: row.account_id,
    id: row.id,
    remoteId: row.remote_id ?? undefined,
    feedId: row.feed_id,
    feedTitle: row.feed_title,
    feedIconUrl: row.feed_icon_url ?? undefined,
    folderName: row.folder_name ?? undefined,
    guid: row.guid,
    title: row.title,
    link: row.link,
    author: row.author ?? undefined,
    summary: row.summary,
    contentHtml: row.content_html,
    coverImage: row.cover_image ?? undefined,
    publishedAt: row.published_at,
    fetchedAt: row.fetched_at,
    isRead: row.is_read === 1,
    isStarred: row.is_starred === 1,
    readAt: row.read_at ?? undefined,
    categories: parseCategories(row.categories_json),
    remoteSyncPending: Number(row.read_sync_pending ?? 0) === 1,
    isCached: Number(row.is_cached ?? 0) === 1,
  };
}

function startOfLocalDayMs(now = Date.now()): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export class RssRepository {
  /** 本地账号是否尚未完成兴趣引导（无订阅且未标记完成）。 */
  async needsLocalFeedOnboarding(accountId: string): Promise<boolean> {
    return localDatabase.run(async (db) => {
      const meta = await db.getFirstAsync<{ initialized_defaults: number }>(
        'SELECT initialized_defaults FROM rss_account_meta WHERE account_id = ?',
        [accountId],
      );
      if (meta?.initialized_defaults === 1) return false;
      const existingCount = await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM rss_feeds WHERE account_id = ?',
        [accountId],
      );
      return (existingCount?.count ?? 0) === 0;
    });
  }

  /**
   * 兼容旧调用：不再自动灌入默认源。
   * 返回 true 表示仍需引导用户完成兴趣选择。
   */
  async ensureLocalDefaultFeeds(accountId: string): Promise<boolean> {
    return this.needsLocalFeedOnboarding(accountId);
  }

  /** 按用户选择的精选源批量写入，并标记引导完成。 */
  async completeLocalFeedOnboarding(
    accountId: string,
    presets: readonly CuratedFeedPreset[],
    rsshubInstance?: string | null,
  ): Promise<number> {
    return localDatabase.run(async (db) => {
      const now = Date.now();
      let inserted = 0;
      await db.withTransactionAsync(async () => {
        for (const preset of presets) {
          const url = resolveCuratedFeedUrl(preset, rsshubInstance);
          if (!url) continue;
          const feedId = buildFeedId(url);
          const result = await db.runAsync(
            `INSERT OR IGNORE INTO rss_feeds (
              account_id, id, url, site_url, title, description, folder_name, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              accountId,
              feedId,
              url,
              preset.siteUrl,
              preset.title,
              preset.description,
              preset.folderName,
              now,
            ],
          );
          if ((result.changes ?? 0) > 0) inserted += 1;
        }
        await db.runAsync(
          `INSERT INTO rss_account_meta (account_id, initialized_defaults, updated_at)
           VALUES (?, 1, ?)
           ON CONFLICT(account_id) DO UPDATE SET
             initialized_defaults = 1,
             updated_at = excluded.updated_at`,
          [accountId, now],
        );
      });
      return inserted;
    });
  }

  /** Replace the endpoint, keeping the existing feed ID and its articles. */
  async replaceFeedEndpoint(
    accountId: string,
    feedId: string,
    oldUrl: string,
    newUrl: string,
  ): Promise<void> {
    return localDatabase.run(async (db) => {
      const existing = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM rss_feeds WHERE account_id = ? AND url = ?',
        [accountId, newUrl],
      );
      if (existing && existing.id !== feedId) {
        throw new Error('已订阅这个地址，未更改现有订阅');
      }
      const result = await db.runAsync(
        `UPDATE rss_feeds
         SET url = ?, etag = NULL, last_modified = NULL, last_fetched_at = NULL, last_error = NULL
         WHERE account_id = ? AND id = ? AND url = ?`,
        [newUrl, accountId, feedId, oldUrl],
      );
      if (!result.changes) throw new Error('订阅已变更，请刷新后重试');
    });
  }

  /** 跳过引导（不添加源），仅标记完成。 */
  async skipLocalFeedOnboarding(accountId: string): Promise<void> {
    await this.completeLocalFeedOnboarding(accountId, []);
  }

  async listFeeds(accountId: string): Promise<RssFeed[]> {
    return localDatabase.run(async (db) => {
      const rows = await db.getAllAsync<FeedRow>(
        `SELECT
           f.*,
           COALESCE(SUM(CASE WHEN a.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COUNT(a.id) AS article_count
         FROM rss_feeds f
         LEFT JOIN rss_articles a
           ON a.account_id = f.account_id AND a.feed_id = f.id
         WHERE f.account_id = ?
         GROUP BY f.account_id, f.id
         ORDER BY COALESCE(f.folder_name, ''), f.title COLLATE NOCASE ASC`,
        [accountId],
      );
      return rows.map(mapFeedRow);
    });
  }

  async getFeedById(
    accountId: string,
    feedId: string,
  ): Promise<RssFeed | null> {
    return localDatabase.run(async (db) => {
      const row = await db.getFirstAsync<FeedRow>(
        `SELECT
           f.*,
           COALESCE(SUM(CASE WHEN a.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COUNT(a.id) AS article_count
         FROM rss_feeds f
         LEFT JOIN rss_articles a
           ON a.account_id = f.account_id AND a.feed_id = f.id
         WHERE f.account_id = ? AND f.id = ?
         GROUP BY f.account_id, f.id`,
        [accountId, feedId],
      );
      return row ? mapFeedRow(row) : null;
    });
  }

  async upsertFeed(
    feed: Omit<RssFeed, 'unreadCount' | 'articleCount'>,
  ): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `INSERT INTO rss_feeds (
            account_id, id, url, remote_id, site_url, title, description, icon_url,
            folder_name, etag, last_modified, last_fetched_at, last_error, created_at,
            offline_cache, last_cached_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(account_id, id) DO UPDATE SET
            url = excluded.url,
            remote_id = COALESCE(excluded.remote_id, rss_feeds.remote_id),
            site_url = COALESCE(excluded.site_url, rss_feeds.site_url),
            title = excluded.title,
            description = COALESCE(excluded.description, rss_feeds.description),
            icon_url = COALESCE(excluded.icon_url, rss_feeds.icon_url),
            folder_name = COALESCE(excluded.folder_name, rss_feeds.folder_name),
            etag = excluded.etag,
            last_modified = excluded.last_modified,
            last_fetched_at = excluded.last_fetched_at,
            last_error = excluded.last_error,
            offline_cache = COALESCE(?, rss_feeds.offline_cache),
            last_cached_at = COALESCE(excluded.last_cached_at, rss_feeds.last_cached_at)`,
          [
            feed.accountId,
            feed.id,
            feed.url,
            feed.remoteId ?? null,
            feed.siteUrl ?? null,
            feed.title,
            feed.description ?? null,
            feed.iconUrl ?? null,
            feed.folderName ?? null,
            feed.etag ?? null,
            feed.lastModified ?? null,
            feed.lastFetchedAt ?? null,
            feed.lastError ?? null,
            feed.createdAt,
            feed.offlineCache ? 1 : 0,
            feed.lastCachedAt ?? null,
            feed.offlineCache === undefined ? null : feed.offlineCache ? 1 : 0,
          ],
        );
        await db.runAsync(
          `UPDATE rss_articles
           SET feed_title = ?,
               feed_icon_url = COALESCE(?, feed_icon_url),
               folder_name = ?
           WHERE account_id = ? AND feed_id = ?`,
          [
            feed.title,
            feed.iconUrl ?? null,
            feed.folderName ?? null,
            feed.accountId,
            feed.id,
          ],
        );
      });
    });
  }

  async updateFeedMetadata(
    accountId: string,
    feedId: string,
    patch: Partial<
      Pick<
        RssFeed,
        | 'title'
        | 'siteUrl'
        | 'description'
        | 'iconUrl'
        | 'folderName'
        | 'etag'
        | 'lastModified'
        | 'lastFetchedAt'
        | 'lastError'
        | 'offlineCache'
        | 'lastCachedAt'
      >
    >,
    expectedUrl?: string,
  ): Promise<boolean> {
    return localDatabase.run(async (db) => {
      const existing = await db.getFirstAsync<FeedRow>(
        'SELECT * FROM rss_feeds WHERE account_id = ? AND id = ?',
        [accountId, feedId],
      );
      if (!existing || (expectedUrl && existing.url !== expectedUrl))
        return false;

      const nextTitle = patch.title ?? existing.title;
      const nextSiteUrl =
        'siteUrl' in patch ? (patch.siteUrl ?? null) : existing.site_url;
      const nextDescription =
        'description' in patch
          ? (patch.description ?? null)
          : existing.description;
      const nextIconUrl =
        'iconUrl' in patch ? (patch.iconUrl ?? null) : existing.icon_url;
      const nextFolderName =
        'folderName' in patch
          ? (patch.folderName ?? null)
          : existing.folder_name;
      const nextEtag = 'etag' in patch ? (patch.etag ?? null) : existing.etag;
      const nextLastModified =
        'lastModified' in patch
          ? (patch.lastModified ?? null)
          : existing.last_modified;
      const nextLastFetchedAt =
        'lastFetchedAt' in patch
          ? (patch.lastFetchedAt ?? null)
          : existing.last_fetched_at;
      const nextLastError =
        'lastError' in patch ? (patch.lastError ?? null) : existing.last_error;
      const nextOfflineCache =
        'offlineCache' in patch
          ? patch.offlineCache
            ? 1
            : 0
          : (existing.offline_cache ?? 0);
      const nextLastCachedAt =
        'lastCachedAt' in patch
          ? (patch.lastCachedAt ?? null)
          : (existing.last_cached_at ?? null);

      await db.withTransactionAsync(async () => {
        await db.runAsync(
          `UPDATE rss_feeds
           SET title = ?, site_url = ?, description = ?, icon_url = ?,
               folder_name = ?, etag = ?, last_modified = ?, last_fetched_at = ?, last_error = ?,
               offline_cache = ?, last_cached_at = ?
           WHERE account_id = ? AND id = ?`,
          [
            nextTitle,
            nextSiteUrl,
            nextDescription,
            nextIconUrl,
            nextFolderName,
            nextEtag,
            nextLastModified,
            nextLastFetchedAt,
            nextLastError,
            nextOfflineCache,
            nextLastCachedAt,
            accountId,
            feedId,
          ],
        );
        await db.runAsync(
          `UPDATE rss_articles
           SET feed_title = ?, feed_icon_url = ?, folder_name = ?
           WHERE account_id = ? AND feed_id = ?`,
          [nextTitle, nextIconUrl, nextFolderName, accountId, feedId],
        );
      });
      return true;
    });
  }

  async deleteFeed(accountId: string, feedId: string): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        await db.runAsync(
          'DELETE FROM rss_articles WHERE account_id = ? AND feed_id = ?',
          [accountId, feedId],
        );
        await db.runAsync(
          'DELETE FROM rss_feeds WHERE account_id = ? AND id = ?',
          [accountId, feedId],
        );
      });
    });
  }

  async upsertArticles(
    accountId: string,
    articles: readonly RssArticle[],
    options: { syncRemoteFlags?: boolean } = {},
  ): Promise<void> {
    if (articles.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const article of articles) {
          await db.runAsync(
            options.syncRemoteFlags
              ? `INSERT INTO rss_articles (
                  account_id, id, remote_id, feed_id, feed_title, feed_icon_url,
                  folder_name, guid, title, link, author, summary, content_html,
                  cover_image, published_at, fetched_at, is_read, is_starred,
                  read_at, categories_json, is_cached
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(account_id, id) DO UPDATE SET
                  remote_id = COALESCE(excluded.remote_id, rss_articles.remote_id),
                  feed_title = excluded.feed_title,
                  feed_icon_url = COALESCE(excluded.feed_icon_url, rss_articles.feed_icon_url),
                  folder_name = excluded.folder_name,
                  title = excluded.title,
                  link = excluded.link,
                  author = COALESCE(excluded.author, rss_articles.author),
                  summary = excluded.summary,
                  content_html = CASE
                    WHEN length(excluded.content_html) >= length(rss_articles.content_html)
                    THEN excluded.content_html
                    ELSE rss_articles.content_html
                  END,
                  cover_image = COALESCE(excluded.cover_image, rss_articles.cover_image),
                  published_at = excluded.published_at,
                  fetched_at = excluded.fetched_at,
                  is_read = CASE
                    WHEN rss_articles.read_sync_pending = 1 THEN rss_articles.is_read
                    ELSE excluded.is_read
                  END,
                  is_starred = excluded.is_starred,
                  read_at = COALESCE(rss_articles.read_at, excluded.read_at),
                  categories_json = excluded.categories_json,
                  is_cached = CASE
                    WHEN excluded.is_cached = 1 OR rss_articles.is_cached = 1 THEN 1
                    ELSE 0
                  END`
              : `INSERT INTO rss_articles (
                  account_id, id, remote_id, feed_id, feed_title, feed_icon_url,
                  folder_name, guid, title, link, author, summary, content_html,
                  cover_image, published_at, fetched_at, is_read, is_starred,
                  read_at, categories_json, is_cached
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(account_id, id) DO UPDATE SET
                  remote_id = COALESCE(excluded.remote_id, rss_articles.remote_id),
                  feed_title = excluded.feed_title,
                  feed_icon_url = COALESCE(excluded.feed_icon_url, rss_articles.feed_icon_url),
                  folder_name = excluded.folder_name,
                  title = excluded.title,
                  link = excluded.link,
                  author = COALESCE(excluded.author, rss_articles.author),
                  summary = excluded.summary,
                  content_html = CASE
                    WHEN length(excluded.content_html) >= length(rss_articles.content_html)
                    THEN excluded.content_html
                    ELSE rss_articles.content_html
                  END,
                  cover_image = COALESCE(excluded.cover_image, rss_articles.cover_image),
                  published_at = excluded.published_at,
                  fetched_at = excluded.fetched_at,
                  categories_json = excluded.categories_json,
                  is_cached = CASE
                    WHEN excluded.is_cached = 1 OR rss_articles.is_cached = 1 THEN 1
                    ELSE 0
                  END`,
            [
              accountId,
              article.id,
              article.remoteId ?? null,
              article.feedId,
              article.feedTitle,
              article.feedIconUrl ?? null,
              article.folderName ?? null,
              article.guid,
              article.title,
              article.link,
              article.author ?? null,
              article.summary,
              article.contentHtml,
              article.coverImage ?? null,
              article.publishedAt,
              article.fetchedAt,
              article.isRead ? 1 : 0,
              article.isStarred ? 1 : 0,
              article.readAt ?? null,
              JSON.stringify(article.categories ?? []),
              article.isCached ? 1 : 0,
            ],
          );
        }
      });
    });
  }

  async queryArticles({
    accountId,
    filter = 'all',
    feedId,
    folderName,
    searchQuery,
    limit = 30,
    offset = 0,
  }: QueryArticlesParams): Promise<RssArticle[]> {
    return localDatabase.run(async (db) => {
      const clauses = ['account_id = ?'];
      const parameters: Array<string | number> = [accountId];

      if (feedId) {
        clauses.push('feed_id = ?');
        parameters.push(feedId);
      }
      if (folderName) {
        clauses.push('folder_name = ?');
        parameters.push(folderName);
      }
      if (filter === 'unread') {
        clauses.push('is_read = 0');
      } else if (filter === 'today') {
        clauses.push('published_at >= ?');
        parameters.push(startOfLocalDayMs());
      } else if (filter === 'starred') {
        clauses.push('is_starred = 1');
      } else if (filter === 'history') {
        clauses.push('read_at IS NOT NULL');
      }

      const trimmedQuery = searchQuery?.trim();
      if (trimmedQuery) {
        const pattern = `%${trimmedQuery}%`;
        clauses.push(
          "(title LIKE ? COLLATE NOCASE OR summary LIKE ? COLLATE NOCASE OR feed_title LIKE ? COLLATE NOCASE OR COALESCE(author, '') LIKE ? COLLATE NOCASE)",
        );
        parameters.push(pattern, pattern, pattern, pattern);
      }

      const orderBy =
        filter === 'history'
          ? 'read_at DESC, published_at DESC'
          : 'published_at DESC, fetched_at DESC';
      parameters.push(Math.max(1, limit), Math.max(0, offset));

      const rows = await db.getAllAsync<ArticleRow>(
        `SELECT * FROM rss_articles
         WHERE ${clauses.join(' AND ')}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
        parameters,
      );
      return rows.map(mapArticleRow);
    });
  }

  async getArticleById(
    accountId: string,
    articleId: string,
  ): Promise<RssArticle | null> {
    return localDatabase.run(async (db) => {
      const row = await db.getFirstAsync<ArticleRow>(
        'SELECT * FROM rss_articles WHERE account_id = ? AND id = ?',
        [accountId, articleId],
      );
      return row ? mapArticleRow(row) : null;
    });
  }

  async getArticlesByIds(
    accountId: string,
    articleIds: readonly string[],
  ): Promise<RssArticle[]> {
    if (articleIds.length === 0) return [];
    const unique = Array.from(new Set(articleIds));
    return localDatabase.run(async (db) => {
      const placeholders = unique.map(() => '?').join(',');
      const rows = await db.getAllAsync<ArticleRow>(
        `SELECT * FROM rss_articles
         WHERE account_id = ? AND id IN (${placeholders})`,
        [accountId, ...unique],
      );
      return rows.map(mapArticleRow);
    });
  }

  async bindArticleRemoteIds(
    accountId: string,
    bindings: ReadonlyArray<{ id: string; remoteId: string }>,
  ): Promise<void> {
    if (bindings.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const binding of bindings) {
          await db.runAsync(
            `UPDATE rss_articles
             SET remote_id = ?
             WHERE account_id = ? AND id = ?`,
            [binding.remoteId, accountId, binding.id],
          );
        }
      });
    });
  }

  async applyRemoteReadIfNotPending(
    accountId: string,
    updates: ReadonlyArray<{ id: string; isRead: boolean }>,
  ): Promise<void> {
    if (updates.length === 0) return;
    const now = Date.now();
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const update of updates) {
          await db.runAsync(
            `UPDATE rss_articles
             SET is_read = ?,
                 read_at = CASE
                   WHEN ? = 1 THEN COALESCE(read_at, ?)
                   ELSE read_at
                 END
             WHERE account_id = ? AND id = ? AND read_sync_pending = 0`,
            [
              update.isRead ? 1 : 0,
              update.isRead ? 1 : 0,
              now,
              accountId,
              update.id,
            ],
          );
        }
      });
    });
  }

  async setArticlesRemoteSyncPending(
    accountId: string,
    articleIds: readonly string[],
    pending: boolean,
  ): Promise<void> {
    if (articleIds.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const id of articleIds) {
          await db.runAsync(
            `UPDATE rss_articles
             SET read_sync_pending = ?
             WHERE account_id = ? AND id = ?`,
            [pending ? 1 : 0, accountId, id],
          );
        }
      });
    });
  }

  async listArticlesPendingRemoteSync(
    accountId: string,
  ): Promise<RssArticle[]> {
    return localDatabase.run(async (db) => {
      const rows = await db.getAllAsync<ArticleRow>(
        `SELECT * FROM rss_articles
         WHERE account_id = ? AND read_sync_pending = 1
         LIMIT 500`,
        [accountId],
      );
      return rows.map(mapArticleRow);
    });
  }

  async setArticlesRead(
    accountId: string,
    articleIds: readonly string[],
    isRead: boolean,
  ): Promise<void> {
    if (articleIds.length === 0) return;
    await localDatabase.run(async (db) => {
      const now = Date.now();
      await db.withTransactionAsync(async () => {
        for (const id of articleIds) {
          await db.runAsync(
            `UPDATE rss_articles
             SET is_read = ?,
                 read_at = CASE WHEN ? = 1 THEN COALESCE(read_at, ?) ELSE read_at END
             WHERE account_id = ? AND id = ?`,
            [isRead ? 1 : 0, isRead ? 1 : 0, now, accountId, id],
          );
        }
      });
    });
  }

  async markAllRead(
    accountId: string,
    scope: { feedId?: string; folderName?: string } = {},
  ): Promise<void> {
    await localDatabase.run(async (db) => {
      const clauses = ['account_id = ?', 'is_read = 0'];
      const parameters: Array<string | number> = [accountId];
      if (scope.feedId) {
        clauses.push('feed_id = ?');
        parameters.push(scope.feedId);
      }
      if (scope.folderName) {
        clauses.push('folder_name = ?');
        parameters.push(scope.folderName);
      }
      await db.runAsync(
        `UPDATE rss_articles SET is_read = 1 WHERE ${clauses.join(' AND ')}`,
        parameters,
      );
    });
  }

  async deleteArticles(
    accountId: string,
    articleIds: readonly string[],
  ): Promise<void> {
    if (articleIds.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const id of articleIds) {
          await db.runAsync(
            'DELETE FROM rss_articles WHERE account_id = ? AND id = ?',
            [accountId, id],
          );
        }
      });
    });
  }

  async setArticleStarred(
    accountId: string,
    articleId: string,
    isStarred: boolean,
  ): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.runAsync(
        'UPDATE rss_articles SET is_starred = ? WHERE account_id = ? AND id = ?',
        [isStarred ? 1 : 0, accountId, articleId],
      );
    });
  }

  async recordArticleRead(
    accountId: string,
    articleId: string,
    recordHistory: boolean,
  ): Promise<void> {
    if (!recordHistory) return;
    await localDatabase.run(async (db) => {
      await db.runAsync(
        'UPDATE rss_articles SET read_at = ? WHERE account_id = ? AND id = ?',
        [Date.now(), accountId, articleId],
      );
    });
  }

  async clearReadHistory(accountId: string): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.runAsync(
        'UPDATE rss_articles SET read_at = NULL WHERE account_id = ? AND read_at IS NOT NULL',
        [accountId],
      );
    });
  }

  async removeReadHistory(
    accountId: string,
    articleIds: readonly string[],
  ): Promise<void> {
    if (articleIds.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const id of articleIds) {
          await db.runAsync(
            'UPDATE rss_articles SET read_at = NULL WHERE account_id = ? AND id = ?',
            [accountId, id],
          );
        }
      });
    });
  }

  async pruneReadArticles(accountId: string, keepDays = 30): Promise<number> {
    const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
    return localDatabase.run(async (db) => {
      const result = await db.runAsync(
        `DELETE FROM rss_articles
         WHERE account_id = ? AND is_read = 1 AND is_starred = 0 AND fetched_at < ?`,
        [accountId, cutoff],
      );
      return Number(result.changes ?? 0);
    });
  }

  async clearAccountData(accountId: string): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM rss_articles WHERE account_id = ?', [
          accountId,
        ]);
        await db.runAsync('DELETE FROM rss_feeds WHERE account_id = ?', [
          accountId,
        ]);
        await db.runAsync('DELETE FROM rss_account_meta WHERE account_id = ?', [
          accountId,
        ]);
      });
    });
  }

  async getAccountStats(accountId: string): Promise<RssAccountStats> {
    return localDatabase.run(async (db) => {
      const feedRow = await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM rss_feeds WHERE account_id = ?',
        [accountId],
      );
      const articleRow = await db.getFirstAsync<{
        article_count: number;
        unread_count: number;
        starred_count: number;
      }>(
        `SELECT
           COUNT(*) AS article_count,
           COALESCE(SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COALESCE(SUM(CASE WHEN is_starred = 1 THEN 1 ELSE 0 END), 0) AS starred_count
         FROM rss_articles
         WHERE account_id = ?`,
        [accountId],
      );
      return {
        feedCount: Number(feedRow?.count ?? 0),
        articleCount: Number(articleRow?.article_count ?? 0),
        unreadCount: Number(articleRow?.unread_count ?? 0),
        starredCount: Number(articleRow?.starred_count ?? 0),
      };
    });
  }

  async setFeedOfflineCache(
    accountId: string,
    feedId: string,
    enabled: boolean,
  ): Promise<void> {
    await this.updateFeedMetadata(accountId, feedId, {
      offlineCache: enabled,
    });
  }

  async listOfflineCacheFeeds(accountId: string): Promise<RssFeed[]> {
    return localDatabase.run(async (db) => {
      const rows = await db.getAllAsync<FeedRow>(
        `SELECT
           f.*,
           COALESCE(SUM(CASE WHEN a.is_read = 0 THEN 1 ELSE 0 END), 0) AS unread_count,
           COUNT(a.id) AS article_count
         FROM rss_feeds f
         LEFT JOIN rss_articles a
           ON a.account_id = f.account_id AND a.feed_id = f.id
         WHERE f.account_id = ? AND f.offline_cache = 1
         GROUP BY f.account_id, f.id
         ORDER BY COALESCE(f.last_cached_at, 0) ASC, f.title COLLATE NOCASE ASC`,
        [accountId],
      );
      return rows.map(mapFeedRow);
    });
  }

  async listArticlesNeedingCache(
    accountId: string,
    options: { feedId?: string; limit?: number } = {},
  ): Promise<RssArticle[]> {
    const limit = Math.max(1, options.limit ?? 20);
    return localDatabase.run(async (db) => {
      const clauses = ['account_id = ?', 'is_cached = 0'];
      const parameters: Array<string | number> = [accountId];
      if (options.feedId) {
        clauses.push('feed_id = ?');
        parameters.push(options.feedId);
      }
      parameters.push(limit);
      const rows = await db.getAllAsync<ArticleRow>(
        `SELECT * FROM rss_articles
         WHERE ${clauses.join(' AND ')}
         ORDER BY is_read ASC, published_at DESC, fetched_at DESC
         LIMIT ?`,
        parameters,
      );
      return rows.map(mapArticleRow);
    });
  }

  async updateArticleCachedContent(
    accountId: string,
    articleId: string,
    contentHtml: string,
    coverImage?: string,
  ): Promise<void> {
    await localDatabase.run(async (db) => {
      await db.runAsync(
        `UPDATE rss_articles
         SET content_html = CASE
               WHEN length(?) > length(content_html) THEN ?
               ELSE content_html
             END,
             cover_image = COALESCE(cover_image, ?),
             is_cached = 1
         WHERE account_id = ? AND id = ?`,
        [contentHtml, contentHtml, coverImage ?? null, accountId, articleId],
      );
    });
  }

  async markArticlesCached(
    accountId: string,
    articleIds: readonly string[],
  ): Promise<void> {
    if (articleIds.length === 0) return;
    await localDatabase.run(async (db) => {
      await db.withTransactionAsync(async () => {
        for (const id of articleIds) {
          await db.runAsync(
            `UPDATE rss_articles
             SET is_cached = 1
             WHERE account_id = ? AND id = ?`,
            [accountId, id],
          );
        }
      });
    });
  }

  async getFeedCacheSummary(
    accountId: string,
    feedId: string,
  ): Promise<{ totalCount: number; cachedCount: number }> {
    return localDatabase.run(async (db) => {
      const row = await db.getFirstAsync<{
        total_count: number;
        cached_count: number;
      }>(
        `SELECT
           COUNT(*) AS total_count,
           COALESCE(SUM(CASE WHEN is_cached = 1 THEN 1 ELSE 0 END), 0) AS cached_count
         FROM rss_articles
         WHERE account_id = ? AND feed_id = ?`,
        [accountId, feedId],
      );
      return {
        totalCount: Number(row?.total_count ?? 0),
        cachedCount: Number(row?.cached_count ?? 0),
      };
    });
  }
}

export const rssRepository = new RssRepository();
