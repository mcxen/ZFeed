import { resolvePaneDetailHref } from '../src/features/adaptive-layout/selection';
import { openArticleReader } from '../src/rss/openArticle';
import { useReadingQueueStore } from '../src/store/useReadingQueueStore';
import type { RssArticle } from '../src/types/rss';

const article: RssArticle = {
  accountId: 'source-b',
  id: 'article 1',
  feedId: 'feed',
  feedTitle: 'Feed',
  guid: 'id',
  title: 'Title',
  link: 'https://example.org/article',
  summary: 'Summary',
  contentHtml: '<p>正文</p>',
  publishedAt: 1,
  fetchedAt: 1,
  isRead: false,
  isStarred: false,
  categories: [],
};
beforeEach(() => useReadingQueueStore.getState().clear());

test('opens the selected article even if the list queue changed and preserves pane route seed', () => {
  const push = jest.fn();
  openArticleReader({ push }, article, ['neighbor', 'neighbor', '']);
  const detail = resolvePaneDetailHref(push.mock.calls[0][0]);
  const state = useReadingQueueStore.getState();
  expect(state.articleIds).toEqual([article.id, 'neighbor']);
  expect(state.currentId).toBe(article.id);
  expect(detail?.params).toEqual({ id: article.id, reader: state.launch?.key });
  expect(state.launch?.article).toEqual(article);
});

test('starts a new launch per tap and clears the seed with the queue', () => {
  const push = jest.fn();
  openArticleReader({ push }, article);
  const old = useReadingQueueStore.getState().launch?.key;
  openArticleReader({ push }, article);
  expect(useReadingQueueStore.getState().launch?.key).not.toBe(old);
  useReadingQueueStore.getState().clear();
  expect(useReadingQueueStore.getState().launch).toBeNull();
});

test('does not navigate if the article has no usable ID', () => {
  const push = jest.fn();
  openArticleReader({ push }, { ...article, id: ' ' });
  expect(push).not.toHaveBeenCalled();
});
