import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import type { ActionSheetOption } from '@/components/overlays/ActionSheet';
import { contentExportHref } from '@/features/content-export/entry';
import { useSourceStore } from '@/store/useSourceStore';
import { copyToClipboard } from '@/utils/clipboard';
import {
  buildContentShareText,
  type ContentShareData,
  type ContentShareType,
  resolveContentShareUrl,
  shareContent,
} from '@/utils/contentActions';
import {
  openReaderLink,
  supportsInlineReaderBrowser,
} from '@/utils/openReaderLink';
import { showToast } from '@/utils/toast';
import { getSafeExternalUrl } from '@/utils/url';

interface UseContentActionsOptions {
  type: ContentShareType;
  data: ContentShareData;
  actionContextKey?: string;
  onToggleStar?: () => void;
  onToggleRead?: () => void;
}

export function useContentActions({
  type,
  data,
  actionContextKey,
  onToggleStar,
  onToggleRead,
}: UseContentActionsOptions) {
  const router = useRouter();
  const sessionVersion = useSourceStore((state) => state.sessionVersion);

  const shareUrl = useMemo(
    () => resolveContentShareUrl(type, data),
    [data, type],
  );
  const externalUrl = useMemo(() => getSafeExternalUrl(shareUrl), [shareUrl]);

  const openOriginalLink = useCallback(
    () => openReaderLink(externalUrl),
    [externalUrl],
  );

  const actions = useMemo<ActionSheetOption[]>(() => {
    const list: ActionSheetOption[] = [];

    if (onToggleStar) {
      list.push({
        key: 'toggle-star',
        icon: data.isStarred ? 'star' : 'star-outline',
        label: data.isStarred ? '取消星标收藏' : '添加星标收藏',
        onPress: onToggleStar,
      });
    }

    if (onToggleRead) {
      list.push({
        key: 'toggle-read',
        icon: data.isRead ? 'mail-unread-outline' : 'checkmark-done-outline',
        label: data.isRead ? '标记为未读' : '标记为已读',
        onPress: onToggleRead,
      });
    }

    if (type === 'article' && data.id) {
      list.push({
        key: 'export-content',
        icon: 'download-outline',
        label: '导出文章（Markdown / HTML / PDF / 长图）',
        onPress: () => {
          router.push(
            contentExportHref({
              type: 'article',
              id: data.id,
              sessionVersion,
            }),
          );
        },
      });
    }

    if (externalUrl) {
      if (supportsInlineReaderBrowser()) {
        list.push({
          key: 'open-in-reader',
          icon: 'globe-outline',
          label: '在应用内打开原文',
          onPress: openOriginalLink,
        });
      }
      list.push({
        key: 'open-external',
        icon: 'open-outline',
        label: '在系统浏览器打开原文',
        onPress: () => openReaderLink(externalUrl, 'external'),
      });
    }

    list.push({
      key: 'system-share',
      icon: 'share-outline',
      label: '系统分享',
      onPress: () => {
        void shareContent(type, data);
      },
    });

    if (shareUrl) {
      list.push({
        key: 'copy-link',
        icon: 'link-outline',
        label: '复制链接',
        onPress: async () => {
          if (await copyToClipboard(shareUrl)) {
            showToast('链接已复制');
          }
        },
      });
    }

    list.push(
      {
        key: 'copy-plain',
        icon: 'copy-outline',
        label: '复制标题与链接',
        onPress: async () => {
          const text = buildContentShareText(type, data, 'plain');
          if (text && (await copyToClipboard(text))) {
            showToast('已复制文章信息');
          }
        },
      },
      {
        key: 'copy-markdown',
        icon: 'code-slash-outline',
        label: '复制 Markdown 引用',
        onPress: async () => {
          const text = buildContentShareText(type, data, 'markdown');
          if (text && (await copyToClipboard(text))) {
            showToast('Markdown 引用已复制');
          }
        },
      },
    );

    return list;
  }, [
    data,
    externalUrl,
    onToggleRead,
    onToggleStar,
    openOriginalLink,
    router,
    sessionVersion,
    shareUrl,
    type,
  ]);

  return {
    actions,
    actionContextKey: actionContextKey ?? `${type}:${data.id}`,
    shareUrl,
    openOriginalLink,
  };
}
