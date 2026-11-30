import type { RssArticle } from '../src/types/rss';
import {
  applyFeedFilter,
  computeFilterStats,
  evaluateFeedItem,
  type FeedFilterRules,
  isCollapsedGroup,
  supportsLocalFeedFilter,
} from '../src/utils/feedFilter';
import {
  normalizeFeedRegexPatterns,
  parseFeedRegexInput,
} from '../src/utils/feedRegex';

function makeArticle(overrides: Partial<RssArticle> = {}): RssArticle {
  return {
    accountId: 'local-default',
    id: overrides.id ?? 'art-1',
    feedId: 'feed-1',
    feedTitle: '工程周刊',
    guid: overrides.id ?? 'guid-1',
    title: 'TypeScript 架构实践与性能优化',
    link: 'https://example.com/posts/1',
    author: 'Alice',
    summary: '这是一篇详细讨论前端工程架构、增量构建与离线持久化方案的文章。',
    contentHtml:
      '<p>这是一篇详细讨论前端工程架构、增量构建与离线持久化方案的文章。</p>',
    publishedAt: 1_700_000_000_000,
    fetchedAt: 1_700_000_000_000,
    isRead: false,
    isStarred: false,
    categories: [],
    ...overrides,
  };
}

const baseRules: FeedFilterRules = {
  blockSponsored: true,
  blockEmptyBody: true,
  keepStarred: true,
  regexPatterns: ['广告关键词|推广软文'],
};

test('supports local filtering on reading tabs except starred', () => {
  expect(supportsLocalFeedFilter('all')).toBe(true);
  expect(supportsLocalFeedFilter('unread')).toBe(true);
  expect(supportsLocalFeedFilter('today')).toBe(true);
  expect(supportsLocalFeedFilter('starred')).toBe(false);
});

test('filters sponsored posts, short empty bodies, and regex matches while exempting starred items', () => {
  const sponsored = makeArticle({
    id: 'ad-1',
    title: '[Sponsored] 限时云服务折扣推广',
  });
  const emptyBody = makeArticle({
    id: 'empty-1',
    summary: '短讯',
    contentHtml: '<p>短讯</p>',
  });
  const regexHit = makeArticle({
    id: 'regex-1',
    summary: '包含推广软文的一篇文章正文，足够长以便跳过过短检测。',
    contentHtml: '<p>包含推广软文的一篇文章正文，足够长以便跳过过短检测。</p>',
  });
  const starredSponsored = makeArticle({
    id: 'star-1',
    title: '[广告] 星标豁免测试',
    isStarred: true,
  });
  const normal = makeArticle({ id: 'normal-1' });

  expect(evaluateFeedItem(sponsored, baseRules)).toMatchObject({
    filtered: true,
    category: 'ad',
  });
  expect(evaluateFeedItem(emptyBody, baseRules)).toMatchObject({
    filtered: true,
    category: 'quality',
  });
  expect(evaluateFeedItem(regexHit, baseRules)).toMatchObject({
    filtered: true,
    category: 'regex',
  });
  expect(evaluateFeedItem(starredSponsored, baseRules)).toEqual({
    filtered: false,
  });
  expect(evaluateFeedItem(normal, baseRules)).toEqual({ filtered: false });

  const collapsed = applyFeedFilter(
    [normal, sponsored, emptyBody, regexHit, starredSponsored],
    baseRules,
    'collapse',
  );
  expect(collapsed).toHaveLength(3);
  expect(isCollapsedGroup(collapsed[1])).toBe(true);
  if (isCollapsedGroup(collapsed[1])) {
    expect(collapsed[1].items).toHaveLength(3);
  }

  const hidden = applyFeedFilter(
    [normal, sponsored, emptyBody, regexHit, starredSponsored],
    baseRules,
    'hide',
  );
  expect(hidden.map((item) => ('id' in item ? item.id : ''))).toEqual([
    'normal-1',
    'star-1',
  ]);

  expect(
    computeFilterStats(
      [normal, sponsored, emptyBody, regexHit, starredSponsored],
      baseRules,
    ),
  ).toEqual({
    total: 5,
    filtered: 3,
    byAd: 1,
    byQuality: 1,
    byRegex: 1,
  });
});

test('validates RE2 patterns safely and rejects lookaround / invalid regex lines', () => {
  const parsed = parseFeedRegexInput('valid_word\n(?<=foo)bar\n[unclosed');
  expect(parsed.patterns).toEqual(['valid_word']);
  expect(parsed.invalidLines).toEqual([2, 3]);

  expect(
    normalizeFeedRegexPatterns(['  foo  ', 'foo', '(unclosed', '']),
  ).toEqual(['foo']);
});
