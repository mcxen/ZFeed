import CookieManager from '@preeternal/react-native-cookie-manager';
import { Platform } from 'react-native';
import { DEFAULT_INOREADER_BASE_URL } from './inoreaderCookieClient';

const WEBKIT_OPTIONS = { iosCookieStore: 'webKit' as const };

function cookieStoreOptions() {
  return Platform.OS === 'ios' ? WEBKIT_OPTIONS : undefined;
}

export function isInoreaderLoggedInUrl(
  url: string | null | undefined,
): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (!host.endsWith('inoreader.com')) return false;
    const path = parsed.pathname.toLowerCase();
    if (path.startsWith('/login') || path.startsWith('/signup')) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * 从 WebView 对应的 Cookie 存储读取 Inoreader Cookie 头。
 * iOS 使用 WKWebView 存储（webKit）。
 */
export async function readInoreaderCookieHeader(
  baseUrl = DEFAULT_INOREADER_BASE_URL,
): Promise<string | null> {
  const root = baseUrl.replace(/\/+$/, '') || DEFAULT_INOREADER_BASE_URL;
  const options = cookieStoreOptions();
  const header = (await CookieManager.getCookieHeader(root, options)).trim();
  if (header && /(?:^|;\s*)al=/i.test(header)) {
    return header;
  }

  const cookies = await CookieManager.get(root, options);
  const parts: string[] = [];
  for (const name of ['al', 'ssid', 'bsid']) {
    const value = cookies[name]?.value?.trim();
    if (value) parts.push(`${name}=${value}`);
  }
  if (parts.length === 0 || !parts.some((part) => part.startsWith('al='))) {
    return null;
  }
  return parts.join('; ');
}

export async function clearInoreaderWebCookies(
  baseUrl = DEFAULT_INOREADER_BASE_URL,
): Promise<void> {
  const root = baseUrl.replace(/\/+$/, '') || DEFAULT_INOREADER_BASE_URL;
  const options = cookieStoreOptions();
  for (const name of ['al', 'ssid', 'bsid']) {
    await CookieManager.clearByName(root, name, options).catch(() => undefined);
  }
  if (Platform.OS === 'android') {
    await CookieManager.flush().catch(() => undefined);
  }
}
