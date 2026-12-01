import axios from 'axios';
import { type ChildNode, type Element, isTag } from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import {
  extractPlainSummary,
  resolveSafeHttpUrl,
  sanitizeArticleHtml,
} from '@/rss/parser';
import { rssRepository } from '@/storage/rssRepository';
import type { RssArticle, RssFeed } from '@/types/rss';

export const MANUAL_FEED_CACHE_LIMIT = 20;
export const BACKGROUND_CACHE_MAX_ARTICLES = 6;
const CACHE_FETCH_CONCURRENCY = 3;
const ARTICLE_FETCH_TIMEOUT_MS = 10_000;
const FULL_CONTENT_TEXT_THRESHOLD = 240;

const CHROME_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'nav',
  'header',
  'footer',
  'aside',
  'form',
  'iframe',
  'svg',
]);

const CONTENT_HINT_RE =
  /\b(article[-_]?content|post[-_]?content|entry[-_]?content|post[-_]?body|markdown[-_]?body|rich_media_content|article[-_]?body|story[-_]?body)\b/i;

export interface FeedCacheResult {
  totalChecked: number;
  cachedArticles: number;
  fetchedFullText: number;
  failedArticles: number;
}

function stripChromeNodes(nodes: ChildNode[]): void {
  for (const node of [...nodes]) {
    if (!isTag(node)) continue;
    if (CHROME_TAGS.has(node.name.toLowerCase())) {
      DomUtils.removeElement(node);
      continue;
    }
    if (node.children?.length) {
      stripChromeNodes(node.children);
    }
  }
}

function findPrimaryContainer(
  root: ReturnType<typeof parseDocument>,
): Element | null {
  const articleEl = DomUtils.findOne(
    (el) => el.name.toLowerCase() === 'article',
    root.children,
    true,
  );
  if (articleEl && DomUtils.textContent(articleEl).trim().length >= 120) {
    return articleEl;
  }

  const mainEl = DomUtils.findOne(
    (el) =>
      el.name.toLowerCase() === 'main' ||
      el.attribs?.role?.toLowerCase() === 'main',
    root.children,
    true,
  );
  if (mainEl && DomUtils.textContent(mainEl).trim().length >= 120) {
    return mainEl;
  }

  const hintEl = DomUtils.findOne(
    (el) =>
      CONTENT_HINT_RE.test(el.attribs?.class ?? '') ||
      CONTENT_HINT_RE.test(el.attribs?.id ?? ''),
    root.children,
    true,
  );
  if (hintEl && DomUtils.textContent(hintEl).trim().length >= 120) {
    return hintEl;
  }

  const bodyEl = DomUtils.findOne(
    (el) => el.name.toLowerCase() === 'body',
    root.children,
    true,
  );
  return bodyEl ?? null;
}

/**
 * 从网页 HTML 中提取正文主体并做安全清洗（仅保留 http/https 资源，移除脚本）。
 */
export function extractReadableArticleHtml(
  rawHtml: string,
  pageUrl: string,
): { html: string; firstImage?: string } | null {
  const trimmed = rawHtml.trim();
  if (!trimmed) return null;

  const doc = parseDocument(trimmed);
  stripChromeNodes(doc.children);
  const container = findPrimaryContainer(doc);
  const fragment = container
    ? DomUtils.getInnerHTML(container)
    : DomUtils.getInnerHTML(doc);
  const sanitized = sanitizeArticleHtml(fragment, pageUrl);
  if (!sanitized.html.trim()) return null;
  return sanitized;
}

/**
 * 判断文章是否仅含摘要或占位正文，需要从原文链接异步拉取全文。
 */
export function needsFullTextFetch(
  article: Pick<RssArticle, 'contentHtml' | 'summary' | 'link' | 'isCached'>,
): boolean {
  if (article.isCached) return false;
  if (!resolveSafeHttpUrl(article.link)) return false;
  const plainText = extractPlainSummary(article.contentHtml, 2000).trim();
  if (!plainText) return true;
  if (plainText.length < FULL_CONTENT_TEXT_THRESHOLD) {
    return true;
  }
  return false;
}

async function fetchArticleFullText(
  article: RssArticle,
): Promise<{ html: string; firstImage?: string } | null> {
  const safeUrl = resolveSafeHttpUrl(article.link);
  if (!safeUrl) return null;

  const response = await axios.get<string>(safeUrl, {
    timeout: ARTICLE_FETCH_TIMEOUT_MS,
    responseType: 'text',
    transformResponse: [
      (data: unknown) => (typeof data === 'string' ? data : String(data ?? '')),
    ],
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'User-Agent': 'ZFeed/0.1.0 (RSS Reader; +https://github.com/mcxen/ZFeed)',
    },
  });

  const finalUrl =
    (response.request as { responseURL?: string } | undefined)?.responseURL ||
    safeUrl;
  return extractReadableArticleHtml(response.data ?? '', finalUrl);
}

