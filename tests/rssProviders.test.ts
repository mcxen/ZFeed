import axios from 'axios';
import { feedlyProvider } from '../src/rss/providers/feedlyProvider';
import { inoreaderProvider } from '../src/rss/providers/inoreaderProvider';
import { localProvider } from '../src/rss/providers/localProvider';
import {
  getSourceProvider,
  PLANNED_SOURCE_ROADMAP,
  SOURCE_PROVIDER_LIST,
} from '../src/rss/providers/registry';
import { rssRepository } from '../src/storage/rssRepository';
import type { RssFeed, SourceAccount } from '../src/types/rss';

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
    isAxiosError: jest.fn((error: unknown) =>
      Boolean(error && typeof error === 'object' && 'isAxiosError' in error),
    ),
  },
}));

jest.mock('../src/storage/rssRepository', () => ({
  rssRepository: {
    ensureLocalDefaultFeeds: jest.fn(async () => false),
    listFeeds: jest.fn(async () => []),
    upsertFeed: jest.fn(async () => undefined),
    updateFeedMetadata: jest.fn(async () => undefined),
    deleteFeed: jest.fn(async () => undefined),
    upsertArticles: jest.fn(async () => undefined),
    setArticlesRead: jest.fn(async () => undefined),
    setArticleStarred: jest.fn(async () => undefined),
    getArticlesByIds: jest.fn(async () => []),
    bindArticleRemoteIds: jest.fn(async () => undefined),
    applyRemoteReadIfNotPending: jest.fn(async () => undefined),
    setArticlesRemoteSyncPending: jest.fn(async () => undefined),
    listArticlesPendingRemoteSync: jest.fn(async () => []),
    deleteArticles: jest.fn(async () => undefined),
    queryArticles: jest.fn(async () => []),
    getAccountStats: jest.fn(async () => ({
      feedCount: 0,
      articleCount: 0,
      unreadCount: 0,
      starredCount: 0,
    })),
  },
}));

const mockedAxios = axios as unknown as {
  get: jest.Mock;
  post: jest.Mock;
  delete: jest.Mock;
};

const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Example Feed</title>
    <link>https://example.com/</link>
    <item>
      <guid>item-1</guid>
      <title>First Post</title>
      <link>https://example.com/post-1</link>
      <description>Summary body</description>
    </item>
  </channel>
