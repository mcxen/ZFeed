import { Share } from 'react-native';
import {
  buildContentShareText,
  resolveContentShareUrl,
  shareContent,
} from '../src/utils/contentActions';
import { showToast } from '../src/utils/toast';

jest.mock('../src/utils/toast', () => ({ showToast: jest.fn() }));

const share = jest.spyOn(Share, 'share');

beforeEach(() => {
  jest.clearAllMocks();
  share.mockResolvedValue({
    action: Share.sharedAction,
    activityType: undefined,
  });
});

test('resolves safe http/https URLs and rejects invalid or credentialed links', () => {
  expect(
    resolveContentShareUrl('article', {
      id: 'art-1',
      url: 'https://blog.example.com/posts/1?ref=rss',
    }),
  ).toBe('https://blog.example.com/posts/1?ref=rss');

  expect(
    resolveContentShareUrl('article', {
      id: 'art-1',
      url: 'https://user:pass@blog.example.com/posts/1',
    }),
  ).toBe('');

  expect(
    resolveContentShareUrl('article', {
      id: '',
      url: 'https://blog.example.com/posts/1',
    }),
  ).toBe('');

  expect(
    resolveContentShareUrl('article', {
      id: 'art-1',
      url: 'javascript:alert(1)',
    }),
  ).toBe('');
});

test('builds readable share text and escapes Markdown special characters', () => {
  const data = {
    id: 'art-42',
    title: '深入 *React*\n[Native]',
    author: '张三*作者*',
    feedTitle: '工程博客',
    url: 'https://example.com/post-42',
  };

  expect(buildContentShareText('article', data, 'plain')).toBe(
    '深入 *React* [Native]\n\n张三*作者* · 工程博客\n\nhttps://example.com/post-42',
  );
  expect(buildContentShareText('article', data, 'markdown')).toBe(
    '### 深入 \\*React\\* \\[Native\\]\n\n**张三\\*作者\\*** · **工程博客**\n\nhttps://example.com/post-42',
  );
});

test('calls native system Share with article metadata or warns when empty', async () => {
  expect(
    await shareContent('article', {
      id: 'art-1',
      title: 'RSS 新篇',
      url: 'https://example.com/a',
    }),
  ).toBe(true);
  expect(share).toHaveBeenCalledWith({
    title: 'RSS 新篇',
    message: 'RSS 新篇\n\nhttps://example.com/a',
    url: 'https://example.com/a',
  });

  expect(await shareContent('article', { id: 'art-2' })).toBe(false);
  expect(showToast).toHaveBeenCalledWith('当前内容缺少可分享的链接或文本');
});
