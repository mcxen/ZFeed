import axios from 'axios';
import { normalizeArticleLink } from '../src/rss/parser';
import {
  buildMinimalReadFeedParams,
  buildXajaxBody,
  encodeXajaxArg,
  fetchInoreaderOpml,
  fetchInoreaderWebArticles,
  isInoreaderArticleAid,
  isInoreaderOpmlBody,
  looksLikeInoreaderLoginHtml,
  markInoreaderArticleRead,
  requireCookieHeader,
  resolveInoreaderAuthMode,
  setInoreaderArticleStarred,
} from '../src/rss/providers/inoreaderCookieClient';
import {
  matchInoreaderWebArticles,
  parseInoreaderWebArticles,
} from '../src/rss/providers/inoreaderWebArticles';
import type { RssArticle } from '../src/types/rss';

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    isAxiosError: jest.fn(() => false),
  },
}));

const mockedAxios = axios as unknown as {
  get: jest.Mock;
  post: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('inoreader cookie auth helpers', () => {
  test('prefers accessToken mode over cookie', () => {
    expect(
      resolveInoreaderAuthMode({
        accessToken: 'tok',
        cookieHeader: 'al=abc; ssid=1',
      }),
    ).toBe('api');
    expect(resolveInoreaderAuthMode({ cookieHeader: 'al=abc; ssid=1' })).toBe(
      'cookie',
    );
    expect(resolveInoreaderAuthMode({})).toBe('none');
  });

  test('requireCookieHeader validates al cookie', () => {
    expect(() => requireCookieHeader(null)).toThrow(/缺少/);
    expect(() => requireCookieHeader({ cookieHeader: 'ssid=only' })).toThrow(
      /缺少 al/,
    );
    expect(requireCookieHeader({ cookieHeader: 'al=secret; ssid=1' })).toBe(
      'al=secret; ssid=1',
    );
  });

  test('detects OPML and login HTML', () => {
    expect(
      isInoreaderOpmlBody('<?xml version="1.0"?><opml version="2.0">'),
    ).toBe(true);
    expect(isInoreaderOpmlBody('<html>nope</html>')).toBe(false);
    expect(
      looksLikeInoreaderLoginHtml(
        '<form id="login_form" method="post" action="/login">',
      ),
    ).toBe(true);
    expect(isInoreaderArticleAid('51331500698')).toBe(true);
    expect(isInoreaderArticleAid('tag:google.com,2005:reader/item/abc')).toBe(
      false,
    );
  });
});

describe('xajax encoding', () => {
  test('encodes N/S/B/JSON args into form body', () => {
    expect(encodeXajaxArg(0)).toBe('N0');
    expect(encodeXajaxArg(true)).toBe('Btrue');
    expect(encodeXajaxArg('S5133')).toBe('S5133');
    expect(encodeXajaxArg({ '5133': 2 })).toBe('{"5133":2}');

    const body = buildXajaxBody('set_fav', [
      'S51331500698',
      1,
      { progress: '', undo: 0 },
    ]);
    expect(body).toContain('xjxfun=set_fav');
    expect(body).toContain('xjxr=');
    // 必须是字面量 xjxargs[]，不能是 URLSearchParams 的 xjxargs%5B%5D
    expect(body).toContain('xjxargs[]=');
    expect(body).not.toContain('xjxargs%5B%5D=');
    expect(body).toContain(`xjxargs[]=${encodeURIComponent('S51331500698')}`);
    expect(body).toContain(`xjxargs[]=${encodeURIComponent('N1')}`);
    expect(body).toContain(
      `xjxargs[]=${encodeURIComponent(JSON.stringify({ progress: '', undo: 0 }))}`,
    );
  });

  test('buildMinimalReadFeedParams stays stable for P0', () => {
    expect(buildMinimalReadFeedParams()).toMatchObject({
      filter_type: 'all_articles',
      filter_id: -3,
    });
  });
});

describe('cookie HTTP calls', () => {
  test('fetchInoreaderOpml accepts OPML body', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      status: 200,
      data: `<?xml version="1.0"?><opml version="2.0"><body><outline type="rss" text="A" xmlUrl="https://a.test/rss.xml"/></body></opml>`,
      request: {
        responseURL: 'https://www.inoreader.com/reader/subscriptions/export',
      },
    });

    const xml = await fetchInoreaderOpml(
      'https://www.inoreader.com',
      'al=secret; ssid=1',
    );
    expect(xml).toContain('<opml');
    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://www.inoreader.com/reader/subscriptions/export',
      expect.objectContaining({
        headers: expect.objectContaining({
          Cookie: 'al=secret; ssid=1',
        }),
      }),
    );
  });

  test('fetchInoreaderOpml rejects login HTML', async () => {
    mockedAxios.get.mockResolvedValueOnce({
      status: 200,
      data: '<html><form id="login_form"></form></html>',
      request: { responseURL: 'https://www.inoreader.com/login' },
    });
    await expect(
      fetchInoreaderOpml('https://www.inoreader.com', 'al=stale; ssid=1'),
    ).rejects.toThrow(/登录已失效/);
  });

  test('mark read and star post xajax bodies', async () => {
    mockedAxios.post.mockResolvedValue({
      status: 200,
      data: '{"xjxobj":[]}',
    });

    await markInoreaderArticleRead(
      'https://www.inoreader.com',
      'al=secret; ssid=1',
      '51331500698',
    );
    await setInoreaderArticleStarred(
      'https://www.inoreader.com',
      'al=secret; ssid=1',
      '51331500698',
      true,
    );

    expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    const readCall = mockedAxios.post.mock.calls[0];
    expect(readCall[0]).toContain('xjxfun=read_article');
    expect(readCall[1]).toContain('read_article');
    expect(readCall[1]).toContain('xjxargs[]=');
    expect(readCall[1]).not.toContain('xjxargs%5B%5D=');
    expect(readCall[1]).toContain(encodeURIComponent('"51331500698":2'));
    expect(readCall[1]).toContain('xjxargs[]=*');

    const favCall = mockedAxios.post.mock.calls[1];
    expect(favCall[0]).toContain('xjxfun=set_fav');
    expect(favCall[1]).toContain(encodeURIComponent('S51331500698'));
    expect(favCall[1]).toContain(encodeURIComponent('N1'));
  });

  test('mark unread encodes value 1 and unread=true', async () => {
    mockedAxios.post.mockResolvedValue({
      status: 200,
      data: '{"xjxobj":[]}',
    });
    await markInoreaderArticleRead(
      'https://www.inoreader.com',
      'al=secret; ssid=1',
      '51331500698',
      false,
    );
    const body = mockedAxios.post.mock.calls[0][1] as string;
    expect(body).toContain(encodeURIComponent('"51331500698":1'));
    expect(body).toContain(`xjxargs[]=${encodeURIComponent('Btrue')}`);
  });

  test('fetchInoreaderWebArticles pages print_articles and parses data-aid cards', async () => {
    const printHtml = `<div class="ar article_unreaded" data-aid="51331500698" data-fid="444" data-read="0" data-fav="1"><a class="article_title_link" href="https://blog.dev/posts/hello?utm_source=rss">Hello</a></div>`;
    mockedAxios.post
      .mockResolvedValueOnce({
        status: 200,
        data: JSON.stringify({
          xjxobj: [{ cmd: 'as', prop: 'innerHTML', data: printHtml }],
        }),
      })
      .mockResolvedValueOnce({
        status: 200,
        data: '{"xjxobj":[]}',
      });

    const items = await fetchInoreaderWebArticles(
      'https://www.inoreader.com',
      'al=secret; ssid=1',
      { unreadOnly: true, maxPages: 3 },
    );
    expect(items).toEqual([
      expect.objectContaining({
        aid: '51331500698',
        fid: '444',
        title: 'Hello',
        isRead: false,
        isStarred: true,
      }),
    ]);
    expect(normalizeArticleLink(items[0].link)).toBe(
      'https://blog.dev/posts/hello',
    );
    expect(mockedAxios.post.mock.calls[0][0]).toContain(
      'xjxfun=print_articles',
    );
    expect(mockedAxios.post.mock.calls[0][1]).toContain('print_articles');
    expect(mockedAxios.post.mock.calls[0][1]).not.toContain('xjxargs%5B%5D=');
  });
});

