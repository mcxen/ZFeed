import {
  feedsForCategories,
  searchCuratedFeeds,
} from '../src/rss/defaultFeeds';
import {
  buildRsshubFeedUrl,
  normalizeRsshubInstance,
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
    expect(feeds.some((f) => f.kind === 'rsshub')).toBe(true);
    expect(searchCuratedFeeds('知乎').some((f) => f.id === 'zhihu-hot')).toBe(
      true,
    );
  });
});
