import { redirectSystemPath } from '../src/app/+native-intent';
import {
  extractFeedSubscriptionUrl,
  extractZhihuRedirectTarget,
  getSafeExternalUrl,
  isLikelyFeedUrl,
  parseAppUrl,
  parseRichContentDevelopmentUrl,
  parseZhihuUrl,
  sanitizeNavigationUrlForLog,
} from '../src/utils/url';

test('navigation logs omit query, fragment, and credentials', () => {
  expect(
    sanitizeNavigationUrlForLog(
      'https://user:password@example.com/feed.xml?token=secret#frag',
    ),
  ).toBe('https://example.com/feed.xml');
  expect(sanitizeNavigationUrlForLog('broken#secret')).toBe('[invalid-url]');
  expect(sanitizeNavigationUrlForLog('zfeed://article/1#hash')).toBe(
    '[non-web-url]',
  );
});

test('restricts external links to safe http/https URLs without credentials', () => {
  expect(getSafeExternalUrl('https://example.com/article?q=1')).toBe(
    'https://example.com/article?q=1',
  );
  expect(getSafeExternalUrl('http://example.com')).toBe('http://example.com/');
  expect(getSafeExternalUrl('javascript:alert(1)')).toBeNull();
  expect(getSafeExternalUrl('file:///private/test')).toBeNull();
  expect(getSafeExternalUrl('https://user:password@example.com')).toBeNull();
});

test('routes zfeed://, feed://, internal paths and likely feed URLs properly', () => {
  expect(parseAppUrl('/article/art_42')).toBe('/article/art_42');
  expect(parseAppUrl('zfeed:///article/art_42')).toBe('/article/art_42');
  expect(parseAppUrl('zfeed://feed/feed_1')).toBe('/feed/feed_1');
  expect(parseAppUrl('feed://example.com/rss.xml')).toBe(
    '/(tabs)/subscriptions?subscribeUrl=https%3A%2F%2Fexample.com%2Frss.xml',
  );
  expect(parseAppUrl('https://blog.example.com/feed.xml')).toBe(
    '/(tabs)/subscriptions?subscribeUrl=https%3A%2F%2Fblog.example.com%2Ffeed.xml',
  );
  expect(parseAppUrl('https://example.com/regular-page')).toBeNull();
  expect(parseAppUrl('zfeed:///dev/rich-content/prototype')).toBeNull();
  expect(parseZhihuUrl('zhihu--:///dev/rich-content/prototype')).toBeNull();
});

test('detects feed subscription URLs and unwraps legacy link redirects', () => {
  expect(isLikelyFeedUrl('https://example.com/atom.xml')).toBe(true);
  expect(isLikelyFeedUrl('https://example.com/about')).toBe(false);
  expect(extractFeedSubscriptionUrl('feed:https://example.com/index.xml')).toBe(
    'https://example.com/index.xml',
  );
  expect(
    extractZhihuRedirectTarget(
      'https://link.zhihu.com/?target=https%3A%2F%2Fexample.com%2Fpost',
    ),
  ).toBe('https://example.com/post');
});

test('native-intent redirects dev routes only in dev and maps app URLs', () => {
  expect(
    redirectSystemPath({
      path: 'zfeed:///article/abc',
      initial: true,
    }),
  ).toBe('/article/abc');
  expect(
    parseRichContentDevelopmentUrl('zfeed:///dev/rich-content/case-1'),
  ).toBe('/dev/rich-content/case-1');
});
