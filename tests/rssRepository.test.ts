import { CURATED_FEED_PRESETS } from '../src/rss/defaultFeeds';
import { rssRepository } from '../src/storage/rssRepository';
import type { RssArticle, RssFeed } from '../src/types/rss';

type SqliteParam = string | number | null | Uint8Array;

function mockCreateInMemoryExpoSqliteDatabase() {
  const { DatabaseSync } = jest.requireActual(
    'node:sqlite',
  ) as typeof import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  let inTx = false;
  return {
    execAsync: async (sql: string) => {
      db.exec(sql);
    },
    getFirstAsync: async <T>(sql: string, params?: SqliteParam[]) => {
      const stmt = db.prepare(sql);
      const row = (params?.length ? stmt.get(...params) : stmt.get()) as
        | T
        | undefined;
      return row ?? null;
    },
    getAllAsync: async <T>(sql: string, params?: SqliteParam[]) => {
      const stmt = db.prepare(sql);
      return (params?.length ? stmt.all(...params) : stmt.all()) as T[];
    },
    runAsync: async (sql: string, params?: SqliteParam[]) => {
      const stmt = db.prepare(sql);
      const info = params?.length ? stmt.run(...params) : stmt.run();
      return {
        changes: Number(info.changes ?? 0),
        lastInsertRowId: Number(info.lastInsertRowid ?? 0),
      };
    },
    withTransactionAsync: async (fn: () => Promise<void>) => {
      if (inTx) {
        await fn();
        return;
      }
      inTx = true;
      db.exec('BEGIN');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      } finally {
        inTx = false;
      }
    },
    closeAsync: async () => {
      db.close();
    },
  };
}

let mockMemoryDb: ReturnType<
  typeof mockCreateInMemoryExpoSqliteDatabase
> | null = null;

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => {
    mockMemoryDb = mockCreateInMemoryExpoSqliteDatabase();
    return mockMemoryDb;
  }),
}));

beforeEach(async () => {
  await rssRepository.clearAccountData('local-default');
  await rssRepository.clearAccountData('feedly-1');
  await rssRepository.clearAccountData('ino-cookie');
});

afterAll(async () => {
  if (mockMemoryDb) {
    await mockMemoryDb.closeAsync();
  }
});