async function cacheArticleBatch(
  accountId: string,
  articles: readonly RssArticle[],
): Promise<FeedCacheResult> {
  if (articles.length === 0) {
    return {
      totalChecked: 0,
      cachedArticles: 0,
      fetchedFullText: 0,
      failedArticles: 0,
    };
  }

  const alreadyFullIds: string[] = [];
  const toFetch: RssArticle[] = [];
  for (const article of articles) {
    if (needsFullTextFetch(article)) {
      toFetch.push(article);
    } else {
      alreadyFullIds.push(article.id);
    }
  }

  if (alreadyFullIds.length > 0) {
    await rssRepository.markArticlesCached(accountId, alreadyFullIds);
  }

  let cursor = 0;
  let fetchedFullText = 0;
  let failedArticles = 0;

  if (toFetch.length > 0) {
    const workers = Array.from(
      { length: Math.min(CACHE_FETCH_CONCURRENCY, toFetch.length) },
      async () => {
        while (cursor < toFetch.length) {
          const index = cursor;
          cursor += 1;
          const article = toFetch[index];
          try {
            const extracted = await fetchArticleFullText(article);
            if (extracted) {
              await rssRepository.updateArticleCachedContent(
                accountId,
                article.id,
                extracted.html,
                extracted.firstImage,
              );
              fetchedFullText += 1;
            } else {
              await rssRepository.markArticlesCached(accountId, [article.id]);
            }
          } catch {
            failedArticles += 1;
          }
        }
      },
    );
    await Promise.all(workers);
  }

  return {
    totalChecked: articles.length,
    cachedArticles: alreadyFullIds.length + fetchedFullText,
    fetchedFullText,
    failedArticles,
  };
}

/**
 * 为指定订阅源缓存部分最新/未读文章（默认最多 20 篇）。
 */
export async function cacheFeedArticles(
  accountId: string,
  feed: RssFeed,
  options: { limit?: number; syncFeed?: () => Promise<number> } = {},
): Promise<FeedCacheResult> {
  if (options.syncFeed) {
    await options.syncFeed();
  }
  const limit = Math.max(1, options.limit ?? MANUAL_FEED_CACHE_LIMIT);
  const candidates = await rssRepository.listArticlesNeedingCache(accountId, {
    feedId: feed.id,
    limit,
  });
  const result = await cacheArticleBatch(accountId, candidates);
  await rssRepository.updateFeedMetadata(accountId, feed.id, {
    lastCachedAt: Date.now(),
  });
  return result;
}

/**
 * 后台异步缓存文章：优先处理用户开启了「离线缓存」的订阅，其次处理最新未读文章。
 */
export async function runBackgroundArticleCache(
  accountId: string,
  options: { maxArticles?: number } = {},
): Promise<FeedCacheResult> {
  const maxArticles = Math.max(
    1,
    options.maxArticles ?? BACKGROUND_CACHE_MAX_ARTICLES,
  );
  const pinnedFeeds = await rssRepository.listOfflineCacheFeeds(accountId);
  const selected: RssArticle[] = [];
  const seenIds = new Set<string>();

  for (const feed of pinnedFeeds) {
    if (selected.length >= maxArticles) break;
    const feedArticles = await rssRepository.listArticlesNeedingCache(
      accountId,
      {
        feedId: feed.id,
        limit: maxArticles - selected.length,
      },
    );
    for (const article of feedArticles) {
      if (!seenIds.has(article.id)) {
        seenIds.add(article.id);
        selected.push(article);
      }
    }
  }

  if (selected.length < maxArticles) {
    const generalArticles = await rssRepository.listArticlesNeedingCache(
      accountId,
      {
        limit: maxArticles - selected.length,
      },
    );
    for (const article of generalArticles) {
      if (!seenIds.has(article.id)) {
        seenIds.add(article.id);
        selected.push(article);
      }
    }
  }

  const result = await cacheArticleBatch(accountId, selected);
  if (pinnedFeeds.length > 0 && result.cachedArticles > 0) {
    const now = Date.now();
    const touchedFeedIds = new Set(selected.map((a) => a.feedId));
    for (const feed of pinnedFeeds) {
      if (touchedFeedIds.has(feed.id)) {
        await rssRepository.updateFeedMetadata(accountId, feed.id, {
          lastCachedAt: now,
        });
      }
    }
  }
  return result;
}
