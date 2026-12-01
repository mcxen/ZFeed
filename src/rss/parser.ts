import {
  type ChildNode,
  type Element,
  isCDATA,
  isTag,
  isText,
} from 'domhandler';
import { DomUtils, parseDocument } from 'htmlparser2';
import type { ParsedFeedDocument, ParsedFeedItem } from '@/types/rss';

const REMOVED_TAGS = new Set([
  'script',
  'style',
  'noscript',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'template',
]);

const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const ALLOWED_IMAGE_PROTOCOLS = new Set(['http:', 'https:']);

function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  );
}

export function normalizeFeedUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (/^feed:https?:\/\//i.test(candidate)) {
    candidate = candidate.slice('feed:'.length);
  } else if (/^feed:\/\//i.test(candidate)) {
    const rest = candidate.slice('feed://'.length);
    candidate = /^https?:\/\//i.test(rest) ? rest : `https://${rest}`;
  } else if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    if (candidate.includes(':') && !candidate.startsWith('//')) return null;
    candidate = candidate.startsWith('//')
      ? `https:${candidate}`
      : `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function isTrackingQueryParam(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower.startsWith('utm_') ||
    lower === 'fbclid' ||
    lower === 'gclid' ||
    lower === 'mc_cid' ||
    lower === 'mc_eid'
  );
}

/** 对齐 Inoreader 列表与本地 RSS 条目的原文链接。 */
export function normalizeArticleLink(rawUrl: string): string | null {
  const resolved = normalizeFeedUrl(rawUrl);
  if (!resolved) return null;
  try {
    const parsed = new URL(resolved);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    for (const key of [...parsed.searchParams.keys()]) {
      if (isTrackingQueryParam(key)) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return parsed.href.replace(/\/$/, '') || parsed.href;
  } catch {
    return resolved;
  }
}

export function buildFeedId(feedUrl: string): string {
  return `feed_${stableHash(feedUrl.trim())}`;
}

export function buildArticleId(feedId: string, guidOrLink: string): string {
  return `art_${stableHash(`${feedId}\0${guidOrLink.trim()}`)}`;
}

export function resolveSafeHttpUrl(
  candidate: string | undefined | null,
  baseUrl?: string,
): string | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed) return undefined;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (
      !ALLOWED_IMAGE_PROTOCOLS.has(resolved.protocol) ||
      resolved.username ||
      resolved.password
    ) {
      return undefined;
    }
    return resolved.href;
  } catch {
    return undefined;
  }
}

function resolveSafeLinkUrl(
  candidate: string | undefined | null,
  baseUrl?: string,
): string | undefined {
  if (!candidate) return undefined;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('#')) return undefined;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (
      !ALLOWED_LINK_PROTOCOLS.has(resolved.protocol) ||
      resolved.username ||
      resolved.password
    ) {
      return undefined;
    }
    return resolved.href;
  } catch {
    return undefined;
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';
  return normalized
    .split(/\n{2,}/)
    .map(
      (paragraph) =>
        `<p>${escapeHtml(paragraph.trim()).replace(/\n/g, '<br/>')}</p>`,
    )
    .join('');
}

function looksLikeHtml(value: string): boolean {
  return /<\/?(?:p|div|br|img|a|ul|ol|li|h[1-6]|blockquote|pre|code|figure|table|strong|em|b|i|span)\b/i.test(
    value,
  );
}

export function extractPlainSummary(html: string, maxLength = 220): string {
  if (!html.trim()) return '';
  const document = parseDocument(html);
  const text = DomUtils.textContent(document)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

export function sanitizeArticleHtml(
  rawHtml: string,
  baseUrl?: string,
): { html: string; firstImage?: string } {
  const trimmed = rawHtml.trim();
  if (!trimmed) return { html: '' };
  const normalizedInput = looksLikeHtml(trimmed)
    ? trimmed
    : plainTextToHtml(trimmed);
  const document = parseDocument(normalizedInput);
  let firstImage: string | undefined;

  function cleanNodes(nodes: ChildNode[]): void {
    for (const node of [...nodes]) {
      if (!isTag(node)) continue;
      const tagName = node.name.toLowerCase();
      if (REMOVED_TAGS.has(tagName)) {
        DomUtils.removeElement(node);
        continue;
      }

      const attribs = node.attribs ?? {};
      for (const attr of Object.keys(attribs)) {
        const lower = attr.toLowerCase();
        if (lower.startsWith('on') || lower === 'style' || lower === 'srcset') {
          delete attribs[attr];
        }
      }

      if (tagName === 'a' && typeof attribs.href === 'string') {
        const safeHref = resolveSafeLinkUrl(attribs.href, baseUrl);
        if (safeHref) {
          attribs.href = safeHref;
        } else {
          delete attribs.href;
        }
      }

      if (tagName === 'img') {
        const rawSrc =
          attribs.src ||
          attribs['data-src'] ||
          attribs['data-original'] ||
          attribs['data-actualsrc'];
        const safeSrc = resolveSafeHttpUrl(rawSrc, baseUrl);
        if (safeSrc) {
          attribs.src = safeSrc;
          if (!firstImage) firstImage = safeSrc;
        } else {
          DomUtils.removeElement(node);
          continue;
        }
      }

      if (
        (tagName === 'video' || tagName === 'source') &&
        typeof attribs.src === 'string'
      ) {
        const safeSrc = resolveSafeHttpUrl(attribs.src, baseUrl);
        if (safeSrc) {
          attribs.src = safeSrc;
        } else {
          delete attribs.src;
        }
      }

      if (node.children?.length) {
        cleanNodes(node.children);
      }
    }
  }

  cleanNodes(document.children);
  return {
    html: DomUtils.getInnerHTML(document).trim(),
    firstImage,
  };
}

function normalizeTagName(element: Element): string {
  return element.name.toLowerCase();
}

function matchesTagName(element: Element, expected: string): boolean {
  const full = normalizeTagName(element);
  const target = expected.toLowerCase();
  if (full === target) return true;
  const colonIndex = full.indexOf(':');
  if (colonIndex >= 0 && !target.includes(':')) {
    return full.slice(colonIndex + 1) === target;
  }
  return false;
}

function childElements(parent: { children?: ChildNode[] }): Element[] {
  return (parent.children ?? []).filter(isTag);
}

function findFirstChild(
  parent: { children?: ChildNode[] },
  tagNames: readonly string[],
): Element | undefined {
  for (const child of childElements(parent)) {
    if (tagNames.some((tag) => normalizeTagName(child) === tag.toLowerCase())) {
      return child;
    }
  }
  return undefined;
}

function findChildren(
  parent: { children?: ChildNode[] },
  tagNames: readonly string[],
): Element[] {
  return childElements(parent).filter((child) =>
    tagNames.some((tag) => normalizeTagName(child) === tag.toLowerCase()),
  );
}

function readNodeText(node: Element | undefined): string {
  if (!node) return '';
  if (node.children.length === 1 && isCDATA(node.children[0])) {
    return DomUtils.textContent(node.children[0]).trim();
  }
  if (node.children.every((child) => isText(child) || isCDATA(child))) {
    return DomUtils.textContent(node).trim();
  }
  return DomUtils.textContent(node).trim();
}

function readRichElementContent(node: Element | undefined): string {
  if (!node) return '';
  const typeAttr = node.attribs?.type?.toLowerCase();
  if (typeAttr === 'xhtml') {
    const inner = DomUtils.getInnerHTML(node).trim();
    return inner;
  }
  if (node.children.some((child) => isCDATA(child))) {
    return DomUtils.textContent(node).trim();
  }
  if (node.children.some((child) => isTag(child))) {
    return DomUtils.getInnerHTML(node).trim();
  }
  const text = DomUtils.textContent(node).trim();
  if (typeAttr === 'text') {
    return plainTextToHtml(text);
  }
  return text;
}

export function parseFeedDate(
  value: string | number | undefined | null,
  fallback = Date.now(),
): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function defaultFaviconUrl(
  siteOrFeedUrl: string | undefined,
): string | undefined {
  if (!siteOrFeedUrl) return undefined;
  try {
    const url = new URL(siteOrFeedUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return `${url.origin}/favicon.ico`;
  } catch {
    return undefined;
  }
}

function isImageMimeType(type: string | undefined): boolean {
  return Boolean(type && /^image\//i.test(type.trim()));
}

function extractMediaThumbnail(
  element: Element,
  baseUrl?: string,
): string | undefined {
  for (const child of childElements(element)) {
    const name = normalizeTagName(child);
    if (name === 'media:thumbnail' || name === 'itunes:image') {
      const url = resolveSafeHttpUrl(
        child.attribs?.url || child.attribs?.href,
        baseUrl,
      );
      if (url) return url;
    }
    if (name === 'media:content') {
      const medium = child.attribs?.medium?.toLowerCase();
      const type = child.attribs?.type;
      if (medium === 'image' || isImageMimeType(type) || !type) {
        const url = resolveSafeHttpUrl(child.attribs?.url, baseUrl);
        if (url) return url;
      }
    }
    if (name === 'enclosure') {
      if (isImageMimeType(child.attribs?.type)) {
        const url = resolveSafeHttpUrl(child.attribs?.url, baseUrl);
        if (url) return url;
      }
    }
    if (name === 'link') {
      const rel = child.attribs?.rel?.toLowerCase();
      if (rel === 'enclosure' && isImageMimeType(child.attribs?.type)) {
        const url = resolveSafeHttpUrl(child.attribs?.href, baseUrl);
        if (url) return url;
      }
    }
  }
  return undefined;
}

function pickAtomLink(element: Element, baseUrl?: string): string | undefined {
  const links = findChildren(element, ['link']);
  const alternate = links.find(
    (link) =>
      (!link.attribs?.rel || link.attribs.rel.toLowerCase() === 'alternate') &&
      Boolean(link.attribs?.href),
  );
  const candidate =
    alternate ?? links.find((link) => Boolean(link.attribs?.href));
  return resolveSafeHttpUrl(candidate?.attribs?.href, baseUrl);
}

function buildParsedItem(params: {
  guid: string;
  title: string;
  link: string;
  author?: string;
  rawContent: string;
  rawSummary: string;
  explicitCover?: string;
  publishedAt: number;
  categories: string[];
  baseUrl?: string;
}): ParsedFeedItem {
  const contentSource = params.rawContent || params.rawSummary;
  const { html: contentHtml, firstImage } = sanitizeArticleHtml(
    contentSource,
    params.baseUrl,
  );
  const summarySource = params.rawSummary || contentHtml;
  const summary = extractPlainSummary(summarySource) || '点击阅读原文';
  return {
    guid: params.guid,
    title: params.title.trim() || '无标题',
    link: params.link,
    author: params.author?.trim() || undefined,
    summary,
    contentHtml: contentHtml || plainTextToHtml(summary),
    coverImage: params.explicitCover ?? firstImage,
    publishedAt: params.publishedAt,
    categories: params.categories.filter(Boolean),
  };
}

function parseJsonFeed(
  payload: Record<string, unknown>,
  feedUrl: string,
  now: number,
): ParsedFeedDocument {
  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : feedUrl;
  const siteUrl = resolveSafeHttpUrl(
    typeof payload.home_page_url === 'string'
      ? payload.home_page_url
      : undefined,
    feedUrl,
  );
  const description =
    typeof payload.description === 'string'
      ? payload.description.trim()
      : undefined;
  const iconUrl =
    resolveSafeHttpUrl(
      typeof payload.icon === 'string'
        ? payload.icon
        : typeof payload.favicon === 'string'
          ? payload.favicon
          : undefined,
      siteUrl ?? feedUrl,
    ) ?? defaultFaviconUrl(siteUrl ?? feedUrl);
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items: ParsedFeedItem[] = [];

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const item = rawItem as Record<string, unknown>;
    const link =
      resolveSafeHttpUrl(
        typeof item.url === 'string'
          ? item.url
          : typeof item.external_url === 'string'
            ? item.external_url
            : undefined,
        siteUrl ?? feedUrl,
      ) ??
      siteUrl ??
      feedUrl;
    const guid =
      typeof item.id === 'string' || typeof item.id === 'number'
        ? String(item.id).trim()
        : link;
    const rawHtml =
      typeof item.content_html === 'string'
        ? item.content_html
        : typeof item.content_text === 'string'
          ? plainTextToHtml(item.content_text)
          : '';
    const rawSummary = typeof item.summary === 'string' ? item.summary : '';
    const authors = Array.isArray(item.authors)
      ? item.authors
          .map((author) =>
            author &&
            typeof author === 'object' &&
            typeof (author as Record<string, unknown>).name === 'string'
              ? String((author as Record<string, unknown>).name).trim()
              : '',
          )
          .filter(Boolean)
      : [];
    const fallbackAuthor =
      item.author &&
      typeof item.author === 'object' &&
      typeof (item.author as Record<string, unknown>).name === 'string'
        ? String((item.author as Record<string, unknown>).name).trim()
        : undefined;
    const categories = Array.isArray(item.tags)
      ? item.tags.filter((tag): tag is string => typeof tag === 'string')
      : [];
    const attachments = Array.isArray(item.attachments) ? item.attachments : [];
    const attachmentCover = attachments
      .map((att) =>
        att &&
        typeof att === 'object' &&
        isImageMimeType(
          typeof (att as Record<string, unknown>).mime_type === 'string'
            ? String((att as Record<string, unknown>).mime_type)
            : undefined,
        )
          ? resolveSafeHttpUrl(
              typeof (att as Record<string, unknown>).url === 'string'
                ? String((att as Record<string, unknown>).url)
                : undefined,
              link,
            )
          : undefined,
      )
      .find(Boolean);
    const explicitCover =
      resolveSafeHttpUrl(
        typeof item.image === 'string'
          ? item.image
          : typeof item.banner_image === 'string'
            ? item.banner_image
            : undefined,
        link,
      ) ?? attachmentCover;

    items.push(
      buildParsedItem({
        guid: guid || `${title}-${items.length}`,
        title: typeof item.title === 'string' ? item.title : '',
        link,
        author: authors.join(', ') || fallbackAuthor,
        rawContent: rawHtml,
        rawSummary,
        explicitCover,
        publishedAt: parseFeedDate(
          (typeof item.date_published === 'string'
            ? item.date_published
            : typeof item.date_modified === 'string'
              ? item.date_modified
              : undefined) ?? null,
          now,
        ),
        categories,
        baseUrl: link,
      }),
    );
  }

  return {
    format: 'jsonfeed',
    title,
    siteUrl,
    description,
    iconUrl,
    items,
  };
}

function parseAtomFeed(
  feedElement: Element,
  feedUrl: string,
  now: number,
): ParsedFeedDocument {
  const title = readNodeText(findFirstChild(feedElement, ['title'])) || feedUrl;
  const siteUrl = pickAtomLink(feedElement, feedUrl);
  const description =
    readNodeText(findFirstChild(feedElement, ['subtitle'])) || undefined;
  const iconUrl =
    resolveSafeHttpUrl(
      readNodeText(findFirstChild(feedElement, ['icon', 'logo'])),
      siteUrl ?? feedUrl,
    ) ?? defaultFaviconUrl(siteUrl ?? feedUrl);

  const feedAuthor = readNodeText(
    findFirstChild(
      findFirstChild(feedElement, ['author']) ?? { children: [] },
      ['name'],
    ),
  );

  const items: ParsedFeedItem[] = findChildren(feedElement, ['entry']).map(
    (entry, index) => {
      const link =
        pickAtomLink(entry, siteUrl ?? feedUrl) ?? siteUrl ?? feedUrl;
      const guid =
        readNodeText(findFirstChild(entry, ['id'])) ||
        link ||
        `${feedUrl}#${index}`;
      const authorElement = findFirstChild(entry, ['author']);
      const author =
        (authorElement
          ? readNodeText(findFirstChild(authorElement, ['name'])) ||
            readNodeText(authorElement)
          : '') ||
        feedAuthor ||
        undefined;
      const rawContent = readRichElementContent(
        findFirstChild(entry, ['content', 'media:description']),
      );
      const rawSummary = readRichElementContent(
        findFirstChild(entry, ['summary']),
      );
      const publishedAt = parseFeedDate(
        readNodeText(
          findFirstChild(entry, ['published', 'updated', 'issued', 'created']),
        ),
        now - index * 1000,
      );
      const categories = findChildren(entry, ['category'])
        .map(
          (cat) => cat.attribs?.label || cat.attribs?.term || readNodeText(cat),
        )
        .filter(Boolean);
      const explicitCover = extractMediaThumbnail(entry, link);

      return buildParsedItem({
        guid,
        title: readNodeText(findFirstChild(entry, ['title'])),
        link,
        author,
        rawContent,
        rawSummary,
        explicitCover,
        publishedAt,
        categories,
        baseUrl: link,
      });
    },
  );

  return {
    format: 'atom',
    title,
    siteUrl,
    description,
    iconUrl,
    items,
  };
}

