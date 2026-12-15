import {
  buildRsshubFeedUrl,
  isOfficialRsshubUrl,
  normalizeRsshubInstance,
} from '@/rss/rsshub';

export type CuratedFeedKind = 'rss' | 'rsshub';

export interface CuratedFeedPreset {
  id: string;
  /** 普通 RSS 完整 URL；RSSHub 源可为空，用 route 生成。 */
  url?: string;
  /** RSSHub 路由，如 /zhihu/hotlist */
  route?: string;
  kind: CuratedFeedKind;
  siteUrl: string;
  title: string;
  description: string;
  folderName: string;
  /** 旧版自动灌入用；新版 Landing 以分类选择为准。 */
  initialDefault?: boolean;
}

export interface FeedInterestCategory {
  id: string;
  title: string;
  description: string;
  icon: string;
  feedIds: readonly string[];
}

export const CURATED_FEED_PRESETS: readonly CuratedFeedPreset[] = [
  {
    id: 'ruanyifeng',
    url: 'https://www.ruanyifeng.com/blog/atom.xml',
    kind: 'rss',
    siteUrl: 'https://www.ruanyifeng.com/blog/',
    title: '阮一峰的网络日志',
    description: '科技爱好者周刊与技术随笔。',
    folderName: '技术',
    initialDefault: true,
  },
  {
    id: 'sspai',
    url: 'https://sspai.com/feed',
    kind: 'rss',
    siteUrl: 'https://sspai.com/',
    title: '少数派',
    description: '高效工作与数字生活。',
    folderName: '数字生活',
    initialDefault: true,
  },
  {
    id: 'solidot',
    url: 'https://www.solidot.org/index.rss',
    kind: 'rss',
    siteUrl: 'https://www.solidot.org/',
    title: 'Solidot',
    description: '开源与科技前沿资讯。',
    folderName: '科技资讯',
    initialDefault: true,
  },
  {
    id: 'expo-changelog',
    url: 'https://expo.dev/changelog/rss.xml',
    kind: 'rss',
    siteUrl: 'https://expo.dev/changelog',
    title: 'Expo Changelog',
    description: 'Expo / React Native 官方更新。',
    folderName: '技术',
  },
  {
    id: 'hn',
    url: 'https://hnrss.org/frontpage',
    kind: 'rss',
    siteUrl: 'https://news.ycombinator.com/',
    title: 'Hacker News',
    description: '工程师社区热门讨论。',
    folderName: '科技资讯',
  },
  {
    id: 'v2ex',
    url: 'https://www.v2ex.com/index.xml',
    kind: 'rss',
    siteUrl: 'https://www.v2ex.com/',
    title: 'V2EX',
    description: '创意工作者社区话题。',
    folderName: '社区',
  },
  {
    id: 'ifanr',
    url: 'https://www.ifanr.com/feed',
    kind: 'rss',
    siteUrl: 'https://www.ifanr.com/',
    title: '爱范儿',
    description: '消费电子与智能硬件。',
    folderName: '科技资讯',
  },
  {
    id: 'overreacted',
    url: 'https://overreacted.io/rss.xml',
    kind: 'rss',
    siteUrl: 'https://overreacted.io/',
    title: 'Overreacted',
    description: 'Dan Abramov 的前端深度文。',
    folderName: '技术',
  },
  {
    id: 'zhihu-hot',
    kind: 'rsshub',
    route: '/zhihu/hotlist',
    siteUrl: 'https://www.zhihu.com/hot',
    title: '知乎热榜',
    description: '知乎实时热榜（经 RSSHub）。',
    folderName: '热榜',
  },
  {
    id: 'weibo-hot',
    kind: 'rsshub',
    route: '/weibo/search/hot',
    siteUrl: 'https://weibo.com/',
    title: '微博热搜',
    description: '微博热搜榜（经 RSSHub）。',
    folderName: '热榜',
  },
  {
    id: 'bilibili-ranking',
    kind: 'rsshub',
    route: '/bilibili/ranking/0/3',
    siteUrl: 'https://www.bilibili.com/v/popular/rank/all',
    title: 'B站全站排行',
    description: 'Bilibili 排行榜（经 RSSHub）。',
    folderName: '视频',
  },
  {
    id: '36kr-news',
    kind: 'rsshub',
    route: '/36kr/news/latest',
    siteUrl: 'https://36kr.com/',
    title: '36氪快讯',
    description: '创投与商业快讯（经 RSSHub）。',
    folderName: '商业',
  },
  {
    id: 'douban-movie',
    kind: 'rsshub',
    route: '/douban/movie/playing',
    siteUrl: 'https://movie.douban.com/',
    title: '豆瓣正在热映',
    description: '影院热映影片（经 RSSHub）。',
    folderName: '文娱',
  },
  {
    id: 'github-trending',
    kind: 'rsshub',
    route: '/github/trending/daily/any',
    siteUrl: 'https://github.com/trending',
    title: 'GitHub Trending',
    description: '每日热门开源项目（经 RSSHub）。',
    folderName: '技术',
  },
  {
    id: 'thepaper',
    kind: 'rsshub',
    route: '/thepaper/featured',
    siteUrl: 'https://www.thepaper.cn/',
    title: '澎湃新闻精选',
    description: '澎湃精选报道（经 RSSHub）。',
    folderName: '新闻',
  },
  {
    id: 'cls-telegraph',
    kind: 'rsshub',
    route: '/cls/telegraph',
    siteUrl: 'https://www.cls.cn/',
    title: '财联社电报',
    description: '财经快讯电报（经 RSSHub）。',
    folderName: '商业',
  },
];