describe('rssRepository with real SQLite migrations (v1..v6)', () => {
  test('does not auto-seed feeds until onboarding completes', async () => {
    expect(await rssRepository.needsLocalFeedOnboarding('local-default')).toBe(
      true,
    );
    expect(await rssRepository.ensureLocalDefaultFeeds('local-default')).toBe(
      true,
    );
    expect(await rssRepository.listFeeds('local-default')).toHaveLength(0);

    const selected = CURATED_FEED_PRESETS.filter(
      (preset) => preset.initialDefault,
    );
    const inserted = await rssRepository.completeLocalFeedOnboarding(
      'local-default',
      selected,
    );
    expect(inserted).toBe(selected.length);
    expect(await rssRepository.needsLocalFeedOnboarding('local-default')).toBe(
      false,
    );
    expect(await rssRepository.listFeeds('local-default')).toHaveLength(
      selected.length,
    );
  });

  test('switches a feed endpoint in place and rejects stale metadata from the old endpoint', async () => {
    const id = 'old-rsshub';
    const accountId = 'local-default';
    const url = 'https://rsshub.app/36kr/news/latest';
    const newUrl = 'https://feeds.example.com/36kr/news/latest';
    await rssRepository.upsertFeed({
      accountId,
      id,
      url,
      title: '财经',
      createdAt: 1,
      etag: 'old',
      lastModified: 'old',
      lastFetchedAt: 222,
      lastError: 'HTTP 403',
      offlineCache: true,
      folderName: '商业',
    });
    await rssRepository.upsertArticles(accountId, [
      {
        accountId,
        id: 'saved-article',
        feedId: id,
        feedTitle: '财经',
        guid: 'guid',
        title: '已保存文章',
        link: 'https://example.com/article',
        summary: '',
        contentHtml: '<p>已保存</p>',
        publishedAt: 1,
        fetchedAt: 1,
        isRead: true,
        isStarred: true,
        categories: [],
      },
    ]);
    await rssRepository.replaceFeedEndpoint(accountId, id, url, newUrl);
    await expect(
      rssRepository.updateFeedMetadata(
        accountId,
        id,
        { lastError: 'old response' },
        url,
      ),
    ).resolves.toBe(false);
    const [feed] = await rssRepository.listFeeds(accountId);
    expect(feed).toMatchObject({
      id,
      url: newUrl,
      offlineCache: true,
      folderName: '商业',
      lastError: null,
    });
    expect(feed?.etag).toBeUndefined();
    expect(feed?.lastModified).toBeUndefined();
    expect(feed?.lastFetchedAt).toBeUndefined();
    await expect(
      rssRepository.getArticleById(accountId, 'saved-article'),
    ).resolves.toMatchObject({ feedId: id, isRead: true, isStarred: true });
  });

  test('never replaces an endpoint on a different account or overwrites a duplicate', async () => {
    const accountId = 'local-default';
    const old = 'https://rsshub.app/36kr/news/latest';
    const target = 'https://feeds.example.com/36kr/news/latest';
    await rssRepository.upsertFeed({
      accountId,
      id: 'old',
      url: old,
      title: 'Old',
      createdAt: 1,
    });
    await rssRepository.upsertFeed({
      accountId,
      id: 'target',
      url: target,
      title: 'Target',
      createdAt: 2,
    });
    await expect(
      rssRepository.replaceFeedEndpoint(accountId, 'old', old, target),
    ).rejects.toThrow('已订阅这个地址');
    await expect(
      rssRepository.replaceFeedEndpoint('feedly-1', 'old', old, target),
    ).rejects.toThrow('订阅已变更');
    expect(
      (await rssRepository.listFeeds(accountId)).map((feed) => feed.url).sort(),
    ).toEqual([old, target].sort());
  });

  test('manages feeds, unread counts, metadata propagation, and cascade delete', async () => {
    const feed: Omit<RssFeed, 'unreadCount' | 'articleCount'> = {
      accountId: 'local-default',
      id: 'feed_tech',
      url: 'https://tech.example.com/rss.xml',
      siteUrl: 'https://tech.example.com',
      title: 'Tech Blog',
      folderName: 'Tech',
      createdAt: 1000,
    };
    await rssRepository.upsertFeed(feed);

    const now = Date.now();
    const articles: RssArticle[] = [
      {
        accountId: 'local-default',
        id: 'art_1',
        feedId: 'feed_tech',
        feedTitle: 'Tech Blog',
        folderName: 'Tech',
        guid: 'g1',
        title: 'Unread One',
        link: 'https://tech.example.com/1',
        summary: 'Summary one',
        contentHtml: '<p>Full HTML content that is longer</p>',
        publishedAt: now - 1000,
        fetchedAt: now,
        isRead: false,
        isStarred: false,
        categories: ['TS'],
      },
      {
        accountId: 'local-default',
        id: 'art_2',
        feedId: 'feed_tech',
        feedTitle: 'Tech Blog',
        folderName: 'Tech',
        guid: 'g2',
        title: 'Read Starred Two',
        link: 'https://tech.example.com/2',
        summary: 'Summary two',
        contentHtml: '<p>Short</p>',
        publishedAt: now - 500,
        fetchedAt: now,
        isRead: true,
        isStarred: true,
        readAt: now - 100,
        categories: [],
      },
    ];
    await rssRepository.upsertArticles('local-default', articles);

    const loadedFeed = await rssRepository.getFeedById(
      'local-default',
      'feed_tech',
    );
    expect(loadedFeed).toMatchObject({
      title: 'Tech Blog',
      unreadCount: 1,
      articleCount: 2,
    });

    await rssRepository.updateFeedMetadata('local-default', 'feed_tech', {
      title: 'Renamed Tech',
      folderName: 'Engineering',
    });
    const updatedArt = await rssRepository.getArticleById(
      'local-default',
      'art_1',
    );
    expect(updatedArt?.feedTitle).toBe('Renamed Tech');
    expect(updatedArt?.folderName).toBe('Engineering');

    await rssRepository.deleteFeed('local-default', 'feed_tech');
    expect(
      await rssRepository.getFeedById('local-default', 'feed_tech'),
    ).toBeNull();
    expect(
      await rssRepository.getArticleById('local-default', 'art_1'),
    ).toBeNull();
  });

  test('preserves local read/star flags on default upsert and overwrites on syncRemoteFlags', async () => {
    const baseArticle: RssArticle = {
      accountId: 'feedly-1',
      id: 'art_sync',
      remoteId: 'remote-1',
      feedId: 'feed_r',
      feedTitle: 'Remote Feed',
      guid: 'remote-1',
      title: 'Remote Article',
      link: 'https://remote.example.com/1',
      summary: 'Summary',
      contentHtml: '<p>Long original HTML body from feedly</p>',
      publishedAt: 10_000,
      fetchedAt: 10_000,
      isRead: false,
      isStarred: false,
      categories: [],
    };
    await rssRepository.upsertArticles('feedly-1', [baseArticle]);
    await rssRepository.setArticlesRead('feedly-1', ['art_sync'], true);
    await rssRepository.setArticleStarred('feedly-1', 'art_sync', true);

    await rssRepository.upsertArticles('feedly-1', [
      {
        ...baseArticle,
        contentHtml: '<p>Shorter</p>',
        isRead: false,
        isStarred: false,
      },
    ]);
    let saved = await rssRepository.getArticleById('feedly-1', 'art_sync');
    expect(saved?.isRead).toBe(true);
    expect(saved?.isStarred).toBe(true);
    expect(saved?.contentHtml).toBe(
      '<p>Long original HTML body from feedly</p>',
    );

    await rssRepository.upsertArticles(
      'feedly-1',
      [{ ...baseArticle, isRead: false, isStarred: false }],
      { syncRemoteFlags: true },
    );
    saved = await rssRepository.getArticleById('feedly-1', 'art_sync');
    expect(saved?.isRead).toBe(false);
    expect(saved?.isStarred).toBe(false);
  });

  test('filters by unread/today/starred/history, search query, history clearing, pruning, and account isolation', async () => {
    const now = Date.now();
    const oldTs = now - 40 * 24 * 60 * 60 * 1000;
    await rssRepository.upsertFeed({
      accountId: 'local-default',
      id: 'feed_a',
      url: 'https://a.example.com/rss',
      title: 'Feed A',
      folderName: 'News',
      createdAt: now,
    });
    await rssRepository.upsertFeed({
      accountId: 'feedly-1',
      id: 'feed_b',
      url: 'https://b.example.com/rss',
      title: 'Feed B',
      createdAt: now,
    });

    await rssRepository.upsertArticles('local-default', [
      {
        accountId: 'local-default',
        id: 'today-unread',
        feedId: 'feed_a',
        feedTitle: 'Feed A',
        folderName: 'News',
        guid: 't1',
        title: 'ZFeed SQLite Filtering',
        author: 'Lin',
        link: 'https://a.example.com/1',
        summary: 'Fast offline search',
        contentHtml: '<p>Fast offline search</p>',
        publishedAt: now - 1000,
        fetchedAt: now - 1000,
        isRead: false,
        isStarred: false,
        categories: [],
      },
      {
        accountId: 'local-default',
        id: 'old-read-unstarred',
        feedId: 'feed_a',
        feedTitle: 'Feed A',
        folderName: 'News',
        guid: 't2',
        title: 'Old Read Post',
        link: 'https://a.example.com/2',
        summary: 'Should be pruned',
        contentHtml: '<p>Old</p>',
        publishedAt: oldTs,
        fetchedAt: oldTs,
        isRead: true,
        isStarred: false,
        readAt: oldTs,
        categories: [],
      },
      {
        accountId: 'local-default',
        id: 'old-read-starred',
        feedId: 'feed_a',
        feedTitle: 'Feed A',
        folderName: 'News',
        guid: 't3',
        title: 'Old Starred Gem',
        link: 'https://a.example.com/3',
        summary: 'Must survive pruning',
        contentHtml: '<p>Gem</p>',
        publishedAt: oldTs,
        fetchedAt: oldTs,
        isRead: true,
        isStarred: true,
        readAt: now - 500,
        categories: [],
      },
    ]);

    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          filter: 'unread',
        })
      ).map((item) => item.id),
    ).toEqual(['today-unread']);
    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          filter: 'today',
        })
      ).map((item) => item.id),
    ).toEqual(['today-unread']);
    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          filter: 'starred',
        })
      ).map((item) => item.id),
    ).toEqual(['old-read-starred']);
    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          filter: 'history',
        })
      ).map((item) => item.id),
    ).toEqual(['old-read-starred', 'old-read-unstarred']);
    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          searchQuery: 'sqlite',
        })
      ).map((item) => item.id),
    ).toEqual(['today-unread']);

    expect(await rssRepository.getAccountStats('feedly-1')).toEqual({
      feedCount: 1,
      articleCount: 0,
      unreadCount: 0,
      starredCount: 0,
    });

    const pruned = await rssRepository.pruneReadArticles('local-default', 30);
    expect(pruned).toBe(1);
    expect(
      await rssRepository.getArticleById('local-default', 'old-read-unstarred'),
    ).toBeNull();
    expect(
      await rssRepository.getArticleById('local-default', 'old-read-starred'),
    ).not.toBeNull();

    await rssRepository.markAllRead('local-default', { folderName: 'News' });
    expect(await rssRepository.getAccountStats('local-default')).toEqual({
      feedCount: 1,
      articleCount: 2,
      unreadCount: 0,
      starredCount: 1,
    });

    await rssRepository.recordArticleRead(
      'local-default',
      'today-unread',
      true,
    );
    await rssRepository.removeReadHistory('local-default', ['today-unread']);
    expect(
      (
        await rssRepository.queryArticles({
          accountId: 'local-default',
          filter: 'history',
        })
      ).map((item) => item.id),
    ).toEqual(['old-read-starred']);
    await rssRepository.clearReadHistory('local-default');
    expect(
      await rssRepository.queryArticles({
        accountId: 'local-default',
        filter: 'history',
      }),
    ).toEqual([]);
  });

  test('keeps pending local read when applying Inoreader remote flags', async () => {
    await rssRepository.upsertFeed({
      accountId: 'ino-cookie',
      id: 'feed_ino',
      url: 'https://example.com/rss.xml',
      title: 'Demo',
      createdAt: 1,
    });
    await rssRepository.upsertArticles('ino-cookie', [
      {
        accountId: 'ino-cookie',
        id: 'art_pending',
        feedId: 'feed_ino',
        feedTitle: 'Demo',
        guid: 'g1',
        title: 'Pending Read',
        link: 'https://example.com/post-1',
        summary: 's',
        contentHtml: '<p>s</p>',
        publishedAt: 1,
        fetchedAt: 1,
        isRead: false,
        isStarred: false,
        categories: [],
      },
      {
        accountId: 'ino-cookie',
        id: 'art_plain',
        feedId: 'feed_ino',
        feedTitle: 'Demo',
        guid: 'g2',
        title: 'Plain',
        link: 'https://example.com/post-2',
        summary: 's',
        contentHtml: '<p>s</p>',
        publishedAt: 2,
        fetchedAt: 2,
        isRead: false,
        isStarred: false,
        categories: [],
      },
    ]);

    await rssRepository.setArticlesRead('ino-cookie', ['art_pending'], true);
    await rssRepository.setArticlesRemoteSyncPending(
      'ino-cookie',
      ['art_pending'],
      true,
    );
    await rssRepository.bindArticleRemoteIds('ino-cookie', [
      { id: 'art_pending', remoteId: '51331500698' },
      { id: 'art_plain', remoteId: '51331500699' },
    ]);
    await rssRepository.applyRemoteReadIfNotPending('ino-cookie', [
      { id: 'art_pending', isRead: false },
      { id: 'art_plain', isRead: true },
    ]);

    const pending = await rssRepository.getArticleById(
      'ino-cookie',
      'art_pending',
    );
    const plain = await rssRepository.getArticleById('ino-cookie', 'art_plain');
    expect(pending).toMatchObject({
      remoteId: '51331500698',
      isRead: true,
      remoteSyncPending: true,
    });
    expect(plain).toMatchObject({
      remoteId: '51331500699',
      isRead: true,
      remoteSyncPending: false,
    });
    expect(
      (await rssRepository.listArticlesPendingRemoteSync('ino-cookie')).map(
        (item) => item.id,
      ),
    ).toEqual(['art_pending']);

    await rssRepository.deleteArticles('ino-cookie', ['art_plain']);
    expect(
      await rssRepository.getArticleById('ino-cookie', 'art_plain'),
    ).toBeNull();
    expect(
      await rssRepository.getArticleById('ino-cookie', 'art_pending'),
    ).not.toBeNull();
  });

  test('supports per-feed offlineCache pinning, partial cache queries, and preserves offlineCache across upsertFeed', async () => {
    const now = Date.now();
    await rssRepository.upsertFeed({
      accountId: 'local-default',
      id: 'feed_pin',
      url: 'https://pin.example.com/rss.xml',
      title: 'Pinned Feed',
      createdAt: now,
    });
    await rssRepository.setFeedOfflineCache('local-default', 'feed_pin', true);

    // Simulating a remote/OPML upsert without specifying offlineCache must keep it enabled.
    await rssRepository.upsertFeed({
      accountId: 'local-default',
      id: 'feed_pin',
      url: 'https://pin.example.com/rss.xml',
      title: 'Pinned Feed Renamed',
      createdAt: now,
    });

    const pinnedFeeds =
      await rssRepository.listOfflineCacheFeeds('local-default');
    expect(pinnedFeeds.map((f) => f.id)).toEqual(['feed_pin']);
    expect(pinnedFeeds[0]?.title).toBe('Pinned Feed Renamed');
    expect(pinnedFeeds[0]?.offlineCache).toBe(true);

    await rssRepository.upsertArticles('local-default', [
      {
        accountId: 'local-default',
        id: 'art_c1',
        feedId: 'feed_pin',
        feedTitle: 'Pinned Feed Renamed',
        guid: 'g1',
        title: 'Needs Cache',
        link: 'https://pin.example.com/1',
        summary: 'Short',
        contentHtml: '<p>Short</p>',
        publishedAt: now,
        fetchedAt: now,
        isRead: false,
        isStarred: false,
        categories: [],
      },
    ]);

    const needing = await rssRepository.listArticlesNeedingCache(
      'local-default',
      { feedId: 'feed_pin', limit: 10 },
    );
    expect(needing.map((a) => a.id)).toEqual(['art_c1']);

    await rssRepository.updateArticleCachedContent(
      'local-default',
      'art_c1',
      '<p>Full cached content from webpage that is longer than short</p>',
      'https://pin.example.com/cover.png',
    );

    const summary = await rssRepository.getFeedCacheSummary(
      'local-default',
      'feed_pin',
    );
    expect(summary).toEqual({ totalCount: 1, cachedCount: 1 });
    const cachedArt = await rssRepository.getArticleById(
      'local-default',
      'art_c1',
    );
    expect(cachedArt?.isCached).toBe(true);
    expect(cachedArt?.coverImage).toBe('https://pin.example.com/cover.png');
  });

  test('syncRemoteFlags preserves local isRead while read_sync_pending is 1', async () => {
    const now = Date.now();
    await rssRepository.upsertArticles('ino-cookie', [
      {
        accountId: 'ino-cookie',
        id: 'art_pending_keep',
        remoteId: 'item-keep',
        feedId: 'feed_r',
        feedTitle: 'Remote Feed',
        guid: 'item-keep',
        title: 'Pending Keep',
        link: 'https://remote.example.com/keep',
        summary: 'Summary',
        contentHtml: '<p>Body</p>',
        publishedAt: now,
        fetchedAt: now,
        isRead: false,
        isStarred: false,
        categories: [],
      },
    ]);
    await rssRepository.setArticlesRead(
      'ino-cookie',
      ['art_pending_keep'],
      true,
    );
    await rssRepository.setArticlesRemoteSyncPending(
      'ino-cookie',
      ['art_pending_keep'],
      true,
    );

    await rssRepository.upsertArticles(
      'ino-cookie',
      [
        {
          accountId: 'ino-cookie',
          id: 'art_pending_keep',
          remoteId: 'item-keep',
          feedId: 'feed_r',
          feedTitle: 'Remote Feed',
          guid: 'item-keep',
          title: 'Pending Keep',
          link: 'https://remote.example.com/keep',
          summary: 'Summary',
          contentHtml: '<p>Body</p>',
          publishedAt: now,
          fetchedAt: now,
          isRead: false,
          isStarred: false,
          categories: [],
        },
      ],
      { syncRemoteFlags: true },
    );

    const saved = await rssRepository.getArticleById(
      'ino-cookie',
      'art_pending_keep',
    );
    expect(saved?.isRead).toBe(true);
    expect(saved?.remoteSyncPending).toBe(true);
  });
});
