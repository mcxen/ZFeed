import { parseOpml, serializeOpml } from '../src/rss/opml';
import type { RssFeed } from '../src/types/rss';

describe('rss/opml import and export', () => {
  test('parses nested folders, flat outlines, entities, and deduplicates URLs', () => {
    const opmlXml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Exported Subscriptions</title></head>
  <body>
    <outline text="Tech &amp; Engineering" title="Tech &amp; Engineering">
      <outline type="rss" text="Overreacted" title="Overreacted &amp; Notes" xmlUrl="https://overreacted.io/rss.xml" htmlUrl="https://overreacted.io/" />
      <outline type="rss" text="Duplicate" xmlUrl="https://overreacted.io/rss.xml" />
      <outline type="rss" text="Bad" xmlUrl="javascript:alert(1)" />
    </outline>
    <outline type="rss" text="Flat Feed" xmlurl="sspai.com/feed" htmlurl="https://sspai.com/" />
  </body>
</opml>`;

    expect(parseOpml(opmlXml)).toEqual([
      {
        url: 'https://overreacted.io/rss.xml',
        siteUrl: 'https://overreacted.io/',
        title: 'Overreacted & Notes',
        folderName: 'Tech & Engineering',
      },
      {
        url: 'https://sspai.com/feed',
        siteUrl: 'https://sspai.com/',
        title: 'Flat Feed',
        folderName: undefined,
      },
    ]);
    expect(parseOpml('   ')).toEqual([]);
  });

  test('serializes grouped and ungrouped feeds with XML escaping and round-trips cleanly', () => {
    const feeds: RssFeed[] = [
      {
        accountId: 'local-default',
        id: 'feed_1',
        url: 'https://example.com/feed?a=1&b=2',
        siteUrl: 'https://example.com/?x="q"',
        title: 'Feed <One> & "Two"',
        folderName: 'News & Weekly',
        createdAt: 1000,
      },
      {
        accountId: 'local-default',
        id: 'feed_2',
        url: 'https://ungrouped.example.org/atom.xml',
        title: "Solo's Blog",
        createdAt: 2000,
      },
    ];

    const serialized = serializeOpml(feeds, 'ZFeed <Test>');
    expect(serialized).toContain('<title>ZFeed &lt;Test&gt;</title>');
    expect(serialized).toContain('text="News &amp; Weekly"');
    expect(serialized).toContain('Solo&apos;s Blog');

    expect(parseOpml(serialized)).toEqual([
      {
        url: 'https://example.com/feed?a=1&b=2',
        siteUrl: 'https://example.com/?x=%22q%22',
        title: 'Feed <One> & "Two"',
        folderName: 'News & Weekly',
      },
      {
        url: 'https://ungrouped.example.org/atom.xml',
        siteUrl: undefined,
        title: "Solo's Blog",
        folderName: undefined,
      },
    ]);
  });
});