describe('inoreader web article matching', () => {
  test('parses xajax HTML and matches local RSS by canonical link', () => {
    const payload = {
      xjxobj: [
        {
          cmd: 'as',
          data: `<div class="ar" data-aid="51331500698" data-read="0" data-fav="0"><a class="article_title_link" href="https://www.example.com/post-1?utm_source=rss">First Post</a></div>`,
        },
      ],
    };
    const web = parseInoreaderWebArticles(payload);
    expect(web).toHaveLength(1);

    const local: RssArticle[] = [
      {
        accountId: 'ino-cookie',
        id: 'local-article',
        feedId: 'feed_demo',
        feedTitle: 'Demo',
        guid: 'item-1',
        title: 'First Post',
        link: 'https://example.com/post-1/',
        summary: 's',
        contentHtml: '<p>s</p>',
        publishedAt: 1,
        fetchedAt: 1,
        isRead: false,
        isStarred: false,
        categories: [],
      },
    ];
    expect(matchInoreaderWebArticles(local, web)).toEqual([
      {
        local: local[0],
        web: expect.objectContaining({ aid: '51331500698' }),
      },
    ]);
  });

  test('matches local articles by Inoreader aid when links differ', () => {
    const web = parseInoreaderWebArticles({
      xjxobj: [
        {
          cmd: 'as',
          data: `<div class="ar" data-aid="51331500698" data-read="0" data-fav="0"><a class="article_title_link" href="https://other.example/p">First Post</a></div>`,
        },
      ],
    });
    const local: RssArticle[] = [
      {
        accountId: 'ino-cookie',
        id: 'local-article',
        remoteId: '51331500698',
        feedId: 'feed_demo',
        feedTitle: 'Demo',
        guid: 'item-1',
        title: 'First Post',
        link: 'https://example.com/post-1',
        summary: 's',
        contentHtml: '<p>s</p>',
        publishedAt: 1,
        fetchedAt: 1,
        isRead: false,
        isStarred: false,
        categories: [],
      },
    ];
    expect(matchInoreaderWebArticles(local, web)).toEqual([
      {
        local: local[0],
        web: expect.objectContaining({ aid: '51331500698' }),
      },
    ]);
  });
});
