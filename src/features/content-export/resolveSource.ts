import { normalizeZhihuDocument } from '@/features/rich-content';
import { plainTextToHtml, resolveSafeHttpUrl } from '@/rss/parser';
import { rssRepository } from '@/storage/rssRepository';
import {
  getActiveSourceAccount,
  getSourceSessionVersion,
} from '@/store/useSourceStore';
import { formatDateTime } from '@/utils/date';
import { ContentExportError } from './errors';
import type { ExportSource, ExportTarget, ExportTaskContext } from './types';

function assertCurrent(target: ExportTarget, context: ExportTaskContext): void {
  context.assertActive();
  if (getSourceSessionVersion() !== target.sessionVersion) {
    throw new ContentExportError('数据源已切换，请返回文章页重新导出');
  }
}

export async function resolveExportSource(
  target: ExportTarget,
  context: ExportTaskContext,
): Promise<ExportSource> {
  assertCurrent(target, context);
  context.onProgress?.({ phase: 'source' });

  const account = getActiveSourceAccount();
  const article = await rssRepository.getArticleById(account.id, target.id);
  assertCurrent(target, context);

  if (!article) {
    throw new ContentExportError(
      '找不到这篇文章，可能已被清理或所属订阅已移除',
    );
  }

  const rawHtml =
    article.contentHtml.trim() ||
    plainTextToHtml(article.summary.trim() || article.title);
  const { document } = normalizeZhihuDocument(rawHtml, {
    documentId: `article:${article.id}`,
  });
  const warnings: string[] = [];
  if (!article.contentHtml.trim()) {
    warnings.push('原订阅仅提供摘要，导出内容为摘要文本');
  }

  const authorParts = [
    (article.author ?? '').trim(),
    article.feedTitle.trim(),
  ].filter(Boolean);
  const author = Array.from(new Set(authorParts)).join(' · ') || undefined;
  const sourceUrl = resolveSafeHttpUrl(article.link) ?? '';

  return {
    target,
    title: article.title.trim() || '未命名文章',
    author,
    publishedAt: formatDateTime(Math.floor(article.publishedAt / 1000)),
    sourceUrl,
    document,
    completeness: article.contentHtml.trim() ? 'complete' : 'partial',
    warnings,
  };
}
