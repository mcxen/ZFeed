import {
  buildArticleId,
  buildFeedId,
  discoverFeedUrlsFromHtml,
  normalizeArticleLink,
  normalizeFeedUrl,
  parseFeedDate,
  parseFeedDocument,
  resolveSafeHttpUrl,
} from '../src/rss/parser';

describe('rss/parser URL normalization & safety', () => {
  test('normalizes feed URLs and rejects credentials or unsafe schemes', () => {
    expect(normalizeFeedUrl('  example.com/rss.xml  ')).toBe(
      'https://example.com/rss.xml',
    );
    expect(normalizeFeedUrl('feed://sspai.com/feed')).toBe(
      'https://sspai.com/feed',
    );
    expect(normalizeFeedUrl('feed:https://www.solidot.org/index.rss')).toBe(
      'https://www.solidot.org/index.rss',
    );
    expect(normalizeFeedUrl('//ruanyifeng.com/blog/atom.xml')).toBe(
      'https://ruanyifeng.com/blog/atom.xml',
    );
    expect(
      normalizeFeedUrl('https://user:pass@example.com/feed.xml'),
    ).toBeNull();
    expect(normalizeFeedUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeFeedUrl('file:///etc/passwd')).toBeNull();
    expect(normalizeFeedUrl('')).toBeNull();
  });

  test('normalizes article links for Inoreader matching', () => {
    expect(
      normalizeArticleLink(
        'https://www.Example.com/posts/hello/?utm_source=rss&utm_medium=feed#section',
      ),
    ).toBe('https://example.com/posts/hello');
    expect(normalizeArticleLink('https://example.com/posts/hello')).toBe(
      'https://example.com/posts/hello',
    );
  });

  test('resolves safe HTTP(S) URLs against bases and strips credentials', () => {
    expect(
      resolveSafeHttpUrl(
        '/images/cover.png',
        'https://blog.example.com/post/1',
      ),
    ).toBe('https://blog.example.com/images/cover.png');
    expect(
      resolveSafeHttpUrl('javascript:alert(1)', 'https://blog.example.com'),
    ).toBeUndefined();
    expect(
      resolveSafeHttpUrl('https://secret:tok@blog.example.com/a.png'),
    ).toBeUndefined();
  });

  test('generates deterministic feed and article IDs', () => {
    const f1 = buildFeedId('https://example.com/a.xml');
    const f2 = buildFeedId('https://example.com/b.xml');
    expect(f1).toMatch(/^feed_[0-9a-f]{16}$/);
    expect(f1).toBe(buildFeedId('  https://example.com/a.xml  '));
    expect(f1).not.toBe(f2);

    const a1 = buildArticleId(f1, 'guid-1');
    const a2 = buildArticleId(f1, 'guid-2');
    expect(a1).toMatch(/^art_[0-9a-f]{16}$/);
    expect(a1).not.toBe(a2);
    expect(buildArticleId(f2, 'guid-1')).not.toBe(a1);
  });

  test('parses millisecond numbers, second timestamps, ISO strings, and fallbacks', () => {
    expect(parseFeedDate(1_700_000_000, 123)).toBe(1_700_000_000_000);
    expect(parseFeedDate(1_700_000_000_000, 123)).toBe(1_700_000_000_000);
    expect(parseFeedDate('2025-01-15T08:00:00Z', 123)).toBe(
      Date.parse('2025-01-15T08:00:00Z'),
    );
    expect(parseFeedDate('not-a-date', 999)).toBe(999);
  });
});

