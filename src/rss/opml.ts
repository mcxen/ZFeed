import { type ChildNode, isTag } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import type { OpmlOutlineEntry, RssFeed } from '@/types/rss';
import { normalizeFeedUrl, resolveSafeHttpUrl } from './parser';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function parseOpml(xml: string): OpmlOutlineEntry[] {
  const trimmed = xml.trim();
  if (!trimmed) return [];
  const document = parseDocument(trimmed, {
    xmlMode: true,
    decodeEntities: true,
  });

  const entries: OpmlOutlineEntry[] = [];
  const seenUrls = new Set<string>();

  function walk(nodes: ChildNode[], folderName?: string): void {
    for (const node of nodes) {
      if (!isTag(node)) continue;
      const tagName = node.name.toLowerCase();
      if (tagName === 'outline') {
        const rawXmlUrl = node.attribs?.xmlUrl || node.attribs?.xmlurl;
        const label = (node.attribs?.title || node.attribs?.text || '').trim();
        if (rawXmlUrl) {
          const normalized = normalizeFeedUrl(rawXmlUrl);
          if (normalized && !seenUrls.has(normalized)) {
            seenUrls.add(normalized);
            entries.push({
              url: normalized,
              siteUrl: resolveSafeHttpUrl(
                node.attribs?.htmlUrl || node.attribs?.htmlurl,
                normalized,
              ),
              title: label || normalized,
              folderName: folderName?.trim() || undefined,
            });
          }
        } else if (node.children?.length) {
          walk(node.children, label || folderName);
        }
        continue;
      }
      if (node.children?.length) {
        walk(node.children, folderName);
      }
    }
  }

  walk(document.children);
  return entries;
}

export function serializeOpml(
  feeds: readonly RssFeed[],
  documentTitle = '知新 (ZFeed) 订阅导出',
): string {
  const grouped = new Map<string, RssFeed[]>();
  const ungrouped: RssFeed[] = [];

  for (const feed of feeds) {
    const folder = feed.folderName?.trim();
    if (folder) {
      const list = grouped.get(folder);
      if (list) list.push(feed);
      else grouped.set(folder, [feed]);
    } else {
      ungrouped.push(feed);
    }
  }

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXml(documentTitle)}</title>`,
    `    <dateCreated>${new Date().toUTCString()}</dateCreated>`,
    '  </head>',
    '  <body>',
  ];

  const renderOutline = (feed: RssFeed, indent: string): string => {
    const title = escapeXml(feed.title || feed.url);
    const xmlUrl = escapeXml(feed.url);
    const htmlUrlAttr = feed.siteUrl
      ? ` htmlUrl="${escapeXml(feed.siteUrl)}"`
      : '';
    return `${indent}<outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}"${htmlUrlAttr} />`;
  };

  for (const [folder, folderFeeds] of grouped.entries()) {
    const escapedFolder = escapeXml(folder);
    lines.push(
      `    <outline text="${escapedFolder}" title="${escapedFolder}">`,
    );
    for (const feed of folderFeeds) {
      lines.push(renderOutline(feed, '      '));
    }
    lines.push('    </outline>');
  }

  for (const feed of ungrouped) {
    lines.push(renderOutline(feed, '    '));
  }

  lines.push('  </body>', '</opml>', '');
  return lines.join('\n');
}