function parseRssChannel(
  channel: Element,
  itemElements: Element[],
  format: 'rss' | 'rdf',
  feedUrl: string,
  now: number,
): ParsedFeedDocument {
  const title = readNodeText(findFirstChild(channel, ['title'])) || feedUrl;
  const siteUrl = resolveSafeHttpUrl(
    readNodeText(findFirstChild(channel, ['link'])),
    feedUrl,
  );
  const description =
    readNodeText(findFirstChild(channel, ['description', 'subtitle'])) ||
    undefined;
  const imageNode = findFirstChild(channel, ['image']);
  const iconUrl =
    resolveSafeHttpUrl(
      imageNode
        ? readNodeText(findFirstChild(imageNode, ['url'])) ||
            imageNode.attribs?.href ||
            imageNode.attribs?.['rdf:resource']
        : undefined,
      siteUrl ?? feedUrl,
    ) ?? defaultFaviconUrl(siteUrl ?? feedUrl);

  const items: ParsedFeedItem[] = itemElements.map((itemElement, index) => {
    const link =
      resolveSafeHttpUrl(
        readNodeText(findFirstChild(itemElement, ['link'])),
        siteUrl ?? feedUrl,
      ) ??
      siteUrl ??
      feedUrl;
    const guid =
      readNodeText(findFirstChild(itemElement, ['guid', 'id'])) ||
      link ||
      `${feedUrl}#${index}`;
    const author =
      readNodeText(
        findFirstChild(itemElement, ['dc:creator', 'author', 'creator']),
      ) || undefined;
    const rawContent = readRichElementContent(
      findFirstChild(itemElement, ['content:encoded', 'content', 'encoded']),
    );
    const rawSummary = readRichElementContent(
      findFirstChild(itemElement, ['description', 'summary']),
    );
    const publishedAt = parseFeedDate(
      readNodeText(
        findFirstChild(itemElement, [
          'pubdate',
          'dc:date',
          'date',
          'published',
          'updated',
        ]),
      ),
      now - index * 1000,
    );
    const categories = findChildren(itemElement, ['category', 'dc:subject'])
      .map((cat) => readNodeText(cat) || cat.attribs?.term || '')
      .filter(Boolean);
    const explicitCover = extractMediaThumbnail(itemElement, link);

    return buildParsedItem({
      guid,
      title: readNodeText(findFirstChild(itemElement, ['title'])),
      link,
      author,
      rawContent,
      rawSummary,
      explicitCover,
      publishedAt,
      categories,
      baseUrl: link,
    });
  });

  return {
    format,
    title,
    siteUrl,
    description,
    iconUrl,
    items,
  };
}