</rss>`;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('rss provider registry & roadmap', () => {
  test('exposes local, feedly, and inoreader providers plus planned roadmap', () => {
    expect(getSourceProvider('local')).toBe(localProvider);
    expect(getSourceProvider('feedly')).toBe(feedlyProvider);
    expect(getSourceProvider('inoreader')).toBe(inoreaderProvider);
    expect(SOURCE_PROVIDER_LIST.map((item) => item.type)).toEqual([
      'local',
      'feedly',
      'inoreader',
    ]);
    expect(PLANNED_SOURCE_ROADMAP.map((item) => item.id)).toEqual([
      'freshrss',
      'miniflux',
    ]);
  });
});

describe('localProvider', () => {
  const localAccount: SourceAccount = {
    id: 'local-default',
    type: 'local',
    name: '本地 RSS',
    authStatus: 'ready',
    createdAt: 1,
  };

  test('reports ready connection without credentials', async () => {
    await expect(
      localProvider.testConnection(localAccount, null),
    ).resolves.toMatchObject({ ok: true });
  });

  test('handles 304 Not Modified without overriding articles', async () => {
    const feed: RssFeed = {
      accountId: 'local-default',
      id: 'feed_1',
      url: 'https://example.com/rss.xml',
      title: 'Example Feed',
      etag: '"etag-1"',
      createdAt: 1,
    };
    mockedAxios.get.mockResolvedValueOnce({
      status: 304,
      data: '',
      headers: { etag: '"etag-2"' },
    });

    const count = await localProvider.syncFeed(localAccount, feed, null);
    expect(count).toBe(0);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://example.com/rss.xml',
      expect.objectContaining({
        headers: expect.objectContaining({ 'If-None-Match': '"etag-1"' }),
      }),
    );
    expect(rssRepository.updateFeedMetadata).toHaveBeenCalledWith(
      'local-default',
      'feed_1',
      expect.objectContaining({ etag: '"etag-2"', lastError: null }),
      feed.url,
    );
    expect(rssRepository.upsertArticles).not.toHaveBeenCalled();
  });

  test('auto-discovers feed URL from HTML on subscribe and stores feed + articles', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({
        status: 200,
        data: '<html><head><link rel="alternate" type="application/rss+xml" href="/rss.xml" /></head></html>',
        headers: {},
        request: { responseURL: 'https://example.com/' },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: sampleRss,
        headers: { etag: '"v1"' },
        request: { responseURL: 'https://example.com/rss.xml' },
      });

    const feed = await localProvider.subscribe(
      localAccount,
      { url: 'https://example.com/', folderName: 'Tech' },
      null,
    );
    expect(feed.url).toBe('https://example.com/rss.xml');
    expect(feed.title).toBe('Example Feed');
    expect(feed.folderName).toBe('Tech');
    expect(rssRepository.upsertFeed).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.com/rss.xml',
        folderName: 'Tech',
      }),
    );
    expect(rssRepository.upsertArticles).toHaveBeenCalledWith(
      'local-default',
      expect.arrayContaining([
        expect.objectContaining({
          title: 'First Post',
          link: 'https://example.com/post-1',
        }),
      ]),
    );
  });

  test('records error metadata when syncFeed fails', async () => {
    const feed: RssFeed = {
      accountId: 'local-default',
      id: 'feed_1',
      url: 'https://broken.example.com/rss.xml',
      title: 'Broken',
      createdAt: 1,
    };
    mockedAxios.get.mockRejectedValueOnce(new Error('Network timeout'));

    await expect(
      localProvider.syncFeed(localAccount, feed, null),
    ).rejects.toThrow('Network timeout');
    expect(rssRepository.updateFeedMetadata).toHaveBeenCalledWith(
      'local-default',
      'feed_1',
      expect.objectContaining({ lastError: 'Network timeout' }),
      feed.url,
    );
  });
  test.each([
    ['https://rsshub.app/36kr/news/latest', 'RSSHub 官方实例拒绝访问'],
    ['https://rsshub.app/github/trending/daily/any', 'RSSHub 官方实例拒绝访问'],
    ['https://ordinary.example.com/feed.xml', 'HTTP 403'],
  ])(
    'records 403 for %s without changing cached articles',
    async (url, message) => {
      const feed: RssFeed = {
        accountId: localAccount.id,
        id: 'feed_403',
        createdAt: 1,
        title: 'Denied',
        url,
      };
      mockedAxios.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 403 },
      });
      await expect(
        localProvider.syncFeed(localAccount, feed, null),
      ).rejects.toThrow(message);
      expect(rssRepository.updateFeedMetadata).toHaveBeenCalledWith(
        localAccount.id,
        feed.id,
        expect.objectContaining({
          lastError: expect.stringContaining(message),
        }),
        url,
      );
      expect(rssRepository.upsertArticles).not.toHaveBeenCalled();
    },
  );

  test('gives direct subscribers an actionable error for official RSSHub 403', async () => {
    mockedAxios.get.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403 },
    });
    await expect(
      localProvider.subscribe(
        localAccount,
        { url: 'https://rsshub.app/github/trending/daily/any' },
        null,
      ),
    ).rejects.toThrow('RSSHub 官方实例拒绝访问');
    expect(rssRepository.upsertFeed).not.toHaveBeenCalled();
  });

  test('a fetch for a replaced endpoint cannot overwrite the new feed state', async () => {
    const feed: RssFeed = {
      accountId: localAccount.id,
      id: 'feed_replaced',
      createdAt: 1,
      title: 'Moved',
      url: 'https://rsshub.app/36kr/news/latest',
    };
    mockedAxios.get.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403 },
    });
    jest.mocked(rssRepository.updateFeedMetadata).mockResolvedValueOnce(false);
    await expect(
      localProvider.syncFeed(localAccount, feed, null),
    ).resolves.toBe(0);
  });
});

describe('feedlyProvider', () => {
  const feedlyAccount: SourceAccount = {
    id: 'feedly-1',
    type: 'feedly',
    name: 'Feedly Work',
    baseUrl: 'https://cloud.feedly.com',
    authStatus: 'ready',
    createdAt: 1,
  };

  test('requires accessToken and verifies /v3/profile on testConnection', async () => {
    await expect(
      feedlyProvider.testConnection(feedlyAccount, null),
    ).rejects.toThrow('Feedly Access Token');

    mockedAxios.get.mockResolvedValueOnce({
      data: { id: 'u1', fullName: 'Ada Lovelace', email: 'ada@example.com' },
    });
    const res = await feedlyProvider.testConnection(feedlyAccount, {
      accessToken: 'tok-feedly',
    });
    expect(res).toMatchObject({
      ok: true,
      userName: 'Ada Lovelace',
      userEmail: 'ada@example.com',
    });
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://cloud.feedly.com/v3/profile',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer tok-feedly',
        }),
      }),
    );
  });

  test('syncAll imports subscriptions, merges saved flags, and pushes markers', async () => {
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (url.endsWith('/profile')) return { data: { id: 'user-42' } };
      if (url.endsWith('/subscriptions')) {
        return {
          data: [
            {
              id: 'feed/https://example.com/rss.xml',
              title: 'Example News',
              website: 'https://example.com',
              categories: [{ label: 'Daily' }],
            },
          ],
        };
      }
      if (url.includes('global.saved')) {
        return {
          data: {
            items: [
              {
                id: 'entry-1',
                title: 'Saved Read Article',
                unread: false,
                published: 1_750_000_000,
                alternate: [{ href: 'https://example.com/1' }],
                origin: { streamId: 'feed/https://example.com/rss.xml' },
                summary: { content: '<p>Saved summary</p>' },
              },
            ],
          },
        };
      }
      return { data: { items: [] } };
    });
    mockedAxios.post.mockResolvedValue({ data: {} });

    const sync = await feedlyProvider.syncAll(feedlyAccount, {
      accessToken: 'tok-feedly',
    });
    expect(sync).toEqual({
      syncedFeeds: 1,
      failedFeeds: 0,
      addedOrUpdatedArticles: 1,
      errors: [],
    });
    expect(rssRepository.upsertArticles).toHaveBeenCalledWith(
      'feedly-1',
      expect.arrayContaining([
        expect.objectContaining({
          remoteId: 'entry-1',
          isRead: true,
          isStarred: true,
          folderName: 'Daily',
        }),
      ]),
      { syncRemoteFlags: true },
    );

    await feedlyProvider.setReadState(
      feedlyAccount,
      ['a1'],
      ['entry-1'],
      false,
      { accessToken: 'tok-feedly' },
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://cloud.feedly.com/v3/markers',
      { action: 'keepUnread', type: 'entries', entryIds: ['entry-1'] },
      expect.any(Object),
    );

    await feedlyProvider.setStarredState(feedlyAccount, 'a1', 'entry-1', true, {
      accessToken: 'tok-feedly',
    });
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://cloud.feedly.com/v3/markers',
      { action: 'markAsSaved', type: 'entries', entryIds: ['entry-1'] },
      expect.any(Object),
    );
  });
});

describe('inoreaderProvider (also FreshRSS / GReader compatible)', () => {
  const inoAccount: SourceAccount = {
    id: 'ino-1',
    type: 'inoreader',
    name: 'Inoreader / FreshRSS',
    baseUrl: 'https://rss.selfhosted.dev/api/greader.php/',
    authStatus: 'ready',
    createdAt: 1,
  };

  test('passes AppId/AppKey headers and verifies user-info', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      data: { userName: 'SelfHost', userEmail: 'me@selfhosted.dev' },
    });

    const res = await inoreaderProvider.testConnection(inoAccount, {
      accessToken: 'ino-tok',
      appId: 'app-1',
      appKey: 'key-1',
    });
    expect(res).toMatchObject({ ok: true, userName: 'SelfHost' });
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://rss.selfhosted.dev/api/greader.php/reader/api/0/user-info',
      expect.objectContaining({
        headers: {
          Authorization: 'Bearer ino-tok',
          AppId: 'app-1',
          AppKey: 'key-1',
        },
      }),
    );
  });

  test('syncAll maps GReader read/starred tags and edit-tag calls', async () => {
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (url.includes('/subscription/list')) {
        return {
          data: {
            subscriptions: [
              {
                id: 'feed/https://blog.dev/rss',
                title: 'Blog Dev',
                htmlUrl: 'https://blog.dev',
                categories: [{ label: 'Dev' }],
              },
            ],
          },
        };
      }
      if (url.includes('reading-list')) {
        return {
          data: {
            items: [
              {
                id: 'tag:google.com,2005:reader/item/abc',
                title: 'GReader Article',
                published: 1_750_000_000,
                categories: [
                  'user/1/state/com.google/read',
                  'user/1/state/com.google/starred',
                  'user/1/label/Backend',
                ],
                canonical: [{ href: 'https://blog.dev/posts/1' }],
                origin: { streamId: 'feed/https://blog.dev/rss' },
                content: { content: '<p>Hello GReader</p>' },
              },
            ],
          },
        };
      }
      return { data: { items: [] } };
    });
    mockedAxios.post.mockResolvedValue({ data: 'OK' });

    const sync = await inoreaderProvider.syncAll(inoAccount, {
      accessToken: 'ino-tok',
    });
    expect(sync.syncedFeeds).toBe(1);
    expect(sync.addedOrUpdatedArticles).toBe(1);
    expect(rssRepository.upsertArticles).toHaveBeenCalledWith(
      'ino-1',
      expect.arrayContaining([
        expect.objectContaining({
          remoteId: 'tag:google.com,2005:reader/item/abc',
          isRead: true,
          isStarred: true,
          categories: ['Backend'],
          folderName: 'Dev',
        }),
      ]),
      { syncRemoteFlags: true },
    );

    await inoreaderProvider.setReadState(
      inoAccount,
      ['a1'],
      ['item-xyz'],
      true,
      { accessToken: 'ino-tok' },
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://rss.selfhosted.dev/api/greader.php/reader/api/0/edit-tag',
      'a=user%2F-%2Fstate%2Fcom.google%2Fread&i=item-xyz',
      expect.any(Object),
    );
  });

  test('cookie mode testConnection uses OPML export', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      status: 200,
      data: `<?xml version="1.0"?><opml version="2.0"><body>
        <outline text="Folder">
          <outline type="rss" text="Demo" xmlUrl="https://example.com/rss.xml" htmlUrl="https://example.com/" />
        </outline>
      </body></opml>`,
      request: {
        responseURL: 'https://www.inoreader.com/reader/subscriptions/export',
      },
    });

    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    const res = await inoreaderProvider.testConnection(cloudAccount, {
      cookieHeader: 'al=secret; ssid=abc',
    });
    expect(res.ok).toBe(true);
    expect(res.message).toMatch(/1 个订阅源/);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://www.inoreader.com/reader/subscriptions/export',
      expect.objectContaining({
        headers: expect.objectContaining({ Cookie: 'al=secret; ssid=abc' }),
      }),
    );
  });

  test('cookie mode setStarredState posts set_fav for numeric aid', async () => {
    mockedAxios.post.mockResolvedValue({ status: 200, data: '{"xjxobj":[]}' });
    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    await inoreaderProvider.setStarredState(
      cloudAccount,
      'local-article',
      '51331500698',
      true,
      { cookieHeader: 'al=secret; ssid=abc' },
    );

    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=set_fav'),
      expect.stringContaining('set_fav'),
      expect.objectContaining({
        headers: expect.objectContaining({ Cookie: 'al=secret; ssid=abc' }),
      }),
    );
    expect(rssRepository.setArticleStarred).toHaveBeenCalledWith(
      'ino-cookie',
      'local-article',
      true,
    );
  });

  test('cookie read state writes locally before the remote upload settles', async () => {
    let release: ((value: unknown) => void) | undefined;
    mockedAxios.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    await inoreaderProvider.setReadState(
      cloudAccount,
      ['local-article'],
      ['51331500698'],
      true,
      { cookieHeader: 'al=secret; ssid=abc' },
    );

    expect(rssRepository.setArticlesRead).toHaveBeenCalledWith(
      'ino-cookie',
      ['local-article'],
      true,
    );
    expect(rssRepository.setArticlesRemoteSyncPending).toHaveBeenCalledWith(
      'ino-cookie',
      ['local-article'],
      true,
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=read_article'),
      expect.any(String),
      expect.any(Object),
    );
    release?.({ status: 200, data: '{"xjxobj":[]}' });
  });

  test('cookie read state without Inoreader aid stays pending and skips upload', async () => {
    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    await inoreaderProvider.setReadState(
      cloudAccount,
      ['local-article'],
      ['https://example.com/post-1'],
      true,
      { cookieHeader: 'al=secret; ssid=abc' },
    );

    expect(rssRepository.setArticlesRead).toHaveBeenCalledWith(
      'ino-cookie',
      ['local-article'],
      true,
    );
    expect(rssRepository.setArticlesRemoteSyncPending).toHaveBeenCalledWith(
      'ino-cookie',
      ['local-article'],
      true,
    );
    expect(mockedAxios.post).not.toHaveBeenCalled();
  });

  test('cookie syncAll maps print_articles aids and retries pending read uploads', async () => {
    const printHtml = `<div class="ar article_unreaded" data-aid="51331500698" data-fid="444" data-read="0" data-fav="0"><a class="article_title_link" href="https://example.com/post-1">First Post</a></div>`;
    const printBody = JSON.stringify({
      xjxobj: [
        {
          cmd: 'as',
          id: 'reader_pane',
          prop: 'innerHTML',
          data: printHtml,
        },
      ],
    });

    mockedAxios.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/reader/subscriptions/export')) {
        return {
          status: 200,
          data: `<?xml version="1.0"?><opml version="2.0"><body>
            <outline type="rss" text="Demo" xmlUrl="https://example.com/rss.xml" htmlUrl="https://example.com/" />
          </body></opml>`,
          request: {
            responseURL:
              'https://www.inoreader.com/reader/subscriptions/export',
          },
        };
      }
      return { status: 304, data: '', headers: {} };
    });
    mockedAxios.post.mockImplementation(async (url: string) => {
      if (String(url).includes('xjxfun=print_articles')) {
        return { status: 200, data: printBody };
      }
      return { status: 200, data: '{"xjxobj":[]}' };
    });

    const feed = {
      accountId: 'ino-cookie',
      id: 'feed_demo',
      url: 'https://example.com/rss.xml',
      title: 'Demo',
      lastFetchedAt: Date.now(),
      lastError: null,
      createdAt: 1,
    };
    const localArticle = {
      accountId: 'ino-cookie',
      id: 'local-article',
      feedId: 'feed_demo',
      feedTitle: 'Demo',
      guid: 'item-1',
      title: 'First Post',
      link: 'https://www.example.com/post-1?utm_source=rss',
      summary: 'Summary body',
      contentHtml: '<p>Summary body</p>',
      publishedAt: 1,
      fetchedAt: 1,
      isRead: true,
      isStarred: false,
      categories: [],
      remoteSyncPending: true,
    };

    (rssRepository.listFeeds as jest.Mock).mockResolvedValue([feed]);
    (rssRepository.queryArticles as jest.Mock).mockResolvedValue([
      localArticle,
    ]);
    (rssRepository.getAccountStats as jest.Mock).mockResolvedValue({
      feedCount: 1,
      articleCount: 1,
      unreadCount: 0,
      starredCount: 0,
    });
    (
      rssRepository.listArticlesPendingRemoteSync as jest.Mock
    ).mockResolvedValue([
      {
        ...localArticle,
        remoteId: '51331500698',
      },
    ]);

    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    const sync = await inoreaderProvider.syncAll(cloudAccount, {
      cookieHeader: 'al=secret; ssid=abc',
    });

    expect(sync.addedOrUpdatedArticles).toBe(0);
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=print_articles'),
      expect.stringContaining('print_articles'),
      expect.any(Object),
    );
    expect(rssRepository.bindArticleRemoteIds).toHaveBeenCalledWith(
      'ino-cookie',
      [{ id: 'local-article', remoteId: '51331500698' }],
    );
    expect(rssRepository.applyRemoteReadIfNotPending).toHaveBeenCalledWith(
      'ino-cookie',
      [],
    );
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=read_article'),
      expect.stringContaining(encodeURIComponent('"51331500698":2')),
      expect.any(Object),
    );
  });

  test('cookie background syncAll skips RSS and upserts print_articles as local collection', async () => {
    const printHtml = `<div class="ar article_unreaded" data-aid="51331500698" data-fid="444" data-read="0" data-fav="0"><a class="article_title_link" href="https://example.com/post-1">First Post</a></div>`;
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/reader/subscriptions/export')) {
        return {
          status: 200,
          data: `<?xml version="1.0"?><opml version="2.0"><body>
            <outline type="rss" text="Demo" xmlUrl="https://example.com/rss.xml" htmlUrl="https://example.com/" />
          </body></opml>`,
          request: {
            responseURL:
              'https://www.inoreader.com/reader/subscriptions/export',
          },
        };
      }
      return { status: 304, data: '', headers: {} };
    });
    mockedAxios.post.mockImplementation(async (url: string) => {
      if (String(url).includes('xjxfun=print_articles')) {
        return {
          status: 200,
          data: JSON.stringify({
            xjxobj: [
              {
                cmd: 'as',
                id: 'reader_pane',
                prop: 'innerHTML',
                data: printHtml,
              },
            ],
          }),
        };
      }
      return { status: 200, data: '{"xjxobj":[]}' };
    });

    (rssRepository.listFeeds as jest.Mock).mockResolvedValue([
      {
        accountId: 'ino-cookie',
        id: 'feed_demo',
        url: 'https://example.com/rss.xml',
        siteUrl: 'https://example.com/',
        title: 'Demo',
        lastFetchedAt: Date.now() - 1000,
        lastError: null,
        createdAt: 1,
      },
    ]);
    (rssRepository.queryArticles as jest.Mock).mockResolvedValue([]);
    (rssRepository.getAccountStats as jest.Mock)
      .mockResolvedValueOnce({
        feedCount: 1,
        articleCount: 0,
        unreadCount: 0,
        starredCount: 0,
      })
      .mockResolvedValueOnce({
        feedCount: 1,
        articleCount: 1,
        unreadCount: 1,
        starredCount: 0,
      });

    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    const sync = await inoreaderProvider.syncAll(
      cloudAccount,
      { cookieHeader: 'al=secret; ssid=abc' },
      { mode: 'background' },
    );

    expect(sync.addedOrUpdatedArticles).toBe(1);
    expect(
      mockedAxios.get.mock.calls.some((call) =>
        String(call[0]).includes('rss.xml'),
      ),
    ).toBe(false);
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=print_articles'),
      expect.stringContaining('print_articles'),
      expect.any(Object),
    );
    expect(rssRepository.upsertArticles).toHaveBeenCalledWith(
      'ino-cookie',
      expect.arrayContaining([
        expect.objectContaining({
          remoteId: '51331500698',
          title: 'First Post',
          isRead: false,
        }),
      ]),
    );
    expect(rssRepository.listArticlesPendingRemoteSync).toHaveBeenCalled();
  });

  test('cookie user refresh skipRemotePush does not flush pending reads', async () => {
    const printHtml = `<div class="ar article_unreaded" data-aid="51331500698" data-fid="444" data-read="0" data-fav="0"><a class="article_title_link" href="https://example.com/post-1">First Post</a></div>`;
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/reader/subscriptions/export')) {
        return {
          status: 200,
          data: `<?xml version="1.0"?><opml version="2.0"><body>
            <outline type="rss" text="Demo" xmlUrl="https://example.com/rss.xml" htmlUrl="https://example.com/" />
          </body></opml>`,
          request: {
            responseURL:
              'https://www.inoreader.com/reader/subscriptions/export',
          },
        };
      }
      return { status: 304, data: '', headers: {} };
    });
    mockedAxios.post.mockImplementation(async (url: string) => {
      if (String(url).includes('xjxfun=print_articles')) {
        return {
          status: 200,
          data: JSON.stringify({
            xjxobj: [
              {
                cmd: 'as',
                id: 'reader_pane',
                prop: 'innerHTML',
                data: printHtml,
              },
            ],
          }),
        };
      }
      return { status: 200, data: '{"xjxobj":[]}' };
    });
    (rssRepository.listFeeds as jest.Mock).mockResolvedValue([
      {
        accountId: 'ino-cookie',
        id: 'feed_demo',
        url: 'https://example.com/rss.xml',
        title: 'Demo',
        lastFetchedAt: Date.now(),
        lastError: null,
        createdAt: 1,
      },
    ]);
    (rssRepository.queryArticles as jest.Mock).mockResolvedValue([]);
    (
      rssRepository.listArticlesPendingRemoteSync as jest.Mock
    ).mockResolvedValue([
      {
        accountId: 'ino-cookie',
        id: 'local-article',
        remoteId: '51331500698',
        isRead: true,
      },
    ]);

    const cloudAccount: SourceAccount = {
      id: 'ino-cookie',
      type: 'inoreader',
      name: 'Inoreader Cookie',
      baseUrl: 'https://www.inoreader.com',
      authStatus: 'ready',
      createdAt: 1,
    };

    await inoreaderProvider.syncAll(
      cloudAccount,
      { cookieHeader: 'al=secret; ssid=abc' },
      { mode: 'full', skipRemotePush: true },
    );

    expect(rssRepository.listArticlesPendingRemoteSync).not.toHaveBeenCalled();
    expect(mockedAxios.post).not.toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=read_article'),
      expect.any(String),
      expect.any(Object),
    );
  });

  test('cookie full syncAll still fetches stale RSS bodies', async () => {
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (String(url).includes('/reader/subscriptions/export')) {
        return {
          status: 200,
          data: `<?xml version="1.0"?><opml version="2.0"><body>
            <outline type="rss" text="Demo" xmlUrl="https://example.com/rss.xml" htmlUrl="https://example.com/" />
          </body></opml>`,
          request: {
            responseURL:
              'https://www.inoreader.com/reader/subscriptions/export',
          },
        };
      }
      return { status: 304, data: '', headers: {} };
    });
    mockedAxios.post.mockResolvedValue({
      status: 200,
      data: '{"xjxobj":[]}',
    });
    (rssRepository.listFeeds as jest.Mock).mockResolvedValue([
      {
        accountId: 'ino-cookie',
        id: 'feed_demo',
        url: 'https://example.com/rss.xml',
        title: 'Demo',
        lastFetchedAt: 0,
        lastError: null,
        createdAt: 1,
      },
    ]);
    (rssRepository.queryArticles as jest.Mock).mockResolvedValue([]);

    await inoreaderProvider.syncAll(
      {
        id: 'ino-cookie',
        type: 'inoreader',
        name: 'Inoreader Cookie',
        baseUrl: 'https://www.inoreader.com',
        authStatus: 'ready',
        createdAt: 1,
      },
      { cookieHeader: 'al=secret; ssid=abc' },
      { mode: 'full', skipRemotePush: true },
    );

    expect(
      mockedAxios.get.mock.calls.some((call) =>
        String(call[0]).includes('rss.xml'),
      ),
    ).toBe(true);
  });

  test('background mode caches a bounded batch of stale/offlineCache feeds in localProvider and inoreader Cookie mode', async () => {
    const now = Date.now();
    (rssRepository.listFeeds as jest.Mock).mockResolvedValueOnce([
      {
        accountId: 'local-default',
        id: 'feed_fresh',
        url: 'https://fresh.example.com/rss.xml',
        title: 'Fresh',
        lastFetchedAt: now - 1000,
        createdAt: 1,
      },
      {
        accountId: 'local-default',
        id: 'feed_pinned',
        url: 'https://pinned.example.com/rss.xml',
        title: 'Pinned',
        lastFetchedAt: 0,
        offlineCache: true,
        createdAt: 1,
      },
    ]);
    mockedAxios.get.mockResolvedValue({
      status: 304,
      data: '',
      headers: {},
    });

    const localResult = await localProvider.syncAll(
      {
        id: 'local-default',
        type: 'local',
        name: '本地 RSS',
        authStatus: 'ready',
        createdAt: 1,
      },
      null,
      { mode: 'background' },
    );
    expect(localResult.syncedFeeds).toBe(2);
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://pinned.example.com/rss.xml',
      expect.anything(),
    );

    jest.clearAllMocks();
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (url.includes('/reader/subscriptions/export')) {
        return {
          status: 200,
          data: `<opml version="2.0"><body>
            <outline type="rss" text="Pinned" xmlUrl="https://pinned.example.com/rss.xml" htmlUrl="https://pinned.example.com/" />
          </body></opml>`,
          request: {
            responseURL:
              'https://www.inoreader.com/reader/subscriptions/export',
          },
        };
      }
      return { status: 304, data: '', headers: {} };
    });
    mockedAxios.post.mockResolvedValue({
      status: 200,
      data: '{"xjxobj":[]}',
    });
    (rssRepository.listFeeds as jest.Mock).mockResolvedValue([
      {
        accountId: 'ino-cookie',
        id: 'feed_pinned',
        url: 'https://pinned.example.com/rss.xml',
        title: 'Pinned',
        lastFetchedAt: 0,
        offlineCache: true,
        createdAt: 1,
      },
    ]);
    (rssRepository.queryArticles as jest.Mock).mockResolvedValue([]);

    await inoreaderProvider.syncAll(
      {
        id: 'ino-cookie',
        type: 'inoreader',
        name: 'Inoreader Cookie',
        baseUrl: 'https://www.inoreader.com',
        authStatus: 'ready',
        createdAt: 1,
      },
      { cookieHeader: 'al=secret; ssid=abc' },
      { mode: 'background' },
    );

    expect(
      mockedAxios.get.mock.calls.some((call) =>
        String(call[0]).includes('pinned.example.com/rss.xml'),
      ),
    ).toBe(true);
  });

  test('API syncAll flushes pending offline reads via edit-tag before pulling reading-list', async () => {
    (
      rssRepository.listArticlesPendingRemoteSync as jest.Mock
    ).mockResolvedValueOnce([
      {
        accountId: 'ino-api',
        id: 'art_1',
        remoteId: 'tag:google.com,2005:reader/item/0000000000000001',
        feedId: 'feed_1',
        feedTitle: 'Demo',
        guid: '1',
        title: 'Offline Read',
        link: 'https://example.com/1',
        summary: 'Summary',
        contentHtml: '<p>Summary</p>',
        publishedAt: 1,
        fetchedAt: 1,
        isRead: true,
        isStarred: false,
        categories: [],
        remoteSyncPending: true,
      },
    ]);
    mockedAxios.post.mockResolvedValue({ status: 200, data: 'OK' });
    mockedAxios.get.mockImplementation(async (url: string) => {
      if (url.includes('subscription/list')) {
        return { data: { subscriptions: [] } };
      }
      return { data: { items: [] } };
    });

    await inoreaderProvider.syncAll(
      {
        id: 'ino-api',
        type: 'inoreader',
        name: 'Inoreader API',
        baseUrl: 'https://www.inoreader.com',
        authStatus: 'ready',
        createdAt: 1,
      },
      { accessToken: 'tok-api' },
      { mode: 'background' },
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockedAxios.post).toHaveBeenCalledWith(
      'https://www.inoreader.com/reader/api/0/edit-tag',
      expect.stringContaining('0000000000000001'),
      expect.any(Object),
    );
    expect(rssRepository.setArticlesRemoteSyncPending).toHaveBeenCalledWith(
      'ino-api',
      ['art_1'],
      false,
    );
  });
});
