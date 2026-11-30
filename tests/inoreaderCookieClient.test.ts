import axios from 'axios';
import {
  buildMinimalReadFeedParams,
  buildXajaxBody,
  encodeXajaxArg,
  fetchInoreaderOpml,
  isInoreaderArticleAid,
  isInoreaderOpmlBody,
  looksLikeInoreaderLoginHtml,
  markInoreaderArticleRead,
  requireCookieHeader,
  resolveInoreaderAuthMode,
  setInoreaderArticleStarred,
} from '../src/rss/providers/inoreaderCookieClient';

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
});
