export type SourceProviderType = 'local' | 'feedly' | 'inoreader';

export type SourceAuthStatus = 'ready' | 'needs_auth' | 'error';

export interface SourceAccount {
  id: string;
  type: SourceProviderType;
  name: string;
  subtitle?: string;
  baseUrl?: string;
  userName?: string;
  userEmail?: string;
  avatarUrl?: string;
  authStatus: SourceAuthStatus;
  lastSyncedAt?: number;
  lastError?: string | null;
  createdAt: number;
}

export interface SourceCredentials {
  accessToken?: string;
  refreshToken?: string;
  appId?: string;
  appKey?: string;
  expiresAt?: number;
  /**
   * Inoreader Free / 网页登录模式：完整 Cookie 请求头，例如 `al=…; ssid=…`。
   * 仅存 SecureStore，不得写入 Zustand 元数据、日志或遥测。
   */
  cookieHeader?: string;
}

export interface RssFeed {
  accountId: string;
  id: string;
  url: string;
  remoteId?: string;
  siteUrl?: string;
  title: string;
  description?: string;
  iconUrl?: string;
  folderName?: string;
  etag?: string;
  lastModified?: string;
  lastFetchedAt?: number;
  lastError?: string | null;
  createdAt: number;
  /** 用户手动指定该订阅优先/自动进行离线缓存。 */
  offlineCache?: boolean;
  /** 上次完成文章离线缓存的时间戳。 */
  lastCachedAt?: number;
  unreadCount?: number;
  articleCount?: number;
}

export interface RssArticle {
  accountId: string;
  id: string;
  remoteId?: string;
  feedId: string;
  feedTitle: string;
  feedIconUrl?: string;
  folderName?: string;
  guid: string;
  title: string;
  link: string;
  author?: string;
  summary: string;
  contentHtml: string;
  coverImage?: string;
  publishedAt: number;
  fetchedAt: number;
  isRead: boolean;
  isStarred: boolean;
  readAt?: number;
  categories: string[];
  /** 本地已改已读，尚未得到 Inoreader 远端确认。 */
  remoteSyncPending?: boolean;
  /** 文章正文是否已离线缓存。 */
  isCached?: boolean;
}

export interface RssFolderSummary {
  name: string;
  feedCount: number;
  unreadCount: number;
  feeds: RssFeed[];
}

export interface ParsedFeedItem {
  guid: string;
  title: string;
  link: string;
  author?: string;
  summary: string;
  contentHtml: string;
  coverImage?: string;
  publishedAt: number;
  categories: string[];
}

export interface ParsedFeedDocument {
  format: 'rss' | 'atom' | 'rdf' | 'jsonfeed';
  title: string;
  siteUrl?: string;
  description?: string;
  iconUrl?: string;
  items: ParsedFeedItem[];
}

export interface OpmlOutlineEntry {
  url: string;
  siteUrl?: string;
  title: string;
  folderName?: string;
}

export type ArticleListFilter =
  | 'recommend'
  | 'all'
  | 'unread'
  | 'today'
  | 'starred';

/** 首页信息流排序。 */
export type HomeFeedSort = 'time' | 'unreadFirst' | 'random';

export interface RssAccountStats {
  feedCount: number;
  unreadCount: number;
  starredCount: number;
  articleCount: number;
}
