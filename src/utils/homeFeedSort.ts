import type { HomeFeedSort, RssArticle } from '@/types/rss';

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Mulberry32：给定种子的可复现乱序，刷新换种子即可换一批推荐。 */
function createRng(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sortHomeArticles(
  articles: readonly RssArticle[],
  sort: HomeFeedSort,
  seedKey: string,
): RssArticle[] {
  const items = articles.slice();
  if (sort === 'unreadFirst') {
    items.sort((a, b) => {
      if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
      return b.publishedAt - a.publishedAt;
    });
    return items;
  }
  if (sort === 'random') {
    const rng = createRng(hashSeed(seedKey));
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = items[i];
      items[i] = items[j];
      items[j] = tmp;
    }
    return items;
  }
  items.sort((a, b) => b.publishedAt - a.publishedAt);
  return items;
}

export function homeFeedSortLabel(sort: HomeFeedSort): string {
  switch (sort) {
    case 'unreadFirst':
      return '未读优先';
    case 'random':
      return '随机推荐';
    default:
      return '时间倒序';
  }
}
