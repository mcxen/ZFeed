import type { Href } from 'expo-router';
import type { ExportContentType, ExportTarget } from './types';

export const EXPORT_CONTENT_LABELS: Record<ExportContentType, string> = {
  article: '文章',
  answer: '回答',
  question: '问题',
  pin: '想法',
  daily: '日报',
};

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseExportTarget(
  rawType: string | string[] | undefined,
  rawId: string | string[] | undefined,
  sessionVersion: number,
): ExportTarget | null {
  const type = firstParam(rawType)?.trim();
  const id = firstParam(rawId)?.trim();
  if (
    !type ||
    !id ||
    id.length > 256 ||
    !Object.hasOwn(EXPORT_CONTENT_LABELS, type) ||
    !Number.isFinite(sessionVersion)
  ) {
    return null;
  }
  return { type: type as ExportContentType, id, sessionVersion };
}

export function contentExportHref(target: ExportTarget): Href {
  const query = new URLSearchParams({
    type: target.type,
    id: target.id,
    session: String(target.sessionVersion),
  });
  return `/export-content?${query.toString()}` as Href;
}