export function parseFeedDocument(
  rawBody: string,
  feedUrl: string,
  now = Date.now(),
): ParsedFeedDocument {
  const trimmed = rawBody.trim();
  if (!trimmed) {
    throw new Error('订阅源返回内容为空');
  }

  if (trimmed.startsWith('{')) {
    let json: unknown;
    try {
      json = JSON.parse(trimmed);
    } catch {
      throw new Error('无法解析 JSON Feed 内容');
    }
    if (
      json &&
      typeof json === 'object' &&
      !Array.isArray(json) &&
      Array.isArray((json as Record<string, unknown>).items)
    ) {
      return parseJsonFeed(json as Record<string, unknown>, feedUrl, now);
    }
    throw new Error('JSON 内容不是有效的 JSON Feed');
  }

  const doc = parseDocument(trimmed, {
    xmlMode: true,
    decodeEntities: true,
  });
  const roots = childElements(doc);
  const feedEl =
    roots.find((el) => matchesTagName(el, 'feed')) ??
    roots
      .flatMap((el) => childElements(el))
      .find((el) => matchesTagName(el, 'feed'));
  if (feedEl && matchesTagName(feedEl, 'feed')) {
    return parseAtomFeed(feedEl, feedUrl, now);
  }

  const rdfRoot = roots.find((el) => normalizeTagName(el) === 'rdf:rdf');
  if (rdfRoot) {
    const channel = findFirstChild(rdfRoot, ['channel']);
    if (!channel) throw new Error('RDF 订阅源缺少 channel 节点');
    const items = findChildren(rdfRoot, ['item']);
    return parseRssChannel(channel, items, 'rdf', feedUrl, now);
  }

  const rssRoot = roots.find((el) => matchesTagName(el, 'rss'));
  const channel =
    (rssRoot ? findFirstChild(rssRoot, ['channel']) : undefined) ??
    roots.find((el) => matchesTagName(el, 'channel'));
  if (channel) {
    const items = findChildren(channel, ['item']);
    return parseRssChannel(channel, items, 'rss', feedUrl, now);
  }

  throw new Error(
    '未能识别的订阅源格式（仅支持 RSS / Atom / RDF / JSON Feed）',
  );
}

