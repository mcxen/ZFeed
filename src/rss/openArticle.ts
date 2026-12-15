import type { Href } from 'expo-router';
import { useReadingQueueStore } from '@/store/useReadingQueueStore';
import type { RssArticle } from '@/types/rss';

let nextReaderKey = 0;

/** Seed only this navigation with the article already loaded by its list. */
export function openArticleReader(
  router: { push: (href: Href) => void },
  article: RssArticle,
  queueIds?: readonly string[],
): void {
  const id = article.id.trim();
  if (!id) return;
  const key = String(++nextReaderKey);
  useReadingQueueStore.getState().setQueue(queueIds ?? [id], id, {
    key,
    article: id === article.id ? article : { ...article, id },
  });
  router.push(`/article/${encodeURIComponent(id)}?reader=${key}` as Href);
}
