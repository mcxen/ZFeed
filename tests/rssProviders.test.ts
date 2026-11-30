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
    );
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
    expect(mockedAxios.post).toHaveBeenCalledWith(
      expect.stringContaining('xjxfun=read_article'),
      expect.any(String),
      expect.any(Object),
    );
    release?.({ status: 200, data: '{"xjxobj":[]}' });
  });
});