export const FEED_INTEREST_CATEGORIES: readonly FeedInterestCategory[] = [
  {
    id: 'tech',
    title: '技术与开发',
    description: '博客、开源与工程师社区',
    icon: 'code-slash-outline',
    feedIds: [
      'ruanyifeng',
      'expo-changelog',
      'overreacted',
      'github-trending',
      'v2ex',
    ],
  },
  {
    id: 'news',
    title: '科技资讯',
    description: '数码、互联网与前沿快讯',
    icon: 'newspaper-outline',
    feedIds: ['solidot', 'hn', 'ifanr', '36kr-news'],
  },
  {
    id: 'lifestyle',
    title: '数字生活',
    description: '效率工具与生活方式',
    icon: 'phone-portrait-outline',
    feedIds: ['sspai'],
  },
  {
    id: 'hot',
    title: '热榜热点',
    description: '知乎 / 微博等实时热榜（RSSHub）',
    icon: 'flame-outline',
    feedIds: ['zhihu-hot', 'weibo-hot', 'thepaper'],
  },
  {
    id: 'video',
    title: '视频文娱',
    description: 'B站排行与电影热映',
    icon: 'videocam-outline',
    feedIds: ['bilibili-ranking', 'douban-movie'],
  },
  {
    id: 'biz',
    title: '商业财经',
    description: '创投与财经电报',
    icon: 'trending-up-outline',
    feedIds: ['36kr-news', 'cls-telegraph'],
  },
];

export function getCuratedFeedById(id: string): CuratedFeedPreset | undefined {
  return CURATED_FEED_PRESETS.find((item) => item.id === id);
}

export function resolveCuratedFeedUrl(
  preset: CuratedFeedPreset,
  rsshubInstance?: string | null,
): string {
  if (preset.kind === 'rsshub' && preset.route) {
    const instance = normalizeRsshubInstance(rsshubInstance);
    return isOfficialRsshubUrl(instance)
      ? ''
      : buildRsshubFeedUrl(preset.route, instance);
  }
  return preset.url || '';
}

export function feedsForCategories(
  categoryIds: readonly string[],
  rsshubInstance?: string | null,
): Array<CuratedFeedPreset & { resolvedUrl: string }> {
  const idSet = new Set<string>();
  for (const categoryId of categoryIds) {
    const category = FEED_INTEREST_CATEGORIES.find(
      (item) => item.id === categoryId,
    );
    if (!category) continue;
    for (const feedId of category.feedIds) idSet.add(feedId);
  }
  return CURATED_FEED_PRESETS.filter((preset) => idSet.has(preset.id))
    .map((preset) => ({
      ...preset,
      resolvedUrl: resolveCuratedFeedUrl(preset, rsshubInstance),
    }))
    .filter((preset) => Boolean(preset.resolvedUrl));
}

export function searchCuratedFeeds(
  query: string,
  rsshubInstance?: string | null,
): Array<CuratedFeedPreset & { resolvedUrl: string }> {
  const q = query.trim().toLocaleLowerCase();
  const list = CURATED_FEED_PRESETS.map((preset) => ({
    ...preset,
    resolvedUrl: resolveCuratedFeedUrl(preset, rsshubInstance),
  }));
  if (!q) return list;
  return list.filter((preset) =>
    `${preset.title} ${preset.description} ${preset.folderName} ${preset.route || ''} ${preset.url || ''}`
      .toLocaleLowerCase()
      .includes(q),
  );
}
