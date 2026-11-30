import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Image,
  type LayoutRectangle,
  View as RNView,
  StyleSheet,
} from 'react-native';
import { BouncyButton } from '@/components/BouncyButton';
import { ContentActionButton } from '@/components/ContentActionButton';
import {
  CustomContextMenu,
  type MenuOption,
} from '@/components/CustomContextMenu';
import { useContentCardSurface } from '@/components/contentCardSurface';
import { MoreActionsButton } from '@/components/MoreActionsButton';
import { ShareMenu } from '@/components/ShareMenu';
import { Text, useRuntimeThemeColors } from '@/components/Themed';
import { ZhihuContent } from '@/features/rich-content';
import { plainTextToHtml, resolveSafeHttpUrl } from '@/rss/parser';
import { useSettingsStore } from '@/store/useSettingsStore';
import type { RssArticle } from '@/types/rss';
import type { ContentShareData } from '@/utils/contentActions';
import { formatCompactTime } from '@/utils/date';
import { getCachedImageSource } from '@/utils/imageSource';
import { getSafeExternalUrl } from '@/utils/url';

export interface RssArticleCardProps {
  article: RssArticle;
  onPress?: (article: RssArticle) => void;
  onToggleStar?: (article: RssArticle) => void;
  onToggleRead?: (article: RssArticle) => void;
  compact?: boolean;
  showFeedBadge?: boolean;
  showActionRow?: boolean;
}

