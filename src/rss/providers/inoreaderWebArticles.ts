import { type Element, isTag } from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import { normalizeArticleLink, resolveSafeHttpUrl } from '@/rss/parser';
import type { RssArticle } from '@/types/rss';

export interface InoreaderWebArticle {
  aid: string;
  fid?: string;
  oid?: string;
  link: string;
  title: string;
  isRead: boolean;
  isStarred: boolean;
  summary?: string;
}

export function extractXajaxHtmlChunks(payload: unknown): string[] {
  const chunks: string[] = [];
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return;
      if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))
      ) {
        try {
          visit(JSON.parse(trimmed) as unknown);
          return;
        } catch {
          // 按 HTML / 文本继续。
        }
      }
      if (
        /data-aid=/i.test(trimmed) ||
        /<div\b/i.test(trimmed) ||
        /<article\b/i.test(trimmed)
      ) {
        chunks.push(trimmed);
      }
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (value && typeof value === 'object') {
      for (const nested of Object.values(value as Record<string, unknown>)) {
        visit(nested);
      }
    }
  };
  visit(payload);
  return chunks;
}

function isInoreaderAid(value: string): boolean {
  return /^\d{6,}$/.test(value.trim());
}

function findTitleAnchor(node: Element): Element | null {
  const byClass = DomUtils.findOne(
    (child) =>
      isTag(child) &&
      child.name === 'a' &&
      /\barticle_title_link\b/.test(child.attribs?.class || ''),
    [node],
  );
  if (byClass && isTag(byClass)) return byClass;
  const byHref = DomUtils.findOne(
    (child) => {
      if (!isTag(child) || child.name !== 'a') return false;
      const href = child.attribs?.href || '';
      return /^https?:/i.test(href) && !/inoreader\.com/i.test(href);
    },
    [node],
  );
  return byHref && isTag(byHref) ? byHref : null;
}

export function parseInoreaderArticleHtml(html: string): InoreaderWebArticle[] {
  if (!html.trim()) return [];
  const document = parseDocument(html);
  const nodes = DomUtils.findAll(
    (node) => isTag(node) && Boolean(node.attribs?.['data-aid']),
    document,
  );
  const results: InoreaderWebArticle[] = [];
  const seen = new Set<string>();

  for (const node of nodes) {
    if (!isTag(node)) continue;
    const aid = (node.attribs['data-aid'] || '').trim();
    if (!isInoreaderAid(aid) || seen.has(aid)) continue;

    const titleLink = findTitleAnchor(node);
    const href =
      titleLink && isTag(titleLink) ? titleLink.attribs.href?.trim() : '';
    const link = resolveSafeHttpUrl(href);
    if (!link) continue;

    const title = titleLink
      ? DomUtils.textContent(titleLink).replace(/\s+/g, ' ').trim()
      : '';
    const summaryNode = DomUtils.findOne(
      (child) =>
        isTag(child) &&
        /\barticle_(?:content|short_content|magazine_content)\b/.test(
          child.attribs?.class || '',
        ),
      [node],
    );
    const summary = summaryNode
      ? DomUtils.textContent(summaryNode).replace(/\s+/g, ' ').trim()
      : '';

    seen.add(aid);
    results.push({
      aid,
      fid: (node.attribs['data-fid'] || '').trim() || undefined,
      oid: (node.attribs['data-oid'] || '').trim() || undefined,
      link,
      title: title || '无标题',
      isRead: node.attribs['data-read'] === '1',
      isStarred: node.attribs['data-fav'] === '1',
      summary: summary || undefined,
    });
  }

  return results;
}

export function parseInoreaderWebArticles(
  payload: unknown,
): InoreaderWebArticle[] {
  const html = extractXajaxHtmlChunks(payload).join('\n');
  return parseInoreaderArticleHtml(html);
}

export function matchInoreaderWebArticles(
  localArticles: readonly RssArticle[],
  webArticles: readonly InoreaderWebArticle[],
): Array<{ local: RssArticle; web: InoreaderWebArticle }> {
  const byLink = new Map<string, RssArticle>();
  const byAid = new Map<string, RssArticle>();
  for (const article of localArticles) {
    const key = normalizeArticleLink(article.link);
    if (key && !byLink.has(key)) byLink.set(key, article);
    const aid = article.remoteId?.trim();
    if (aid && isInoreaderAid(aid) && !byAid.has(aid)) {
      byAid.set(aid, article);
    }
  }

  const matches: Array<{ local: RssArticle; web: InoreaderWebArticle }> = [];
  const usedLocal = new Set<string>();
  for (const web of webArticles) {
    const key = normalizeArticleLink(web.link);
    const local = byAid.get(web.aid) || (key ? byLink.get(key) : undefined);
    if (!local || usedLocal.has(local.id)) continue;
    usedLocal.add(local.id);
    matches.push({ local, web });
  }
  return matches;
}
