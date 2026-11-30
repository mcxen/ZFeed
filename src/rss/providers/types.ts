import type {
  RssFeed,
  SourceAccount,
  SourceCredentials,
  SourceProviderType,
} from '@/types/rss';

export interface ProviderCapability {
  readonly supportsDirectFeedSubscribe: boolean;
  readonly supportsRemoteSync: boolean;
  readonly supportsRemoteReadState: boolean;
  readonly supportsRemoteStarState: boolean;
  readonly requiresCredentials: boolean;
  readonly supportsCustomEndpoint: boolean;
}

export interface ProviderMeta {
  readonly type: SourceProviderType;
  readonly name: string;
  readonly badge: string;
  readonly description: string;
  readonly statusLabel: string;
  readonly capabilities: ProviderCapability;
}

export interface SyncResult {
  syncedFeeds: number;
  failedFeeds: number;
  addedOrUpdatedArticles: number;
  errors: Array<{ feedTitle: string; message: string }>;
}

export interface ConnectionTestResult {
  ok: boolean;
  userName?: string;
  userEmail?: string;
  avatarUrl?: string;
  message?: string;
}

export interface SubscribeOptions {
  url: string;
  title?: string;
  folderName?: string;
}

export interface FeedSourceProvider {
  readonly meta: ProviderMeta;
  testConnection(
    account: SourceAccount,
    credentials: SourceCredentials | null,
  ): Promise<ConnectionTestResult>;
  syncAll(
    account: SourceAccount,
    credentials: SourceCredentials | null,
  ): Promise<SyncResult>;
  syncFeed(
    account: SourceAccount,
    feed: RssFeed,
    credentials: SourceCredentials | null,
  ): Promise<number>;
  subscribe(
    account: SourceAccount,
    options: SubscribeOptions,
    credentials: SourceCredentials | null,
  ): Promise<RssFeed>;
  unsubscribe(
    account: SourceAccount,
    feed: RssFeed,
    credentials: SourceCredentials | null,
  ): Promise<void>;
  setReadState(
    account: SourceAccount,
    articleIds: readonly string[],
    remoteIds: readonly string[],
    isRead: boolean,
    credentials: SourceCredentials | null,
  ): Promise<void>;
  setStarredState(
    account: SourceAccount,
    articleId: string,
    remoteId: string | undefined,
    isStarred: boolean,
    credentials: SourceCredentials | null,
  ): Promise<void>;
}
