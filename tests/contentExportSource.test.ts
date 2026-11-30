import { ContentExportError } from '../src/features/content-export/errors';
import { resolveExportSource } from '../src/features/content-export/resolveSource';
import type {
  ExportTarget,
  ExportTaskContext,
} from '../src/features/content-export/types';
import { walkZhihuDocument } from '../src/features/rich-content/documentTraversal';
import { rssRepository } from '../src/storage/rssRepository';

let mockSessionVersion = 5;

jest.mock('../src/features/rich-content', () => ({
  ...jest.requireActual(
    '../src/features/rich-content/normalization/normalizeZhihuDocument',
  ),
}));
jest.mock('../src/storage/rssRepository', () => ({
  rssRepository: {
    getArticleById: jest.fn(),
  },
}));
jest.mock('../src/store/useSourceStore', () => ({
  getSourceSessionVersion: () => mockSessionVersion,
  getActiveSourceAccount: () => ({
    id: 'local-default',
    type: 'local',
    name: '本地离线订阅',
    authStatus: 'ready',
    createdAt: 1700000000000,
  }),
}));

const target: ExportTarget = {
  type: 'article',
  id: 'art_123',
  sessionVersion: 5,
};

let controller: AbortController;
let context: ExportTaskContext;

function sourceText(
  source: Awaited<ReturnType<typeof resolveExportSource>>,
): string {
  return [...walkZhihuDocument(source.document)]
    .flatMap((node) => (node.type === 'text' ? [node.text] : []))
    .join('\n');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSessionVersion = 5;
  controller = new AbortController();
  context = {
    signal: controller.signal,
    assertActive: jest.fn(),
    onProgress: jest.fn(),
  };
});

test('loads offline RSS article from sqlite repository and preserves metadata', async () => {
  jest.mocked(rssRepository.getArticleById).mockResolvedValue({
    accountId: 'local-default',
    id: 'art_123',
    feedId: 'feed_1',
    feedTitle: '工程博客',
    guid: 'guid-123',
    title: '离线 RSS 导出测试',
    link: 'https://example.com/posts/123',
    author: '作者示例',
    summary: '简短摘要',
    contentHtml: '<p>完整的离线文章正文内容</p>',
    publishedAt: 1700000000000,
    fetchedAt: 1700000000000,
    isRead: false,
    isStarred: false,
    categories: [],
  });

  const source = await resolveExportSource(target, context);

  expect(rssRepository.getArticleById).toHaveBeenCalledWith(
    'local-default',
    'art_123',
  );
  expect(source.title).toBe('离线 RSS 导出测试');
  expect(source.author).toBe('作者示例 · 工程博客');
  expect(source.sourceUrl).toBe('https://example.com/posts/123');
  expect(source.completeness).toBe('complete');
  expect(source.warnings).toEqual([]);
  expect(sourceText(source)).toContain('完整的离线文章正文内容');
});

test('falls back to plain summary with partial warning when full HTML is absent', async () => {
  jest.mocked(rssRepository.getArticleById).mockResolvedValue({
    accountId: 'local-default',
    id: 'art_123',
    feedId: 'feed_1',
    feedTitle: '简报',
    guid: 'guid-123',
    title: '仅摘要文章',
    link: 'https://example.com/summary',
    summary: '这是仅提供摘要的 RSS 正文',
    contentHtml: '',
    publishedAt: 1700000000000,
    fetchedAt: 1700000000000,
    isRead: false,
    isStarred: false,
    categories: [],
  });

  const source = await resolveExportSource(target, context);

  expect(source.completeness).toBe('partial');
  expect(source.warnings).toContain('原订阅仅提供摘要，导出内容为摘要文本');
  expect(sourceText(source)).toContain('这是仅提供摘要的 RSS 正文');
});

test('rejects missing article or stale source session version', async () => {
  jest.mocked(rssRepository.getArticleById).mockResolvedValue(null);
  await expect(resolveExportSource(target, context)).rejects.toThrow(
    ContentExportError,
  );

  mockSessionVersion = 6;
  await expect(resolveExportSource(target, context)).rejects.toThrow(
    ContentExportError,
  );
});
