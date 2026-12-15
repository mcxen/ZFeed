import {
  feedsForCategories,
  searchCuratedFeeds,
} from '../src/rss/defaultFeeds';
import {
  buildRsshubFeedUrl,
  normalizeRsshubInstance,
  remapOfficialRsshubFeed,
  resolveUserFeedInput,
} from '../src/rss/rsshub';

describe('rsshub helpers', () => {
  test('builds route urls against instance', () => {
    expect(buildRsshubFeedUrl('/zhihu/hotlist', 'https://rsshub.app/')).toBe(
      'https://rsshub.app/zhihu/hotlist',
    );
    expect(normalizeRsshubInstance('https://hub.slarker.me///')).toBe(
      'https://hub.slarker.me',
    );
  });

  test('resolves user input routes and absolute urls', () => {
    expect(resolveUserFeedInput('/bilibili/ranking/0/3')).toContain(
      '/bilibili/ranking/0/3',
    );
    expect(resolveUserFeedInput('https://sspai.com/feed')).toBe(
      'https://sspai.com/feed',
    );
  });

  test('interest categories expand to feeds', () => {
    const feeds = feedsForCategories(['hot', 'tech']);
    expect(feeds.length).toBeGreaterThan(3);
    expect(feeds.every((f) => f.kind === 'rss')).toBe(true);
    expect(searchCuratedFeeds('知乎')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'zhihu-hot', resolvedUrl: '' }),
      ]),
    );
    expect(
      feedsForCategories(['hot', 'tech'], 'https://feeds.example.com/rsshub'),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'github-trending',
          resolvedUrl:
            'https://feeds.example.com/rsshub/github/trending/daily/any',
        }),
      ]),
    );
  });
});

test('blocks auto-adding all official routes but retains direct feeds and custom instances', () => {
  const official = searchCuratedFeeds('', 'https://RSSHUB.APP./mirror');
  const routes = official.filter((feed) => feed.kind === 'rsshub');
  expect(routes).toHaveLength(8);
  expect(routes.every((feed) => feed.resolvedUrl === '')).toBe(true);
  expect(
    official
      .filter((feed) => feed.kind === 'rss')
      .every((feed) => feed.resolvedUrl),
  ).toBe(true);
  expect(
    searchCuratedFeeds('', 'http://rsshub.local:1200')
      .filter((feed) => feed.kind === 'rsshub')
      .every((feed) =>
        feed.resolvedUrl.startsWith('http://rsshub.local:1200/'),
      ),
  ).toBe(true);
});
test('migration only maps official routes to an explicitly configured instance and never moves query strings', () => {
  expect(
    remapOfficialRsshubFeed(
      'https://rsshub.app/36kr/news/latest',
      'https://feeds.example.com/hub/',
    ),
  ).toBe('https://feeds.example.com/hub/36kr/news/latest');
  expect(
    remapOfficialRsshubFeed(
      'https://rsshub.app/github/trending/daily/any',
      'https://rsshub.app',
    ),
  ).toBeNull();
  expect(
    remapOfficialRsshubFeed(
      'https://rsshub.app/route?key=test',
      'https://feeds.example.com',
    ),
  ).toBeNull();
  expect(
    remapOfficialRsshubFeed(
      'https://overreacted.io/rss.xml',
      'https://feeds.example.com',
    ),
  ).toBeNull();
});
