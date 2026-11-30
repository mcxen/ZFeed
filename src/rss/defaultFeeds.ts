export interface CuratedFeedPreset {
  url: string;
  siteUrl: string;
  title: string;
  description: string;
  folderName: string;
  initialDefault?: boolean;
}

export const CURATED_FEED_PRESETS: readonly CuratedFeedPreset[] = [
  {
    url: 'https://www.ruanyifeng.com/blog/atom.xml',
    siteUrl: 'https://www.ruanyifeng.com/blog/',
    title: '阮一峰的网络日志',
    description: '科技爱好者周刊与技术随笔，持续更新多年。',
    folderName: '技术与周刊',
    initialDefault: true,
  },
  {
    url: 'https://sspai.com/feed',
    siteUrl: 'https://sspai.com/',
    title: '少数派',
    description: '高效工作、数字生活与软件应用指南。',
    folderName: '数字生活',
    initialDefault: true,
  },
  {
    url: 'https://www.solidot.org/index.rss',
    siteUrl: 'https://www.solidot.org/',
    title: 'Solidot',
    description: '奇客的资讯，重要的东西。聚焦开源与科技前沿。',
    folderName: '科技资讯',
    initialDefault: true,
  },
  {
    url: 'https://expo.dev/changelog/rss.xml',
    siteUrl: 'https://expo.dev/changelog',
    title: 'Expo Changelog',
    description: 'Expo SDK 与 React Native 工具链官方更新日志。',
    folderName: '技术与周刊',
    initialDefault: true,
  },
  {
    url: 'https://hnrss.org/frontpage',
    siteUrl: 'https://news.ycombinator.com/',
    title: 'Hacker News 首页精选',
    description: 'HN 社区当日最受关注的工程师讨论与项目分享。',
    folderName: '科技资讯',
  },
  {
    url: 'https://www.v2ex.com/index.xml',
    siteUrl: 'https://www.v2ex.com/',
    title: 'V2EX',
    description: '创意工作者与开发者社区最新话题。',
    folderName: '社区精选',
  },
  {
    url: 'https://www.ifanr.com/feed',
    siteUrl: 'https://www.ifanr.com/',
    title: '爱范儿',
    description: '关注消费电子、智能硬件与设计趋势。',
    folderName: '科技资讯',
  },
  {
    url: 'https://overreacted.io/rss.xml',
    siteUrl: 'https://overreacted.io/',
    title: 'Overreacted',
    description: 'Dan Abramov 的前端与软件工程深度文章。',
    folderName: '技术与周刊',
  },
];