describe('rss/parser document formats', () => {
  test('parses RSS 2.0, sanitizes unsafe HTML, and extracts media thumbnails', () => {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>ZFeed Tech</title>
    <link>https://tech.example.com/</link>
    <description>Weekly software engineering notes</description>
    <image><url>/logo.png</url></image>
    <item>
      <guid>post-1</guid>
      <title>Safe RSS Rendering</title>
      <link>/posts/safe-rss</link>
      <dc:creator>Ada</dc:creator>
      <pubDate>Tue, 10 Jun 2025 12:00:00 GMT</pubDate>
      <category>Engineering</category>
      <media:thumbnail url="/thumb.jpg" />
      <content:encoded><![CDATA[
        <p onclick="evil()">Hello <a href="/ref">world</a><a href="javascript:xss()">bad</a></p>
        <script>alert("xss")</script>
        <img data-src="/body-img.png" onerror="boom()" />
      ]]></content:encoded>
    </item>
  </channel>
</rss>`;

    const parsed = parseFeedDocument(
      rssXml,
      'https://tech.example.com/rss.xml',
      1_750_000_000_000,
    );
    expect(parsed.format).toBe('rss');
    expect(parsed.title).toBe('ZFeed Tech');
    expect(parsed.siteUrl).toBe('https://tech.example.com/');
    expect(parsed.iconUrl).toBe('https://tech.example.com/logo.png');
    expect(parsed.items).toHaveLength(1);

    const [item] = parsed.items;
    expect(item.guid).toBe('post-1');
    expect(item.title).toBe('Safe RSS Rendering');
    expect(item.link).toBe('https://tech.example.com/posts/safe-rss');
    expect(item.author).toBe('Ada');
    expect(item.coverImage).toBe('https://tech.example.com/thumb.jpg');
    expect(item.categories).toEqual(['Engineering']);
    expect(item.contentHtml).not.toContain('<script');
    expect(item.contentHtml).not.toContain('onclick');
    expect(item.contentHtml).not.toContain('javascript:');
    expect(item.contentHtml).toContain('https://tech.example.com/ref');
    expect(item.contentHtml).toContain('https://tech.example.com/body-img.png');
  });

  test('parses RDF 1.0 feeds', () => {
    const rdfXml = `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://rdf.example.org/">
    <title>RDF Wire</title>
    <link>https://rdf.example.org/</link>
  </channel>
  <item rdf:about="https://rdf.example.org/item/1">
    <title>RDF Story</title>
    <link>https://rdf.example.org/item/1</link>
    <description>Plain summary text.</description>
    <dc:date>2025-05-01T10:00:00Z</dc:date>
  </item>
</rdf:RDF>`;

    const parsed = parseFeedDocument(
      rdfXml,
      'https://rdf.example.org/feed.rdf',
    );
    expect(parsed.format).toBe('rdf');
    expect(parsed.title).toBe('RDF Wire');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].summary).toBe('Plain summary text.');
    expect(parsed.items[0].publishedAt).toBe(
      Date.parse('2025-05-01T10:00:00Z'),
    );
  });

  test('parses Atom 1.0 feeds with alternate links, xhtml content, and categories', () => {
    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom Journal</title>
  <subtitle>Daily notes</subtitle>
  <link rel="self" href="https://atom.example.com/atom.xml" />
  <link rel="alternate" href="https://atom.example.com/" />
  <icon>/icon.png</icon>
  <author><name>Site Editor</name></author>
  <entry>
    <id>urn:uuid:1234</id>
    <title>Atom Entry Title</title>
    <link rel="alternate" href="/articles/one" />
    <published>2025-06-01T00:00:00Z</published>
    <category term="React Native" />
    <summary>Atom short summary</summary>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Full Atom body <img src="/cover.webp" /></p></div></content>
  </entry>
</feed>`;

    const parsed = parseFeedDocument(
      atomXml,
      'https://atom.example.com/atom.xml',
    );
    expect(parsed.format).toBe('atom');
    expect(parsed.title).toBe('Atom Journal');
    expect(parsed.description).toBe('Daily notes');
    expect(parsed.iconUrl).toBe('https://atom.example.com/icon.png');
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      guid: 'urn:uuid:1234',
      title: 'Atom Entry Title',
      link: 'https://atom.example.com/articles/one',
      author: 'Site Editor',
      summary: 'Atom short summary',
      coverImage: 'https://atom.example.com/cover.webp',
      categories: ['React Native'],
      publishedAt: Date.parse('2025-06-01T00:00:00Z'),
    });
  });

  test('parses JSON Feed 1.1 with content_text fallback and image attachments', () => {
    const jsonFeed = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'JSON Dispatch',
      home_page_url: 'https://json.example.dev/',
      icon: '/avatar.png',
      items: [
        {
          id: 'jf-1',
          url: '/posts/jf-1',
          title: 'JSON Feed Item',
          content_text: 'Line 1\n\nLine 2',
          date_published: '2025-06-10T09:30:00Z',
          authors: [{ name: 'Alice' }, { name: 'Bob' }],
          tags: ['TypeScript', 'RSS'],
          attachments: [{ url: '/banner.jpg', mime_type: 'image/jpeg' }],
        },
      ],
    });

    const parsed = parseFeedDocument(
      jsonFeed,
      'https://json.example.dev/feed.json',
    );
    expect(parsed.format).toBe('jsonfeed');
    expect(parsed.title).toBe('JSON Dispatch');
    expect(parsed.iconUrl).toBe('https://json.example.dev/avatar.png');
    expect(parsed.items[0]).toMatchObject({
      guid: 'jf-1',
      title: 'JSON Feed Item',
      link: 'https://json.example.dev/posts/jf-1',
      author: 'Alice, Bob',
      coverImage: 'https://json.example.dev/banner.jpg',
      categories: ['TypeScript', 'RSS'],
      contentHtml: '<p>Line 1</p><p>Line 2</p>',
    });
  });

  test('throws clear errors for empty, invalid JSON, or unrecognized XML documents', () => {
    expect(() => parseFeedDocument('   ', 'https://example.com')).toThrow();
    expect(() =>
      parseFeedDocument('{bad json', 'https://example.com'),
    ).toThrow();
    expect(() =>
      parseFeedDocument(
        '<html><body>hello</body></html>',
        'https://example.com',
      ),
    ).toThrow();
  });
});

describe('rss/parser HTML feed discovery', () => {
  test('discovers unique HTTP(S) alternate feed links and ignores unsafe targets', () => {
    const html = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="/style.css" />
    <link rel="alternate" type="application/rss+xml; charset=utf-8" title="Main RSS" href="/rss.xml" />
    <link rel="alternate" type="application/rss+xml" title="Duplicate" href="https://site.example.com/rss.xml" />
    <link rel="alternate" type="application/atom+xml" title="Atom" href="https://cdn.example.com/atom.xml" />
    <link rel="alternate" type="application/feed+json" title="Bad" href="javascript:alert(1)" />
  </head>
</html>`;

    expect(
      discoverFeedUrlsFromHtml(html, 'https://site.example.com/blog'),
    ).toEqual([
      {
        url: 'https://site.example.com/rss.xml',
        title: 'Main RSS',
        type: 'application/rss+xml',
      },
      {
        url: 'https://cdn.example.com/atom.xml',
        title: 'Atom',
        type: 'application/atom+xml',
      },
    ]);
  });
});
