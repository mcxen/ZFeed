import Ionicons from '@expo/vector-icons/Ionicons';
import {
  type Href,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  View as RNView,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { GlassTopNavigation } from '@/components/home/GlassTopNavigation';
import { PullToRefresh } from '@/components/PullToRefresh';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useRuntimeThemeColors } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { useCollapsibleChromeScroll } from '@/hooks/useCollapsibleChromeScroll';
import { openArticleReader } from '@/rss/openArticle';
import {
  markFeedOrAllRead,
  syncActiveSource,
  toggleArticleReadState,
  toggleArticleStarState,
} from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { type TabKey, useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { ArticleListFilter, RssArticle } from '@/types/rss';
import {
  applyFeedFilter,
  type CollapsedGroup,
  type FeedFilterRules,
  type FilteredFeedItem,
  isCollapsedGroup,
  supportsLocalFeedFilter,
} from '@/utils/feedFilter';
import { showToast } from '@/utils/toast';

const FEED_TABS: ReadonlyArray<ArticleListFilter> = [
  'all',
  'unread',
  'today',
  'starred',
];

function CollapsedGroupRow({
  group,
  showReason,
  onOpenArticle,
}: {
  group: CollapsedGroup;
  showReason: boolean;
  onOpenArticle: (article: RssArticle) => void;
}) {
  const colors = useRuntimeThemeColors();
  const [expanded, setExpanded] = useState(false);

  return (
    <RNView
      style={[
        styles.collapsedBox,
        {
          backgroundColor: colors.backgroundSecondary,
          borderColor: colors.border,
        },
      ]}
    >
      <BouncyButton
        onPress={() => setExpanded((prev) => !prev)}
        style={styles.collapsedHeader}
      >
        <Ionicons
          name={expanded ? 'chevron-down' : 'chevron-forward'}
          size={15}
          color={colors.textSecondary}
        />
        <Text type="secondary" style={styles.collapsedTitle}>
          已按过滤规则折叠 {group.items.length} 篇文章
        </Text>
      </BouncyButton>

      {expanded && (
        <RNView style={styles.collapsedItems}>
          {group.items.map(({ item, reason }) => (
            <BouncyButton
              key={item.id}
              onPress={() => onOpenArticle(item)}
              style={[styles.collapsedItem, { borderTopColor: colors.divider }]}
            >
              <Text numberOfLines={1} style={styles.collapsedItemTitle}>
                {item.title}
              </Text>
              {showReason && (
                <Text type="tertiary" style={styles.collapsedReason}>
                  {item.feedTitle} · {reason}
                </Text>
              )}
            </BouncyButton>
          ))}
        </RNView>
      )}
    </RNView>
  );
}

export default function HomeReadingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const colors = useRuntimeThemeColors();

  const visibleTabs = useSettingsStore((state) => state.visibleTabs);
  const defaultTab = useSettingsStore((state) => state.defaultTab);
  const useNativeIOSBottomTabs = useSettingsStore(
    (state) => state.useNativeIOSBottomTabs,
  );
  const autoRefreshOnLaunch = useSettingsStore(
    (state) => state.autoRefreshOnLaunch,
  );
  const enableLocalFeedFilter = useSettingsStore(
    (state) => state.enableLocalFeedFilter,
  );
  const filterMode = useSettingsStore((state) => state.filterMode);
  const filterShowReason = useSettingsStore((state) => state.filterShowReason);
  const filterBlockSponsored = useSettingsStore(
    (state) => state.filterBlockSponsored,
  );
  const filterBlockEmptyBody = useSettingsStore(
    (state) => state.filterBlockEmptyBody,
  );
  const filterKeepStarred = useSettingsStore(
    (state) => state.filterKeepStarred,
  );
  const filterRegexPatterns = useSettingsStore(
    (state) => state.filterRegexPatterns,
  );

  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const accounts = useSourceStore((state) => state.accounts);
  const activeAccount =
    accounts.find((item) => item.id === activeAccountId) ?? accounts[0];

  const currentTabs = useMemo<ArticleListFilter[]>(() => {
    const filtered = FEED_TABS.filter((tab) =>
      visibleTabs.includes(tab as TabKey),
    );
    return filtered.length > 0 ? filtered : ['all'];
  }, [visibleTabs]);

  const initialTabIndex = useMemo(() => {
    const requested = Array.isArray(params.tab) ? params.tab[0] : params.tab;
    if (requested && currentTabs.includes(requested as ArticleListFilter)) {
      return currentTabs.indexOf(requested as ArticleListFilter);
    }
    if (currentTabs.includes(defaultTab as ArticleListFilter)) {
      return currentTabs.indexOf(defaultTab as ArticleListFilter);
    }
    return 0;
  }, [currentTabs, defaultTab, params.tab]);

  const [currentPage, setCurrentPage] = useState(initialTabIndex);
  const [articlesByTab, setArticlesByTab] = useState<
    Record<ArticleListFilter, RssArticle[]>
  >({
    all: [],
    unread: [],
    today: [],
    starred: [],
  });
  const [refreshing, setRefreshing] = useState(false);

  const pagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const didAutoRefreshRef = useRef(false);
  const scrollX = useSharedValue(initialTabIndex);
  const topOffset = useSharedValue(0);
  const bottomOffset = useSharedValue(0);

  const showAndroidBottomBar = Platform.OS !== 'ios' || !useNativeIOSBottomTabs;
  const topNavHeight = insets.top + 52;
  const bottomBarHeight = showAndroidBottomBar ? insets.bottom + 62 : 0;

  const chromeScrollHandler = useCollapsibleChromeScroll({
    enabled: true,
    topOffset,
    bottomOffset,
    topHideDistance: topNavHeight,
    bottomHideDistance: bottomBarHeight,
  });

  const topAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -topOffset.value }],
  }));
  const bottomAnimStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: bottomOffset.value }],
  }));

  const loadAllTabs = useCallback(async () => {
    if (activeAccount?.type === 'local') {
      await rssRepository.ensureLocalDefaultFeeds(activeAccount.id);
    }
    const [all, unread, today, starred] = await Promise.all([
      rssRepository.queryArticles({
        accountId: activeAccountId,
        filter: 'all',
        limit: 150,
      }),
      rssRepository.queryArticles({
        accountId: activeAccountId,
        filter: 'unread',
        limit: 150,
      }),
      rssRepository.queryArticles({
        accountId: activeAccountId,
        filter: 'today',
        limit: 150,
      }),
      rssRepository.queryArticles({
        accountId: activeAccountId,
        filter: 'starred',
        limit: 150,
      }),
    ]);
    setArticlesByTab({ all, unread, today, starred });
  }, [activeAccount?.id, activeAccount?.type, activeAccountId]);

  useFocusEffect(
    useCallback(() => {
      void loadAllTabs();
    }, [loadAllTabs]),
  );

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    const syncPromise = syncActiveSource(activeAccountId);
    // 下拉指示器最多转几秒，避免 Inoreader 多源同步把 UI 卡死。
    await Promise.race([
      syncPromise.then(() => undefined).catch(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, 2800)),
    ]);
    await loadAllTabs();
    setRefreshing(false);

    try {
      const result = await syncPromise;
      await loadAllTabs();
      if (result.failedFeeds > 0 && result.addedOrUpdatedArticles === 0) {
        showToast(
          result.errors[0]?.message ||
            `同步完成，但有 ${result.failedFeeds} 个源失败`,
        );
      } else if (result.addedOrUpdatedArticles > 0) {
        showToast(`同步成功：更新 ${result.addedOrUpdatedArticles} 篇文章`);
      } else {
        showToast('已是最新内容');
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : '同步失败，请稍后重试',
      );
    }
  }, [activeAccountId, loadAllTabs, refreshing]);

  useEffect(() => {
    if (autoRefreshOnLaunch && !didAutoRefreshRef.current) {
      didAutoRefreshRef.current = true;
      void handleRefresh();
    }
  }, [autoRefreshOnLaunch, handleRefresh]);

  const filterRules = useMemo<FeedFilterRules>(
    () => ({
      blockSponsored: filterBlockSponsored,
      blockEmptyBody: filterBlockEmptyBody,
      keepStarred: filterKeepStarred,
      regexPatterns: filterRegexPatterns,
    }),
    [
      filterBlockEmptyBody,
      filterBlockSponsored,
      filterKeepStarred,
      filterRegexPatterns,
    ],
  );

  const filteredDataByTab = useMemo(() => {
    const entries = currentTabs.map((tab) => {
      const source = articlesByTab[tab];
      if (!enableLocalFeedFilter || !supportsLocalFeedFilter(tab)) {
        return [tab, source as FilteredFeedItem[]] as const;
      }
      return [tab, applyFeedFilter(source, filterRules, filterMode)] as const;
    });
    return Object.fromEntries(entries) as Record<
      ArticleListFilter,
      FilteredFeedItem[]
    >;
  }, [
    articlesByTab,
    currentTabs,
    enableLocalFeedFilter,
    filterMode,
    filterRules,
  ]);

  const handleTabPress = (index: number) => {
    setCurrentPage(index);
    scrollX.value = index;
    pagerRef.current?.scrollTo({ x: index * width, animated: true });
  };

  const handlePagerScroll = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    if (width <= 0) return;
    const position = event.nativeEvent.contentOffset.x / width;
    scrollX.value = position;
    const rounded = Math.round(position);
    if (
      rounded !== currentPage &&
      rounded >= 0 &&
      rounded < currentTabs.length
    ) {
      setCurrentPage(rounded);
    }
  };

  const handleToggleStar = async (article: RssArticle) => {
    await toggleArticleStarState(article);
    await loadAllTabs();
  };

  const handleToggleRead = async (article: RssArticle) => {
    await toggleArticleReadState(article);
    await loadAllTabs();
  };

  const handleMarkAllRead = async () => {
    await markFeedOrAllRead({}, activeAccountId);
    await loadAllTabs();
    showToast('已将全部未读标为已读');
  };

  const openArticle = (article: RssArticle) => {
    const tab = currentTabs[currentPage] ?? 'all';
    const queueIds = (filteredDataByTab[tab] ?? [])
      .filter((item): item is RssArticle => !isCollapsedGroup(item))
      .map((item) => item.id);
    openArticleReader(router, article.id, queueIds);
  };

  return (
    <RNView style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />

      <GlassTopNavigation
        tabs={currentTabs}
        currentPage={currentPage}
        scrollX={scrollX}
        topInset={insets.top + 4}
        insets={insets}
        colorScheme={colorScheme}
        indicatorBgColor={colors.controlBackground}
        tintColor={colors.primary}
        secondaryTextColor={colors.textSecondary}
        textColor={colors.text}
        animStyle={topAnimStyle}
        useLiquidGlass={useNativeIOSBottomTabs}
        onTabPress={handleTabPress}
        onSearchPress={() => router.push('/search' as Href)}
      />

      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handlePagerScroll}
        scrollEventThrottle={16}
        contentOffset={{ x: initialTabIndex * width, y: 0 }}
      >
        {currentTabs.map((tab) => {
          const items = filteredDataByTab[tab] ?? [];
          const hasUnread = articlesByTab.unread.length > 0;
          return (
            <RNView key={tab} style={{ width, flex: 1 }}>
              <PullToRefresh
                refreshing={refreshing}
                onRefresh={() => void handleRefresh()}
                indicatorTop={insets.top + 56}
                backgroundColor={colors.background}
                indicatorColor={colors.primary}
                indicatorTrackColor={colors.border}
              >
                <Animated.FlatList
                  data={items}
                  keyExtractor={(item) =>
                    isCollapsedGroup(item) ? item.key : item.id
                  }
                  onScroll={chromeScrollHandler}
                  scrollEventThrottle={16}
                  contentContainerStyle={{
                    paddingTop: insets.top + 60,
                    paddingBottom:
                      insets.bottom + (showAndroidBottomBar ? 92 : 32),
                    flexGrow: items.length === 0 ? 1 : undefined,
                  }}
                  ListHeaderComponent={
                    tab === 'unread' && hasUnread ? (
                      <RNView style={styles.unreadHeader}>
                        <Text type="secondary" style={styles.unreadCountText}>
                          共 {articlesByTab.unread.length} 篇未读
                        </Text>
                        <BouncyButton
                          onPress={() => void handleMarkAllRead()}
                          style={[
                            styles.markAllBtn,
                            { backgroundColor: `${colors.primary}16` },
                          ]}
                        >
                          <Ionicons
                            name="checkmark-done-outline"
                            size={15}
                            color={colors.primary}
                          />
                          <Text
                            style={[
                              styles.markAllText,
                              { color: colors.primary },
                            ]}
                          >
                            全部已读
                          </Text>
                        </BouncyButton>
                      </RNView>
                    ) : undefined
                  }
                  renderItem={({ item }) =>
                    isCollapsedGroup(item) ? (
                      <CollapsedGroupRow
                        group={item}
                        showReason={filterShowReason}
                        onOpenArticle={openArticle}
                      />
                    ) : (
                      <RssArticleCard
                        article={item}
                        onPress={openArticle}
                        onToggleStar={(target) => void handleToggleStar(target)}
                        onToggleRead={(target) => void handleToggleRead(target)}
                      />
                    )
                  }
                  ListEmptyComponent={
                    <RNView style={styles.emptyBox}>
                      <Ionicons
                        name={
                          tab === 'starred'
                            ? 'star-outline'
                            : 'newspaper-outline'
                        }
                        size={42}
                        color={colors.textSecondary}
                      />
                      <Text style={styles.emptyTitle}>
                        {tab === 'unread'
                          ? '太棒了，已全部读完'
                          : tab === 'starred'
                            ? '暂无星标收藏文章'
                            : '还没有同步任何文章'}
                      </Text>
                      <Text type="secondary" style={styles.emptySub}>
                        {tab === 'starred'
                          ? '在阅读文章时点击星标按钮即可永久收藏在这里。'
                          : '下拉页面立即同步订阅源，或前往「订阅」添加更多源。'}
                      </Text>
                      <BouncyButton
                        onPress={() => void handleRefresh()}
                        style={[
                          styles.emptyBtn,
                          { backgroundColor: colors.primary },
                        ]}
                      >
                        <Text
                          style={{ color: colors.onPrimary, fontWeight: '600' }}
                        >
                          立即同步订阅源
                        </Text>
                      </BouncyButton>
                    </RNView>
                  }
                />
              </PullToRefresh>
            </RNView>
          );
        })}
      </ScrollView>

      {showAndroidBottomBar && (
        <Animated.View
          style={[
            styles.bottomBar,
            bottomAnimStyle,
            {
              backgroundColor: colors.backgroundSecondary,
              borderTopColor: colors.divider,
              paddingBottom: Math.max(insets.bottom, 8),
            },
          ]}
        >
          <BouncyButton onPress={() => {}} style={styles.bottomTab}>
            <Ionicons name="newspaper" size={20} color={colors.primary} />
            <Text style={[styles.bottomLabel, { color: colors.primary }]}>
              阅读
            </Text>
          </BouncyButton>
          {visibleTabs.includes('subscriptions') && (
            <BouncyButton
              onPress={() => router.replace('/(tabs)/subscriptions' as Href)}
              style={styles.bottomTab}
            >
              <Ionicons
                name="radio-outline"
                size={20}
                color={colors.textSecondary}
              />
              <Text
                style={[styles.bottomLabel, { color: colors.textSecondary }]}
              >
                订阅
              </Text>
            </BouncyButton>
          )}
          <BouncyButton
            onPress={() => router.replace('/(tabs)/profile' as Href)}
            style={styles.bottomTab}
          >
            <Ionicons
              name="person-outline"
              size={20}
              color={colors.textSecondary}
            />
            <Text style={[styles.bottomLabel, { color: colors.textSecondary }]}>
              我的
            </Text>
          </BouncyButton>
        </Animated.View>
      )}
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  unreadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  unreadCountText: { fontSize: 12 },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  markAllText: { fontSize: 12, fontWeight: '600' },
  collapsedBox: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  collapsedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  collapsedTitle: { fontSize: 12, fontWeight: '600' },
  collapsedItems: { paddingBottom: 4 },
  collapsedItem: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  collapsedItemTitle: { fontSize: 13, fontWeight: '500' },
  collapsedReason: { fontSize: 11 },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 36,
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptySub: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
  emptyBtn: {
    marginTop: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 18,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
  },
  bottomTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  bottomLabel: { fontSize: 11, fontWeight: '600' },
});
