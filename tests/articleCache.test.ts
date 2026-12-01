import axios from 'axios';
import {
  cacheFeedArticles,
  extractReadableArticleHtml,
  needsFullTextFetch,
  runBackgroundArticleCache,
} from '../src/rss/articleCache';
import { rssRepository } from '../src/storage/rssRepository';
import type { RssArticle, RssFeed } from '../src/types/rss';

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('../src/storage/rssRepository', () => ({
  rssRepository: {
    listOfflineCacheFeeds: jest.fn(async () => []),
    listArticlesNeedingCache: jest.fn(async () => []),
    markArticlesCached: jest.fn(async () => undefined),
    updateArticleCachedContent: jest.fn(async () => undefined),
    updateFeedMetadata: jest.fn(async () => undefined),
  },
}));

const mockedAxios = axios as unknown as {
  get: jest.Mock;
};

const sampleFeed: RssFeed = {
  accountId: 'local-default',
  id: 'feed_1',
  url: 'https://example.com/rss.xml',
  title: 'Example Feed',
  createdAt: 1000,
  offlineCache: true,
};

function makeArticle(overrides: Partial<RssArticle> = {}): RssArticle {
  return {
    accountId: 'local-default',
    id: 'art_1',
    feedId: 'feed_1',
    feedTitle: 'Example Feed',
    guid: 'g1',
    title: 'Sample Article',
    link: 'https://example.com/post-1',
    summary: 'Short summary',
    contentHtml: '<p>Short summary</p>',
    publishedAt: 10_000,
    fetchedAt: 10_000,
    isRead: false,
    isStarred: false,
    categories: [],
    isCached: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('articleCache', () => {
  test('extractReadableArticleHtml extracts article body and strips scripts/nav', () => {
    const html = `
      <html>
        <body>
          <nav><a href="/home">Home</a></nav>
          <article>
            <h1>Real Title</h1>
            <p>${'Readable content paragraph. '.repeat(12)}</p>
            <img src="/cover.png" />
            <script>alert('xss')</script>
          </article>
          <footer>Copyright</footer>
        </body>
      </html>
    `;
    const extracted = extractReadableArticleHtml(
      html,
      'https://example.com/post-1',
    );
    expect(extracted).not.toBeNull();
    expect(extracted?.html).toContain('Readable content paragraph.');
    expect(extracted?.html).not.toContain('<script');
    expect(extracted?.html).not.toContain('Home');
    expect(extracted?.firstImage).toBe('https://example.com/cover.png');
  });

  test('needsFullTextFetch distinguishes short summaries from full articles', () => {
    expect(needsFullTextFetch(makeArticle())).toBe(true);
    expect(
      needsFullTextFetch(
        makeArticle({
          isCached: true,
        }),
      ),
    ).toBe(false);
    expect(
      needsFullTextFetch(
        makeArticle({
          contentHtml: `<p>${'Long enough full content. '.repeat(20)}</p>`,
        }),
      ),
    ).toBe(false);
  });

  test('cacheFeedArticles syncs feed, marks full articles cached, and fetches full text for short items', async () => {
    const shortArticle = makeArticle({ id: 'art_short' });
    const fullArticle = makeArticle({
      id: 'art_full',
      contentHtml: `<p>${'Already complete body text. '.repeat(20)}</p>`,
    });
    jest
      .mocked(rssRepository.listArticlesNeedingCache)
      .mockResolvedValueOnce([shortArticle, fullArticle]);
    mockedAxios.get.mockResolvedValueOnce({
      data: `<html><body><article><p>${'Fetched full text body. '.repeat(15)}</p><img src="https://example.com/hero.jpg" /></article></body></html>`,
      request: { responseURL: 'https://example.com/post-1' },
    });

    const syncFeed = jest.fn(async () => 2);
    const result = await cacheFeedArticles('local-default', sampleFeed, {
      limit: 20,
      syncFeed,
    });

    expect(syncFeed).toHaveBeenCalledTimes(1);
    expect(rssRepository.markArticlesCached).toHaveBeenCalledWith(
      'local-default',
      ['art_full'],
    );
    expect(rssRepository.updateArticleCachedContent).toHaveBeenCalledWith(
      'local-default',
      'art_short',
      expect.stringContaining('Fetched full text body.'),
      'https://example.com/hero.jpg',
    );
    expect(rssRepository.updateFeedMetadata).toHaveBeenCalledWith(
      'local-default',
      'feed_1',
      expect.objectContaining({ lastCachedAt: expect.any(Number) }),
    );
    expect(result).toEqual({
      totalChecked: 2,
      cachedArticles: 2,
      fetchedFullText: 1,
      failedArticles: 0,
    });
  });

  test('runBackgroundArticleCache prioritizes offlineCache feeds and respects maxArticles', async () => {
    const pinnedArticle = makeArticle({
      id: 'art_pinned',
      contentHtml: `<p>${'Pinned full body. '.repeat(20)}</p>`,
    });
    const generalArticle = makeArticle({
      id: 'art_general',
      feedId: 'feed_2',
      contentHtml: `<p>${'General full body. '.repeat(20)}</p>`,
    });

    jest
      .mocked(rssRepository.listOfflineCacheFeeds)
      .mockResolvedValueOnce([sampleFeed]);
    jest
      .mocked(rssRepository.listArticlesNeedingCache)
      .mockResolvedValueOnce([pinnedArticle])
      .mockResolvedValueOnce([generalArticle]);

    const result = await runBackgroundArticleCache('local-default', {
      maxArticles: 2,
    });

    expect(rssRepository.listArticlesNeedingCache).toHaveBeenNthCalledWith(
      1,
      'local-default',
      { feedId: 'feed_1', limit: 2 },
    );
    expect(rssRepository.listArticlesNeedingCache).toHaveBeenNthCalledWith(
      2,
      'local-default',
      { limit: 1 },
    );
    expect(rssRepository.markArticlesCached).toHaveBeenCalledWith(
      'local-default',
      ['art_pinned', 'art_general'],
    );
    expect(result.cachedArticles).toBe(2);
  });
});
