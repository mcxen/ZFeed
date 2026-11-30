import type { SourceProviderType } from '@/types/rss';
import { feedlyProvider } from './feedlyProvider';
import { inoreaderProvider } from './inoreaderProvider';
import { localProvider } from './localProvider';
import type { FeedSourceProvider, ProviderMeta } from './types';

const PROVIDERS: Record<SourceProviderType, FeedSourceProvider> = {
  local: localProvider,
  feedly: feedlyProvider,
  inoreader: inoreaderProvider,
};

export function getSourceProvider(
  type: SourceProviderType,
): FeedSourceProvider {
  return PROVIDERS[type] ?? localProvider;
}

export const SOURCE_PROVIDER_LIST: readonly ProviderMeta[] = [
  localProvider.meta,
  feedlyProvider.meta,
  inoreaderProvider.meta,
];

export interface PlannedSourceMeta {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly note: string;
}

export const PLANNED_SOURCE_ROADMAP: readonly PlannedSourceMeta[] = [
  {
    id: 'freshrss',
    name: 'FreshRSS',
    description: '自建开源聚合服务，兼容 Google Reader API。',
    note: '可临时在 Inoreader 适配器中填写自建服务地址试用 GReader 接口。',
  },
  {
    id: 'miniflux',
    name: 'Miniflux',
    description: '极简高效 Go 语言 RSS 服务，支持 Fever / GReader / REST API。',
    note: '规划后续推出独立原生 REST API 适配器。',
  },
];
