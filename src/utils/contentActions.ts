import { Share } from 'react-native';
import { resolveSafeHttpUrl } from '@/rss/parser';
import { showToast } from './toast';

export type ContentShareType = 'article' | 'feed';

export interface ContentShareData {
  id: string;
  title?: string;
  author?: string;
  feedTitle?: string;
  url?: string;
  isStarred?: boolean;
  isRead?: boolean;
}

function sanitizeInlineText(value: string | undefined): string {
  return value ? value.replace(/\s+/g, ' ').trim() : '';
}

function escapeMarkdownText(value: string): string {
  return value.replace(/([\\`*_{}[\]()#+\-.!>~|])/g, '\\$1');
}

export function resolveContentShareUrl(
  _type: ContentShareType,
  data: Pick<ContentShareData, 'id' | 'url'>,
): string {
  if (!data.id?.trim()) return '';
  return resolveSafeHttpUrl(data.url) ?? '';
}

export function buildContentShareText(
  type: ContentShareType,
  data: ContentShareData,
  format: 'plain' | 'markdown' = 'plain',
): string {
  const url = resolveContentShareUrl(type, data);
  const title = sanitizeInlineText(data.title);
  const feedTitle = sanitizeInlineText(data.feedTitle);
  const author = sanitizeInlineText(data.author);

  if (format === 'markdown') {
    const parts: string[] = [];
    if (title) {
      parts.push(`### ${escapeMarkdownText(title)}`);
    }
    const meta = [author, feedTitle]
      .filter(Boolean)
      .map((item) => `**${escapeMarkdownText(item)}**`)
      .join(' · ');
    if (meta) parts.push(meta);
    if (url) parts.push(url);
    return parts.join('\n\n');
  }

  const parts: string[] = [];
  if (title) parts.push(title);
  const meta = [author, feedTitle].filter(Boolean).join(' · ');
  if (meta) parts.push(meta);
  if (url) parts.push(url);
  return parts.join('\n\n');
}

export async function shareContent(
  type: ContentShareType,
  data: ContentShareData,
): Promise<boolean> {
  const url = resolveContentShareUrl(type, data);
  const message = buildContentShareText(type, data, 'plain');
  if (!message && !url) {
    showToast('当前内容缺少可分享的链接或文本');
    return false;
  }
  try {
    await Share.share({
      title: sanitizeInlineText(data.title) || undefined,
      message,
      url: url || undefined,
    });
    return true;
  } catch {
    showToast('调用系统分享失败');
    return false;
  }
}
