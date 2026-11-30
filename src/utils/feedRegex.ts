import { RE2JS } from 're2js';
import { extractPlainSummary } from '@/rss/parser';
import type { RssArticle } from '@/types/rss';

export const FEED_REGEX_LIMITS = {
  patterns: 30,
  patternLength: 200,
  textLength: 4000,
} as const;

export interface CompiledFeedRegex {
  pattern: string;
  regex: RE2JS;
}

export function normalizeFeedRegexPatterns(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of value) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.length > FEED_REGEX_LIMITS.patternLength) continue;
    if (seen.has(trimmed)) continue;
    try {
      RE2JS.compile(trimmed, RE2JS.DOTALL);
    } catch {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= FEED_REGEX_LIMITS.patterns) break;
  }
  return result;
}

export function parseFeedRegexInput(input: string): {
  patterns: string[];
  invalidLines: number[];
} {
  const lines = input.split(/\r?\n/);
  const patterns: string[] = [];
  const invalidLines: number[] = [];
  const seen = new Set<string>();

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) return;
    if (trimmed.length > FEED_REGEX_LIMITS.patternLength) {
      invalidLines.push(index + 1);
      return;
    }
    if (patterns.length >= FEED_REGEX_LIMITS.patterns && !seen.has(trimmed)) {
      invalidLines.push(index + 1);
      return;
    }
    try {
      RE2JS.compile(trimmed, RE2JS.DOTALL);
    } catch {
      invalidLines.push(index + 1);
      return;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      patterns.push(trimmed);
    }
  });

  return { patterns, invalidLines };
}

export function compileFeedRegexes(patterns: string[]): CompiledFeedRegex[] {
  const compiled: CompiledFeedRegex[] = [];
  for (const pattern of normalizeFeedRegexPatterns(patterns)) {
    try {
      compiled.push({
        pattern,
        regex: RE2JS.compile(pattern, RE2JS.DOTALL),
      });
    } catch {
      // Ignore invalid rule defensively
    }
  }
  return compiled;
}

export function getArticleFilterPlainText(
  article: Pick<
    RssArticle,
    'title' | 'summary' | 'contentHtml' | 'feedTitle' | 'author'
  >,
): string {
  const body = extractPlainSummary(
    article.contentHtml || article.summary || '',
    FEED_REGEX_LIMITS.textLength,
  );
  return `${article.title || ''}\n${article.feedTitle || ''}\n${article.author || ''}\n${body}`.trim();
}

export function matchesFeedRegex(
  article: Pick<
    RssArticle,
    'title' | 'summary' | 'contentHtml' | 'feedTitle' | 'author'
  >,
  compiled: CompiledFeedRegex[],
): string | null {
  if (compiled.length === 0) return null;
  const plainText = getArticleFilterPlainText(article);
  if (!plainText) return null;
  const sample =
    plainText.length > FEED_REGEX_LIMITS.textLength
      ? plainText.slice(0, FEED_REGEX_LIMITS.textLength)
      : plainText;
  for (const entry of compiled) {
    if (entry.regex.matcher(sample).find()) {
      return entry.pattern;
    }
  }
  return null;
}
