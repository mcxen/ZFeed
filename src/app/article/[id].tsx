import Ionicons from '@expo/vector-icons/Ionicons';
import {
  type Href,
  Stack,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, View as RNView, StyleSheet } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import {
  CONTENT_ACTION_BAR_HEIGHT,
  ContentActionBar,
} from '@/components/ContentActionBar';
import { ContentActionButton } from '@/components/ContentActionButton';
import {
  DetailNavigationHeader,
  useDetailNavigationHeight,
} from '@/components/DetailNavigationHeader';
import { MoreActionsButton } from '@/components/MoreActionsButton';
import { ReadingScrollIndicator } from '@/components/ReadingScrollIndicator';
import { ReadingScrollViewport } from '@/components/ReadingScrollViewport';
import { ShareMenu } from '@/components/ShareMenu';
import { Text, useRuntimeThemeColors } from '@/components/Themed';
import { contentExportHref } from '@/features/content-export/entry';
import { ZhihuContent } from '@/features/rich-content';
import { useDoubleTapAction } from '@/hooks/useDoubleTapAction';
import { useReadingProgress } from '@/hooks/useReadingProgress';
import { plainTextToHtml, resolveSafeHttpUrl } from '@/rss/parser';
import { toggleArticleReadState, toggleArticleStarState } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';
import type { ContentShareData } from '@/utils/contentActions';
import { formatDateTime } from '@/utils/date';
import { showToast } from '@/utils/toast';

