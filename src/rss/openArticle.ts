import type { Href } from 'expo-router';
import { useReadingQueueStore } from '@/store/useReadingQueueStore';

/** 打开文章阅读器，并可选写入左右滑动队列。 */
export function openArticleReader(
  router: { push: (href: Href) => void },
  articleId: string,
  queueIds?: readonly string[],
): void {
  const id = articleId.trim();
  if (!id) return;
  if (queueIds && queueIds.length > 0) {
    useReadingQueueStore.getState().setQueue(queueIds, id);
  } else {
    useReadingQueueStore.getState().setQueue([id], id);
  }
  router.push(`/article/${encodeURIComponent(id)}` as Href);
}
