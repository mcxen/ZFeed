import { create } from 'zustand';
import type { RssArticle } from '@/types/rss';

interface ReaderLaunch {
  key: string;
  article: RssArticle;
}

interface ReadingQueueState {
  articleIds: string[];
  currentId: string | null;
  launch: ReaderLaunch | null;
  setQueue: (
    articleIds: readonly string[],
    currentId: string,
    launch?: ReaderLaunch,
  ) => void;
  setCurrentId: (articleId: string) => void;
  clear: () => void;
}

export const useReadingQueueStore = create<ReadingQueueState>((set) => ({
  articleIds: [],
  currentId: null,
  launch: null,
  setQueue: (articleIds, currentId, launch) => {
    const unique = Array.from(
      new Set(articleIds.map((id) => id.trim()).filter(Boolean)),
    );
    if (currentId && !unique.includes(currentId)) unique.unshift(currentId);
    const safeCurrent = unique.includes(currentId)
      ? currentId
      : (unique[0] ?? null);
    set({
      articleIds: unique,
      currentId: safeCurrent,
      launch: launch ?? null,
    });
  },
  setCurrentId: (articleId) =>
    set((state) =>
      state.articleIds.includes(articleId) ? { currentId: articleId } : state,
    ),
  clear: () => set({ articleIds: [], currentId: null, launch: null }),
}));