export default function ArticleDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const articleId = decodeURIComponent(
    Array.isArray(params.id) ? params.id[0] || '' : params.id || '',
  );
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const colors = useRuntimeThemeColors();
  const navHeight = useDetailNavigationHeight();

  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const sessionVersion = useSourceStore((state) => state.sessionVersion);
  const autoMarkReadOnOpen = useSettingsStore(
    (state) => state.autoMarkReadOnOpen,
  );
  const enableBrowseHistory = useSettingsStore(
    (state) => state.enableBrowseHistory,
  );

  const [article, setArticle] = useState<RssArticle | null>(null);
  const [loading, setLoading] = useState(true);
  const [shareVisible, setShareVisible] = useState(false);
  const [collapsedHeader, setCollapsedHeader] = useState(false);

  const scrollRef =
    useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const viewportRef = useRef<React.ComponentRef<typeof RNView>>(null);
  const scrollY = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const edgePull = useSharedValue(0);
  const headerProgress = useSharedValue(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void rssRepository
      .getArticleById(activeAccountId, articleId)
      .then(async (found) => {
        if (!active) return;
        setArticle(found);
        setLoading(false);
        if (found) {
          if (autoMarkReadOnOpen && !found.isRead) {
            const nextRead = await toggleArticleReadState(found, true);
            if (active) setArticle({ ...found, isRead: nextRead });
          }
          if (enableBrowseHistory) {
            await rssRepository.recordArticleRead(
              activeAccountId,
              found.id,
              true,
            );
          }
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeAccountId, articleId, autoMarkReadOnOpen, enableBrowseHistory]);

  const handleToggleStar = useCallback(async () => {
    if (!article) return;
    const nextStar = await toggleArticleStarState(article);
    setArticle((prev) => (prev ? { ...prev, isStarred: nextStar } : null));
    showToast(nextStar ? '已星标收藏' : '已取消星标');
  }, [article]);

  const handleToggleRead = useCallback(async () => {
    if (!article) return;
    const nextRead = await toggleArticleReadState(article);
    setArticle((prev) => (prev ? { ...prev, isRead: nextRead } : null));
    showToast(nextRead ? '已标为已读' : '已标为未读');
  }, [article]);

  const { doubleTapGesture, isDoubleTapEnabled } = useDoubleTapAction({
    enabled: Boolean(article),
    onStar: handleToggleStar,
    onRead: handleToggleRead,
  });

  const {
    onScroll: onProgressScroll,
    onContentSizeChange: onProgressContentSizeChange,
    onLayout: onProgressLayout,
  } = useReadingProgress({
    contentKey: article ? `rss:${activeAccountId}:${article.id}` : '',
    enabled: Boolean(article),
    ready: Boolean(article),
    scrollRef: scrollRef as unknown as React.RefObject<{
      scrollTo: (options: { y: number; animated: boolean }) => void;
    }>,
  });

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;
      scrollY.value = y;
      headerProgress.value = Math.min(1, Math.max(0, (y - 36) / 60));
      runOnJS(setCollapsedHeader)(y > 56);
      runOnJS(onProgressScroll)(y);
    },
  });

  const shareData = useMemo<ContentShareData>(
    () => ({
      id: article?.id || articleId,
      title: article?.title,
      author: article?.author,
      feedTitle: article?.feedTitle,
      url: article?.link,
      isStarred: article?.isStarred,
      isRead: article?.isRead,
    }),
    [article, articleId],
  );

  const safeExternalUrl = useMemo(
    () => resolveSafeHttpUrl(article?.link),
    [article?.link],
  );

  const bodyHtml = useMemo(() => {
    if (!article) return '';
    return (
      article.contentHtml.trim() ||
      plainTextToHtml(article.summary.trim() || article.title)
    );
  }, [article]);

  if (loading) {
    return (
      <RNView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Text type="secondary">正在加载文章…</Text>
      </RNView>
    );
  }

  if (!article) {
    return (
      <RNView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Stack.Screen
          options={{
            headerShown: true,
            title: '文章不存在',
            headerShadowVisible: false,
          }}
        />
        <Ionicons
          name="document-text-outline"
          size={42}
          color={colors.textSecondary}
        />
        <Text style={styles.emptyTitle}>找不到这篇文章</Text>
        <Text type="secondary" style={styles.emptySub}>
          文章可能已被清理或所属订阅源已移除。
        </Text>
        <BouncyButton
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: colors.primary }]}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>
            返回上一页
          </Text>
        </BouncyButton>
      </RNView>
    );
  }

  return (
    <RNView style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <DetailNavigationHeader
        title={article.title}
        collapsed={collapsedHeader}
        progress={headerProgress}
        onBack={() => router.back()}
        onTitlePress={() =>
          scrollRef.current?.scrollTo({ y: 0, animated: true })
        }
        onMore={() => setShareVisible(true)}
        moreAlwaysVisible
        floatingActions
      />

      <ReadingScrollViewport
        ref={viewportRef}
        doubleTap={doubleTapGesture}
        focused={focused}
        scrollY={scrollY}
        viewportHeight={viewportHeight}
        contentHeight={contentHeight}
        edgePull={edgePull}
      >
        <GestureDetector gesture={doubleTapGesture}>
          <Animated.ScrollView
            ref={scrollRef}
            scrollEventThrottle={16}
            onScroll={scrollHandler}
            onLayout={(event) => {
              viewportHeight.value = event.nativeEvent.layout.height;
              onProgressLayout(event);
            }}
            onContentSizeChange={(width, height) => {
              contentHeight.value = height;
              onProgressContentSizeChange(width, height);
            }}
            contentContainerStyle={{
              paddingTop: insets.top + navHeight + 8,
              paddingBottom: insets.bottom + CONTENT_ACTION_BAR_HEIGHT + 44,
              paddingHorizontal: 16,
            }}
          >
            <BouncyButton
              onPress={() =>
                router.push(
                  `/feed/${encodeURIComponent(article.feedId)}` as Href,
                )
              }
              style={styles.feedPillWrap}
            >
              <RNView
                style={[
                  styles.feedPill,
                  { backgroundColor: `${colors.primary}16` },
                ]}
              >
                <Ionicons name="logo-rss" size={13} color={colors.primary} />
                <Text style={[styles.feedPillText, { color: colors.primary }]}>
                  {article.feedTitle}
                </Text>
              </RNView>
            </BouncyButton>

            <Text style={styles.articleTitle}>{article.title}</Text>

            <RNView style={styles.articleMeta}>
              {article.author ? (
                <Text type="secondary" style={styles.metaText}>
                  {article.author} ·{' '}
                </Text>
              ) : null}
              <Text type="secondary" style={styles.metaText}>
                {formatDateTime(Math.floor(article.publishedAt / 1000))}
              </Text>
            </RNView>

            <RNView
              style={[styles.divider, { backgroundColor: colors.divider }]}
            />

            <ZhihuContent
              objectId={article.id}
              type="article"
              content={bodyHtml}
              selectable
              suppressDoubleTapSelection={isDoubleTapEnabled}
            />
          </Animated.ScrollView>
        </GestureDetector>
      </ReadingScrollViewport>

      <ReadingScrollIndicator
        scrollY={scrollY}
        contentHeight={contentHeight}
        viewportHeight={viewportHeight}
        edgePull={edgePull}
        top={insets.top + navHeight + 6}
        bottom={insets.bottom + CONTENT_ACTION_BAR_HEIGHT + 24}
      />

      <ContentActionBar
        bottomInset={insets.bottom}
        variant="islands"
        leading={
          <RNView style={styles.barGroup}>
            <ContentActionButton
              accessibilityLabel={
                article.isStarred ? '取消星标收藏' : '添加星标收藏'
              }
              onPress={() => void handleToggleStar()}
              style={styles.barButton}
            >
              <Ionicons
                name={article.isStarred ? 'star' : 'star-outline'}
                size={18}
                color={article.isStarred ? colors.primary : colors.text}
              />
              <Text
                style={[
                  styles.barText,
                  { color: article.isStarred ? colors.primary : colors.text },
                ]}
              >
                {article.isStarred ? '已星标' : '星标'}
              </Text>
            </ContentActionButton>

            <ContentActionButton
              accessibilityLabel={article.isRead ? '标为未读' : '标为已读'}
              onPress={() => void handleToggleRead()}
              style={styles.barButton}
            >
              <Ionicons
                name={
                  article.isRead
                    ? 'mail-unread-outline'
                    : 'checkmark-done-outline'
                }
                size={18}
                color={colors.text}
              />
              <Text style={[styles.barText, { color: colors.text }]}>
                {article.isRead ? '标为未读' : '已读'}
              </Text>
            </ContentActionButton>

            {safeExternalUrl && (
              <ContentActionButton
                accessibilityLabel="在浏览器中打开原文"
                onPress={() => void Linking.openURL(safeExternalUrl)}
                style={styles.barButton}
              >
                <Ionicons name="open-outline" size={18} color={colors.text} />
              </ContentActionButton>
            )}
          </RNView>
        }
        trailing={
          <RNView style={styles.barGroup}>
            <ContentActionButton
              accessibilityLabel="导出文章"
              onPress={() =>
                router.push(
                  contentExportHref({
                    type: 'article',
                    id: article.id,
                    sessionVersion,
                  }),
                )
              }
              style={styles.barButton}
            >
              <Ionicons name="download-outline" size={18} color={colors.text} />
            </ContentActionButton>
            <MoreActionsButton
              accessibilityLabel="更多文章操作"
              onPress={() => setShareVisible(true)}
            />
          </RNView>
        }
      />

      <ShareMenu
        visible={shareVisible}
        onClose={() => setShareVisible(false)}
        type="article"
        data={shareData}
        onToggleStar={() => void handleToggleStar()}
        onToggleRead={() => void handleToggleRead()}
      />
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptySub: { fontSize: 13, textAlign: 'center' },
  backBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  feedPillWrap: { alignSelf: 'flex-start', marginBottom: 10 },
  feedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  feedPillText: { fontSize: 12, fontWeight: '600' },
  articleTitle: {
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 30,
    marginBottom: 10,
  },
  articleMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 14,
  },
  metaText: { fontSize: 13 },
  divider: { height: StyleSheet.hairlineWidth, marginBottom: 16 },
  barGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  barButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
  },
  barText: { fontSize: 13, fontWeight: '600' },
});