export const RssArticleCard = React.memo(
  ({
    article,
    onPress,
    onToggleStar,
    onToggleRead,
    compact = false,
    showFeedBadge = true,
    showActionRow = true,
  }: RssArticleCardProps) => {
    const router = useRouter();
    const colors = useRuntimeThemeColors();
    const borderRadius = useSettingsStore((state) => state.borderRadius);
    const manualImages =
      useSettingsStore((state) => state.imageLoadingMode) === 'manual';
    const performanceMode = useSettingsStore((state) => state.performanceMode);

    const cardSurfaceStyle = useContentCardSurface({
      radius: Math.max(8, borderRadius),
      gap: 8,
    });

    const cardRef = useRef<React.ComponentRef<typeof RNView>>(null);
    const [shareVisible, setShareVisible] = useState(false);
    const [contextVisible, setContextVisible] = useState(false);
    const [originLayout, setOriginLayout] = useState<LayoutRectangle | null>(
      null,
    );

    const shareData = useMemo<ContentShareData>(
      () => ({
        id: article.id,
        title: article.title,
        author: article.author,
        feedTitle: article.feedTitle,
        url: article.link,
        isStarred: article.isStarred,
        isRead: article.isRead,
      }),
      [article],
    );

    const safeCoverUrl = useMemo(
      () => (!manualImages ? resolveSafeHttpUrl(article.coverImage) : null),
      [article.coverImage, manualImages],
    );

    const handleOpen = useCallback(() => {
      if (onPress) {
        onPress(article);
        return;
      }
      router.push(`/article/${encodeURIComponent(article.id)}` as Href);
    }, [article, onPress, router]);

    const handleLongPress = () => {
      if (performanceMode) {
        setShareVisible(true);
        return;
      }
      if (cardRef.current?.measureInWindow) {
        cardRef.current.measureInWindow((x, y, width, height) => {
          setOriginLayout({ x, y, width, height });
          setContextVisible(true);
        });
      } else {
        setContextVisible(true);
      }
    };

    const contextOptions = useMemo<MenuOption[]>(() => {
      const opts: MenuOption[] = [
        {
          key: 'open',
          title: '阅读正文',
          icon: 'book-outline',
          onPress: handleOpen,
        },
      ];
      if (onToggleStar) {
        opts.push({
          key: 'star',
          title: article.isStarred ? '取消星标' : '星标收藏',
          icon: article.isStarred ? 'star' : 'star-outline',
          onPress: () => onToggleStar(article),
        });
      }
      if (onToggleRead) {
        opts.push({
          key: 'read',
          title: article.isRead ? '标为未读' : '标为已读',
          icon: article.isRead
            ? 'mail-unread-outline'
            : 'checkmark-done-outline',
          onPress: () => onToggleRead(article),
        });
      }
      if (getSafeExternalUrl(article.link)) {
        opts.push({
          key: 'more',
          title: '更多分享与导出',
          icon: 'share-outline',
          onPress: () => setShareVisible(true),
        });
      }
      return opts;
    }, [article, handleOpen, onToggleRead, onToggleStar]);

    const publishedTime = formatCompactTime(
      Math.floor(article.publishedAt / 1000),
    );

    return (
      <>
        <RNView ref={cardRef} collapsable={false}>
          <BouncyButton
            accessibilityRole="button"
            accessibilityLabel={article.title}
            onPress={handleOpen}
            onLongPress={handleLongPress}
            style={[styles.card, cardSurfaceStyle]}
          >
            {showFeedBadge && (
              <RNView style={styles.metaRow}>
                {!article.isRead && (
                  <RNView
                    style={[
                      styles.unreadDot,
                      { backgroundColor: colors.primary },
                    ]}
                  />
                )}
                <Text
                  type="secondary"
                  style={styles.feedName}
                  numberOfLines={1}
                >
                  {article.feedTitle || '未知订阅源'}
                </Text>
                {article.author &&
                article.author.trim() !== article.feedTitle.trim() ? (
                  <Text
                    type="tertiary"
                    style={styles.authorText}
                    numberOfLines={1}
                  >
                    · {article.author}
                  </Text>
                ) : null}
                <Text type="tertiary" style={styles.timeText}>
                  · {publishedTime}
                </Text>
              </RNView>
            )}

            <RNView style={styles.mainRow}>
              <RNView style={styles.textCol}>
                <Text
                  style={[
                    styles.title,
                    article.isRead && {
                      color: colors.textSecondary,
                      fontWeight: '500',
                    },
                  ]}
                  numberOfLines={2}
                >
                  {article.title}
                </Text>
                {Boolean(article.summary) && (
                  <Text
                    type="secondary"
                    style={styles.summary}
                    numberOfLines={compact ? 2 : 3}
                  >
                    {article.summary}
                  </Text>
                )}
              </RNView>

              {!compact && safeCoverUrl && (
                <Image
                  source={getCachedImageSource(safeCoverUrl)}
                  style={styles.thumbnail}
                  resizeMode="cover"
                />
              )}
            </RNView>

            {showActionRow && (
              <RNView style={styles.actionRow}>
                {onToggleStar && (
                  <ContentActionButton
                    accessibilityLabel={
                      article.isStarred ? '取消星标收藏' : '添加星标收藏'
                    }
                    onPress={() => onToggleStar(article)}
                    style={styles.actionChip}
                  >
                    <Ionicons
                      name={article.isStarred ? 'star' : 'star-outline'}
                      size={16}
                      color={
                        article.isStarred
                          ? colors.primary
                          : colors.textSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.actionLabel,
                        {
                          color: article.isStarred
                            ? colors.primary
                            : colors.textSecondary,
                        },
                      ]}
                    >
                      {article.isStarred ? '已星标' : '星标'}
                    </Text>
                  </ContentActionButton>
                )}

                {onToggleRead && (
                  <ContentActionButton
                    accessibilityLabel={
                      article.isRead ? '标记为未读' : '标记为已读'
                    }
                    onPress={() => onToggleRead(article)}
                    style={styles.actionChip}
                  >
                    <Ionicons
                      name={
                        article.isRead
                          ? 'checkmark-circle'
                          : 'checkmark-circle-outline'
                      }
                      size={16}
                      color={
                        article.isRead ? colors.textTertiary : colors.primary
                      }
                    />
                    <Text
                      style={[
                        styles.actionLabel,
                        {
                          color: article.isRead
                            ? colors.textTertiary
                            : colors.textSecondary,
                        },
                      ]}
                    >
                      {article.isRead ? '已读' : '标为已读'}
                    </Text>
                  </ContentActionButton>
                )}

                <RNView style={{ flex: 1 }} />

                <MoreActionsButton
                  accessibilityLabel="更多文章操作"
                  onPress={() => setShareVisible(true)}
                />
              </RNView>
            )}
          </BouncyButton>
        </RNView>

        <ShareMenu
          visible={shareVisible}
          onClose={() => setShareVisible(false)}
          type="article"
          data={shareData}
          onToggleStar={onToggleStar ? () => onToggleStar(article) : undefined}
          onToggleRead={onToggleRead ? () => onToggleRead(article) : undefined}
        />

        {!performanceMode && (
          <CustomContextMenu
            visible={contextVisible}
            onClose={() => setContextVisible(false)}
            originLayout={originLayout}
            contentIdentity={`article:${article.id}`}
            options={contextOptions}
            previewContent={
              <RNView style={styles.previewWrap}>
                <Text style={styles.previewTitle}>{article.title}</Text>
                <Text type="secondary" style={styles.previewMeta}>
                  {article.feedTitle} · {publishedTime}
                </Text>
                <ZhihuContent
                  objectId={article.id}
                  type="article"
                  content={
                    article.contentHtml ||
                    plainTextToHtml(article.summary || article.title)
                  }
                  selectable={false}
                  variant="default"
                />
              </RNView>
            }
          />
        )}
      </>
    );
  },
);

RssArticleCard.displayName = 'RssArticleCard';

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  feedName: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  authorText: {
    fontSize: 12,
    flexShrink: 1,
  },
  timeText: {
    fontSize: 12,
  },
  mainRow: {
    flexDirection: 'row',
    gap: 12,
  },
  textCol: {
    flex: 1,
    gap: 6,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 22,
  },
  summary: {
    fontSize: 13,
    lineHeight: 19,
  },
  thumbnail: {
    width: 84,
    height: 64,
    borderRadius: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 8,
  },
  actionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  previewWrap: {
    padding: 16,
    gap: 8,
  },
  previewTitle: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 24,
  },
  previewMeta: {
    fontSize: 12,
  },
});
