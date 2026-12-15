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
import { View as RNView, StyleSheet } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import PagerView, {
  type PagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';
import Animated, {
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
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
import { ReadingProgressNotice } from '@/components/ReadingProgressNotice';
import { ReadingScrollIndicator } from '@/components/ReadingScrollIndicator';
import { ReadingScrollViewport } from '@/components/ReadingScrollViewport';
import { ShareMenu } from '@/components/ShareMenu';
import { Text, useRuntimeThemeColors } from '@/components/Themed';
import { contentExportHref } from '@/features/content-export/entry';
import { ZhihuContent } from '@/features/rich-content';
import { useDoubleTapAction } from '@/hooks/useDoubleTapAction';
import { useReadingContentMeasurement } from '@/hooks/useReadingContentMeasurement';
import { useReadingProgress } from '@/hooks/useReadingProgress';
import {
  computeVolumeScrollOffset,
  useVolumeKeyScroll,
} from '@/hooks/useVolumeKeyScroll';
import { plainTextToHtml } from '@/rss/parser';
import { toggleArticleReadState, toggleArticleStarState } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useReadingQueueStore } from '@/store/useReadingQueueStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';
import type { ContentShareData } from '@/utils/contentActions';
import { formatDateTime } from '@/utils/date';
import {
  openReaderLink,
  supportsInlineReaderBrowser,
} from '@/utils/openReaderLink';
import { getSafeExternalUrl } from '@/utils/url';

function decodeReaderId(id: string): string {
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

function ArticleReaderPage({
  articleId,
  active,
  focused,
  initialArticle,
}: {
  articleId: string;
  active: boolean;
  focused: boolean;
  initialArticle?: RssArticle;
}) {
  const router = useRouter();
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
  const eInkMode = useSettingsStore((state) => state.eInkMode);

  const [article, setArticle] = useState<RssArticle | null>(
    initialArticle ?? null,
  );
  const [loading, setLoading] = useState(!initialArticle);
  const [articleValidated, setArticleValidated] = useState(false);
  const [contentLayoutReady, setContentLayoutReady] = useState(false);
  const [shareVisible, setShareVisible] = useState(false);
  const [collapsedHeader, setCollapsedHeader] = useState(false);
  /** 下滚时底栏收拢到左侧，只保留主操作岛。 */
  const [chromeCompact, setChromeCompact] = useState(false);

  const scrollRef =
    useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  const scrollContentRef = useRef<React.ComponentRef<typeof RNView>>(null);
  const viewportRef = useRef<React.ComponentRef<typeof RNView>>(null);
  const lastScrollYRef = useRef(0);
  const scrollY = useSharedValue(0);
  const viewportHeight = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const edgePull = useSharedValue(0);
  const headerProgress = useSharedValue(0);
  const headerHideProgress = useSharedValue(0);
  const markedReadRef = useRef(false);
  const articleChangedRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void rssRepository
      .getArticleById(activeAccountId, articleId)
      .then((found) => {
        if (!alive) return;
        setArticle((previous) =>
          found && previous && articleChangedRef.current
            ? {
                ...found,
                isRead: previous.isRead,
                isStarred: previous.isStarred,
              }
            : found,
        );
        setLoading(false);
        setArticleValidated(Boolean(found));
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeAccountId, articleId]);

  useEffect(() => {
    if (!active || !article || markedReadRef.current) return;
    // Keep read/history writes behind validation for a list snapshot.
    if (!articleValidated) return;
    markedReadRef.current = true;
    void (async () => {
      if (autoMarkReadOnOpen && !article.isRead) {
        articleChangedRef.current = true;
        const nextRead = await toggleArticleReadState(article, true);
        setArticle((prev) => (prev ? { ...prev, isRead: nextRead } : null));
      }
      if (enableBrowseHistory) {
        await rssRepository.recordArticleRead(
          activeAccountId,
          article.id,
          true,
        );
      }
    })();
  }, [
    active,
    activeAccountId,
    article,
    articleValidated,
    autoMarkReadOnOpen,
    enableBrowseHistory,
  ]);

  const handleToggleStar = useCallback(async () => {
    if (!article) return;
    articleChangedRef.current = true;
    const nextStar = await toggleArticleStarState(article);
    setArticle((prev) => (prev ? { ...prev, isStarred: nextStar } : null));
  }, [article]);

  const handleToggleRead = useCallback(async () => {
    if (!article) return;
    articleChangedRef.current = true;
    const nextRead = await toggleArticleReadState(article);
    setArticle((prev) => (prev ? { ...prev, isRead: nextRead } : null));
  }, [article]);

  const { doubleTapGesture, isDoubleTapEnabled } = useDoubleTapAction({
    enabled: Boolean(article) && active,
    onStar: handleToggleStar,
    onRead: handleToggleRead,
  });

  const updateChromeFromScroll = useCallback((y: number) => {
    const previous = lastScrollYRef.current;
    lastScrollYRef.current = y;
    const delta = y - previous;
    // 顶部保持完整操作区；下滚收拢，上滚展开。
    if (y < 48) {
      setCollapsedHeader(false);
      setChromeCompact(false);
      return;
    }
    setCollapsedHeader(y > 72);
    if (delta > 4) setChromeCompact(true);
    else if (delta < -4) setChromeCompact(false);
  }, []);

  const bodyHtml = useMemo(() => {
    if (!article) return '';
    return (
      article.contentHtml.trim() ||
      plainTextToHtml(article.summary.trim() || article.title)
    );
  }, [article]);

  const loadedArticleId = article?.id;
  const layoutSource = useMemo(
    () => (loadedArticleId ? { id: loadedArticleId, bodyHtml } : undefined),
    [loadedArticleId, bodyHtml],
  );
  const progressEnabled = Boolean(article) && active;
  const progressReady = progressEnabled && contentLayoutReady;

  const handleProgrammaticScroll = useCallback(
    (offset: number) => {
      lastScrollYRef.current = offset;
      scrollY.value = offset;
      headerProgress.value = Math.min(1, Math.max(0, (offset - 64) / 96));
      setCollapsedHeader(offset > 72);
      setChromeCompact(false);
    },
    [headerProgress, scrollY],
  );

  useEffect(() => {
    const target = chromeCompact ? 1 : 0;
    headerHideProgress.value = eInkMode
      ? target
      : withTiming(target, { duration: 200 });
  }, [chromeCompact, eInkMode, headerHideProgress]);

  const headerWrapStyle = useAnimatedStyle(
    () => ({
      opacity: 1 - headerHideProgress.value,
      transform: [
        { translateY: -headerHideProgress.value * (insets.top + navHeight) },
      ],
    }),
    [headerHideProgress, insets.top, navHeight],
  );

  const {
    beginContentMeasurement,
    commitProgress,
    dismissRestoreNotice,
    onScroll: onProgressScroll,
    onContentSizeChange: onProgressContentSizeChange,
    onLayout: onProgressLayout,
    restoredOffset,
    scrollToTop,
  } = useReadingProgress({
    contentKey: article ? `rss:${activeAccountId}:${article.id}` : '',
    enabled: progressEnabled,
    ready: progressReady,
    layoutSource,
    onProgrammaticScroll: handleProgrammaticScroll,
    scrollRef: scrollRef as unknown as React.RefObject<{
      scrollTo: (options: { y: number; animated: boolean }) => void;
    }>,
  });

  const handleContentSizeChange = useReadingContentMeasurement({
    enabled: progressEnabled,
    ready: progressReady,
    contentRef: scrollContentRef,
    beginMeasurement: beginContentMeasurement,
    onContentSizeChange: onProgressContentSizeChange,
  });

  useEffect(() => {
    if (!focused) commitProgress();
  }, [focused, commitProgress]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const y = event.contentOffset.y;
      scrollY.value = y;
      // 沉浸式：滚过一屏才逐渐显现顶栏背景与标题。
      headerProgress.value = Math.min(1, Math.max(0, (y - 64) / 96));
      runOnJS(updateChromeFromScroll)(y);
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

  const openOriginalLabel = supportsInlineReaderBrowser()
    ? '在应用内打开原文'
    : '在系统浏览器打开原文';
  const safeExternalUrl = useMemo(
    () => getSafeExternalUrl(article?.link),
    [article?.link],
  );

  useVolumeKeyScroll({
    enabled: active && focused && !loading && Boolean(article),
    onScroll: (direction) => {
      const nextY = computeVolumeScrollOffset(
        scrollY.value,
        viewportHeight.value,
        contentHeight.value,
        direction,
      );
      scrollRef.current?.scrollTo({ y: nextY, animated: !eInkMode });
    },
  });

  if (loading) {
    return (
      <RNView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text type="secondary">正在加载文章…</Text>
      </RNView>
    );
  }

  if (!article) {
    return (
      <RNView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Ionicons
          name="document-text-outline"
          size={42}
          color={colors.textSecondary}
        />
        <Text style={styles.emptyTitle}>找不到这篇文章</Text>
        <Text type="secondary" style={styles.emptySub}>
          文章可能已被清理或所属订阅源已移除。
        </Text>
      </RNView>
    );
  }

  return (
    <RNView style={[styles.container, { backgroundColor: colors.background }]}>
      <Animated.View
        pointerEvents={chromeCompact ? 'none' : 'box-none'}
        style={[styles.headerWrap, headerWrapStyle]}
      >
        <DetailNavigationHeader
          title={article.title}
          collapsed={collapsedHeader}
          progress={headerProgress}
          onBack={() => router.back()}
          onTitlePress={() => {
            dismissRestoreNotice();
            scrollRef.current?.scrollTo({ y: 0, animated: !eInkMode });
          }}
          onMore={() => setShareVisible(true)}
          floatingActions
        />
      </Animated.View>

      <ReadingScrollViewport
        ref={viewportRef}
        doubleTap={doubleTapGesture}
        focused={focused && active}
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
              handleContentSizeChange(width, height);
            }}
          >
            <RNView
              ref={scrollContentRef}
              collapsable={false}
              style={{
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
                  <Text
                    style={[styles.feedPillText, { color: colors.primary }]}
                  >
                    {article.feedTitle}
                  </Text>
                </RNView>
              </BouncyButton>

              {safeExternalUrl ? (
                <BouncyButton
                  accessibilityRole="link"
                  accessibilityHint={openOriginalLabel}
                  onPress={() => void openReaderLink(safeExternalUrl)}
                >
                  <Text style={styles.articleTitle}>{article.title}</Text>
                </BouncyButton>
              ) : (
                <Text style={styles.articleTitle}>{article.title}</Text>
              )}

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
                onLayoutReady={() => setContentLayoutReady(true)}
              />
            </RNView>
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

      <ReadingProgressNotice
        visible={restoredOffset !== null && restoredOffset > 0}
        onBackToTop={scrollToTop}
        onDismiss={dismissRestoreNotice}
      />

      <ContentActionBar
        bottomInset={insets.bottom}
        variant="islands"
        shrinkLeading={chromeCompact}
        interactiveGlass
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
                size={20}
                color={article.isStarred ? colors.primary : colors.text}
              />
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
                size={20}
                color={colors.text}
              />
            </ContentActionButton>

            {!chromeCompact && safeExternalUrl ? (
              <ContentActionButton
                accessibilityLabel={openOriginalLabel}
                onPress={() => void openReaderLink(safeExternalUrl)}
                style={styles.barButton}
              >
                <Ionicons name="open-outline" size={20} color={colors.text} />
              </ContentActionButton>
            ) : null}
          </RNView>
        }
        trailing={
          chromeCompact ? undefined : (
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
                <Ionicons
                  name="download-outline"
                  size={20}
                  color={colors.text}
                />
              </ContentActionButton>
              <MoreActionsButton
                accessibilityLabel="更多文章操作"
                onPress={() => setShareVisible(true)}
              />
            </RNView>
          )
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

export default function ArticleDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; reader?: string }>();
  const encodedId = Array.isArray(params.id) ? params.id[0] : params.id;
  const routeArticleId = decodeReaderId(encodedId ?? '');
  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const launch = useReadingQueueStore((state) => state.launch);
  const matchingLaunch = launch?.key === params.reader ? launch : null;
  const readerKey = typeof params.reader === 'string' ? params.reader : '';
  const initialArticle =
    matchingLaunch?.article.accountId === activeAccountId
      ? matchingLaunch.article
      : undefined;
  const focused = useIsFocused();
  const colors = useRuntimeThemeColors();

  const queueIds = useReadingQueueStore((state) => state.articleIds);
  const setCurrentId = useReadingQueueStore((state) => state.setCurrentId);

  const articleIds = useMemo(() => {
    if (
      (!launch || initialArticle) &&
      queueIds.length > 0 &&
      queueIds.includes(routeArticleId)
    ) {
      return queueIds;
    }
    return routeArticleId ? [routeArticleId] : [];
  }, [initialArticle, launch, queueIds, routeArticleId]);

  const initialIndex = Math.max(0, articleIds.indexOf(routeArticleId));
  const [pageIndex, setPageIndex] = useState(initialIndex);
  const pagerRef = useRef<PagerView>(null);

  useEffect(() => {
    setPageIndex(initialIndex);
  }, [initialIndex]);

  const handlePageSelected = useCallback(
    (event: PagerViewOnPageSelectedEvent) => {
      const next = event.nativeEvent.position;
      setPageIndex(next);
      const nextId = articleIds[next];
      if (!nextId) return;
      setCurrentId(nextId);
      router.setParams({ id: encodeURIComponent(nextId) });
    },
    [articleIds, router, setCurrentId],
  );

  if (articleIds.length === 0) {
    return (
      <RNView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Stack.Screen
          options={{
            headerShown: true,
            title: '文章不存在',
            headerShadowVisible: false,
          }}
        />
        <Text type="secondary">找不到这篇文章</Text>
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

  if (articleIds.length === 1) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <ArticleReaderPage
          key={`${activeAccountId}:${readerKey}:${articleIds[0]}`}
          articleId={articleIds[0]}
          initialArticle={
            initialArticle?.id === articleIds[0] ? initialArticle : undefined
          }
          active
          focused={focused}
        />
      </>
    );
  }

  return (
    <RNView style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <PagerView
        key={`${activeAccountId}:${readerKey}`}
        ref={pagerRef}
        style={styles.container}
        initialPage={initialIndex}
        onPageSelected={handlePageSelected}
        offscreenPageLimit={1}
      >
        {articleIds.map((id, index) => (
          <RNView key={`${activeAccountId}:${id}`} style={styles.container}>
            {Math.abs(index - pageIndex) <= 1 ? (
              <ArticleReaderPage
                articleId={id}
                initialArticle={
                  initialArticle?.id === id ? initialArticle : undefined
                }
                active={index === pageIndex}
                focused={focused}
              />
            ) : (
              <RNView
                style={[
                  styles.centered,
                  { backgroundColor: colors.background },
                ]}
              />
            )}
          </RNView>
        ))}
      </PagerView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 50,
  },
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
    marginBottom: 8,
  },
  articleMeta: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  metaText: { fontSize: 13 },
  divider: { height: StyleSheet.hairlineWidth, marginBottom: 16 },
  barGroup: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  barButton: { minWidth: 44, minHeight: 44 },
});
