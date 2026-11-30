import { create } from 'zustand';

interface ReadingQueueState {
  articleIds: string[];
  currentId: string | null;
  setQueue: (articleIds: readonly string[], currentId: string) => void;
  setCurrentId: (articleId: string) => void;
  clear: () => void;
}

export const useReadingQueueStore = create<ReadingQueueState>((set) => ({
  articleIds: [],
  currentId: null,
  setQueue: (articleIds, currentId) => {
    const unique = Array.from(
      new Set(articleIds.map((id) => id.trim()).filter(Boolean)),
    );
    const safeCurrent = unique.includes(currentId)
      ? currentId
      : (unique[0] ?? null);
    set({
      articleIds: unique,
      currentId: safeCurrent,
    });
  },
  setCurrentId: (articleId) =>
    set((state) =>
      state.articleIds.includes(articleId) ? { currentId: articleId } : state,
    ),
  clear: () => set({ articleIds: [], currentId: null }),
}));
