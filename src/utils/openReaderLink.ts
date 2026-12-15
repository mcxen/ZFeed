import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform } from 'react-native';
import { showToast } from '@/utils/toast';
import { getSafeExternalUrl } from '@/utils/url';

let inlineBrowserOpen = false;

export function supportsInlineReaderBrowser(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

export async function openReaderLink(
  raw: string | null | undefined,
  mode: 'reader' | 'external' = 'reader',
): Promise<void> {
  const url = getSafeExternalUrl(raw);
  if (!url) {
    showToast('缺少可用的原文链接');
    return;
  }

  const inline = mode === 'reader' && supportsInlineReaderBrowser();
  if (inline && inlineBrowserOpen) return;
  if (inline) inlineBrowserOpen = true;
  try {
    if (inline) {
      await WebBrowser.openBrowserAsync(url);
    } else {
      await Linking.openURL(url);
    }
  } catch {
    showToast(
      inline
        ? '无法打开原文，可从更多操作中选择系统浏览器'
        : '无法在系统浏览器中打开原文',
    );
  } finally {
    if (inline) inlineBrowserOpen = false;
  }
}
