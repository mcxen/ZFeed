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
});

afterAll(async () => {
  if (mockMemoryDb) {
    await mockMemoryDb.closeAsync();
  }
});

describe('rssRepository with real SQLite migrations (v1..v5)', () => {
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
});
