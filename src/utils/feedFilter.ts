import { extractPlainSummary } from '@/rss/parser';
import type { RssArticle } from '@/types/rss';
import {
  type CompiledFeedRegex,
  compileFeedRegexes,
  matchesFeedRegex,
} from './feedRegex';

export type FilterMode = 'collapse' | 'hide';

export interface FeedFilterRules {
  blockSponsored: boolean;
  blockEmptyBody: boolean;
  keepStarred: boolean;
  regexPatterns: string[];
}

export type FilterCategory = 'ad' | 'quality' | 'regex';

export interface FilterVerdict {
  filtered: boolean;
  reason?: string;
  category?: FilterCategory;
}

export interface CollapsedGroup {
  type: '__collapsed__';
  key: string;
  items: { item: RssArticle; reason: string; category: FilterCategory }[];
}

export type FilteredFeedItem = RssArticle | CollapsedGroup;

export function supportsLocalFeedFilter(tab: string): boolean {
  return (
    tab === 'recommend' || tab === 'all' || tab === 'unread' || tab === 'today'
  );
}

const SPONSORED_PATTERNS = [
  /(?:^|[\s[【(])(广告|推广|赞助|Sponsored|Advertisement|Promoted)(?:[\s\]】):：]|$)/i,
  /doubleclick\.net|googlesyndication\.com|adservice\.google|taboola\.com/i,
];

function isSponsoredArticle(article: RssArticle): boolean {
  const combined = `${article.title}\n${article.summary}\n${article.contentHtml.slice(0, 2000)}`;
  return SPONSORED_PATTERNS.some((pattern) => pattern.test(combined));
}

function isEmptyBodyArticle(article: RssArticle): boolean {
  const plain = extractPlainSummary(
    article.contentHtml || article.summary || '',
    200,
  );
  return plain.trim().length < 24;
}

export function evaluateFeedItem(
  item: RssArticle,
  rules: FeedFilterRules,
  compiledRegexes?: CompiledFeedRegex[],
): FilterVerdict {
  if (rules.keepStarred && item.isStarred) {
    return { filtered: false };
  }

  if (rules.blockSponsored && isSponsoredArticle(item)) {
    return {
      filtered: true,
      category: 'ad',
      reason: '推广或赞助内容',
    };
  }

  if (rules.blockEmptyBody && isEmptyBodyArticle(item)) {
    return {
      filtered: true,
      category: 'quality',
      reason: '正文内容过短或仅有标题',
    };
  }

  const regexes = compiledRegexes ?? compileFeedRegexes(rules.regexPatterns);
  const matchedPattern = matchesFeedRegex(item, regexes);
  if (matchedPattern) {
    return {
      filtered: true,
      category: 'regex',
      reason: `命中正则规则：${matchedPattern}`,
    };
  }

  return { filtered: false };
}

export function applyFeedFilter(
  items: RssArticle[],
  rules: FeedFilterRules,
  mode: FilterMode,
): FilteredFeedItem[] {
  const compiledRegexes = compileFeedRegexes(rules.regexPatterns);
  const output: FilteredFeedItem[] = [];
  let pendingCollapsed: {
    item: RssArticle;
    reason: string;
    category: FilterCategory;
  }[] = [];

  const flushCollapsed = () => {
    if (pendingCollapsed.length === 0) return;
    output.push({
      type: '__collapsed__',
      key: `collapsed:${pendingCollapsed.map((entry) => entry.item.id).join(',')}`,
      items: pendingCollapsed,
    });
    pendingCollapsed = [];
  };

  for (const item of items) {
    const verdict = evaluateFeedItem(item, rules, compiledRegexes);
    if (!verdict.filtered) {
      flushCollapsed();
      output.push(item);
      continue;
    }

    if (mode === 'hide') {
      continue;
    }

    pendingCollapsed.push({
      item,
      reason: verdict.reason || '已按过滤规则折叠',
      category: verdict.category || 'regex',
    });
  }

  flushCollapsed();
  return output;
}

export function isCollapsedGroup(item: unknown): item is CollapsedGroup {
  return (
    typeof item === 'object' &&
    item !== null &&
    (item as { type?: unknown }).type === '__collapsed__' &&
    Array.isArray((item as { items?: unknown }).items)
  );
}

export interface FilterStats {
  total: number;
  filtered: number;
  byAd: number;
  byQuality: number;
  byRegex: number;
}

export function computeFilterStats(
  items: RssArticle[],
  rules: FeedFilterRules,
): FilterStats {
  const compiledRegexes = compileFeedRegexes(rules.regexPatterns);
  let filtered = 0;
  let byAd = 0;
  let byQuality = 0;
  let byRegex = 0;

  for (const item of items) {
    const verdict = evaluateFeedItem(item, rules, compiledRegexes);
    if (!verdict.filtered) continue;
    filtered += 1;
    if (verdict.category === 'ad') byAd += 1;
    else if (verdict.category === 'quality') byQuality += 1;
    else byRegex += 1;
  }

  return {
    total: items.length,
    filtered,
    byAd,
    byQuality,
    byRegex,
  };
}