const FEED_MIME_TYPES = new Set([
  'application/rss+xml',
  'application/atom+xml',
  'application/feed+json',
  'application/json',
  'application/xml',
  'text/xml',
]);

export function discoverFeedUrlsFromHtml(
  html: string,
  pageUrl: string,
): Array<{ url: string; title?: string; type?: string }> {
  if (!html.trim()) return [];
  const doc = parseDocument(html);
  const discovered: Array<{ url: string; title?: string; type?: string }> = [];
  const seen = new Set<string>();

  function visit(nodes: ChildNode[]): void {
    for (const node of nodes) {
      if (!isTag(node)) continue;
      if (node.name.toLowerCase() === 'link') {
        const relTokens = (node.attribs?.rel ?? '')
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);
        const type = node.attribs?.type?.toLowerCase().split(';')[0].trim();
        const href = node.attribs?.href;
        if (
          relTokens.includes('alternate') &&
          type &&
          FEED_MIME_TYPES.has(type) &&
          href
        ) {
          const resolved = resolveSafeHttpUrl(href, pageUrl);
          if (resolved && !seen.has(resolved)) {
            seen.add(resolved);
            discovered.push({
              url: resolved,
              title: node.attribs?.title?.trim() || undefined,
              type,
            });
          }
        }
      }
      if (node.children?.length) visit(node.children);
    }
  }

  visit(doc.children);
  return discovered;
}
