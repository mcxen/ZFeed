import {
  isExpoInternalUrl,
  parseAppUrl,
  parseRichContentDevelopmentUrl,
} from '@/utils/url';

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}) {
  if (isExpoInternalUrl(path)) return path;
  if (__DEV__) {
    const devPath = parseRichContentDevelopmentUrl(path);
    if (devPath) return devPath;
  }
  return parseAppUrl(path) ?? '/';
}
