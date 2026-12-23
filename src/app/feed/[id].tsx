import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Stack,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, View as RNView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { PullToRefresh } from '@/components/PullToRefresh';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useThemeColor } from '@/components/Themed';
import {
  computeVolumeScrollOffset,
  useVolumeKeyScroll,
} from '@/hooks/useVolumeKeyScroll';
import {
  cacheSingleFeed,
  markFeedOrAllRead,
  setFeedOfflineCache,
  syncSingleFeed,
  toggleArticleReadState,
  toggleArticleStarState,
  unsubscribeFeed,
} from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle, RssFeed } from '@/types/rss';
import { showToast } from '@/utils/toast';

export default function FeedDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const rawId = Array.isArray(params.id) ? params.id[0] || '' : params.id || '';
  const feedId = (() => {
    try {
      return decodeURIComponent(rawId);
    } catch {
      return rawId;
    }
  })();
  const insets = useSafeAreaInsets();
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const borderColor = useThemeColor({}, 'border');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const dangerColor = useThemeColor({}, 'danger');
  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const eInkMode = useSettingsStore((state) => state.eInkMode);
  const isFocused = useIsFocused();
  const listRef = useRef<FlatList<RssArticle>>(null);
  const scrollMetricsRef = useRef({
    y: 0,
    viewportHeight: 0,
    contentHeight: 0,
  });

  const [feed, setFeed] = useState<RssFeed | null>(null);
  const [articles, setArticles] = useState<RssArticle[]>([]);
  const articleQueueIds = useMemo(
    () => articles.map((article) => article.id),
    [articles],
  );
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [caching, setCaching] = useState(false);
  const [cacheSummary, setCacheSummary] = useState<{
    totalCount: number;
    cachedCount: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!feedId) return;
    const [loadedFeed, loadedArticles, summary] = await Promise.all([
      rssRepository.getFeedById(activeAccountId, feedId),
      rssRepository.queryArticles({
        accountId: activeAccountId,
        feedId,
        filter: filterMode,
        limit: 200,
      }),
      rssRepository.getFeedCacheSummary(activeAccountId, feedId),
    ]);
    setFeed(loadedFeed);
    setArticles(loadedArticles);
    setCacheSummary(summary);
  }, [activeAccountId, feedId, filterMode]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  useVolumeKeyScroll({
    enabled: isFocused,
    onScroll: (direction) => {
      const { y, viewportHeight, contentHeight } = scrollMetricsRef.current;
      const nextY = computeVolumeScrollOffset(
        y,
        viewportHeight,
        contentHeight,
        direction,
      );
      scrollMetricsRef.current.y = nextY;
      listRef.current?.scrollToOffset({
        offset: nextY,
        animated: !eInkMode,
      });
    },
  });

  const handleRefresh = async () => {
    if (!feed || refreshing) return;
    setRefreshing(true);
    try {
      const added = await syncSingleFeed(feed, activeAccountId);
      await loadData();
      showToast(`已刷新：新增 ${added} 篇`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '同步失败');
    } finally {
      setRefreshing(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (!feed) return;
    await markFeedOrAllRead({ feedId: feed.id }, activeAccountId);
    await loadData();
    showToast('已全部标为已读');
  };

  const handleCacheFeedNow = async () => {
    if (!feed || caching) return;
    setCaching(true);
    showToast(`正在缓存「${feed.title}」最近文章…`);
    try {
      const res = await cacheSingleFeed(feed, activeAccountId);
      await loadData();
      showToast(
        res.cachedArticles > 0
          ? `缓存完成：已离线缓存 ${res.cachedArticles} 篇`
          : '暂无需要缓存的新文章',
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : '缓存失败');
    } finally {
      setCaching(false);
    }
  };

  const handleToggleOfflineCache = async () => {
    if (!feed) return;
    const nextEnabled = !feed.offlineCache;
    await setFeedOfflineCache(feed, nextEnabled, activeAccountId);
    await loadData();
    showToast(
      nextEnabled ? '已开启后台自动离线缓存' : '已关闭后台自动离线缓存',
    );
  };

  const handleUnsubscribe = () => {
    if (!feed) return;
    Alert.alert('取消订阅', `确定取消订阅「${feed.title}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '确定',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await unsubscribeFeed(feed, activeAccountId);
            showToast(`已取消订阅「${feed.title}」`);
            router.back();
          })();
        },
      },
    ]);
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{
          title: feed?.title || '订阅源详情',
          headerShadowVisible: false,
          headerRight: () =>
            feed ? (
              <RNView style={{ flexDirection: 'row', gap: 12 }}>
                <BouncyButton
                  accessibilityLabel="缓存此订阅文章"
                  onPress={() => void handleCacheFeedNow()}
                >
                  <Ionicons
                    name={
                      caching ? 'hourglass-outline' : 'cloud-download-outline'
                    }
                    size={20}
                    color={primaryColor}
                  />
                </BouncyButton>
                <BouncyButton
                  accessibilityLabel="全部标为已读"
                  onPress={() => void handleMarkAllRead()}
                >
                  <Ionicons
                    name="checkmark-done-outline"
                    size={20}
                    color={primaryColor}
                  />
                </BouncyButton>
                <BouncyButton
                  accessibilityLabel="取消订阅"
                  onPress={handleUnsubscribe}
                >
                  <Ionicons
                    name="trash-outline"
                    size={19}
                    color={dangerColor}
                  />
                </BouncyButton>
              </RNView>
            ) : null,
        }}
      />

      <RNView style={styles.toolbar}>
        <RNView style={styles.filterGroup}>
          {(['all', 'unread'] as const).map((mode) => {
            const active = filterMode === mode;
            return (
              <BouncyButton
                key={mode}
                onPress={() => setFilterMode(mode)}
                style={[
                  styles.filterChip,
                  { backgroundColor: active ? primaryColor : cardColor },
                ]}
              >
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? onPrimaryColor : textColor },
                  ]}
                >
                  {mode === 'all' ? '全部' : '未读'}
                </Text>
              </BouncyButton>
            );
          })}
        </RNView>
        <RNView style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {feed ? (
            <BouncyButton
              accessibilityLabel={
                feed.offlineCache ? '关闭后台离线缓存' : '开启后台离线缓存'
              }
              onPress={() => void handleToggleOfflineCache()}
              style={[
                styles.filterChip,
                {
                  backgroundColor: feed.offlineCache
                    ? `${primaryColor}1A`
                    : cardColor,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                },
              ]}
            >
              <Ionicons
                name={
                  feed.offlineCache ? 'cloud-done-outline' : 'bookmark-outline'
                }
                size={13}
                color={feed.offlineCache ? primaryColor : mutedColor}
              />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: feed.offlineCache ? primaryColor : mutedColor,
                }}
              >
                {cacheSummary && cacheSummary.totalCount > 0
                  ? `已缓存 ${cacheSummary.cachedCount}/${cacheSummary.totalCount}`
                  : feed.offlineCache
                    ? '自动缓存中'
                    : '自动缓存'}
              </Text>
            </BouncyButton>
          ) : null}
          {feed?.unreadCount ? (
            <Text type="secondary" style={styles.unreadHint}>
              {feed.unreadCount} 篇未读
            </Text>
          ) : null}
        </RNView>
      </RNView>

      <RNView style={{ flex: 1 }}>
        <PullToRefresh
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          indicatorTop={12}
          backgroundColor={canvasColor}
          indicatorColor={primaryColor}
          indicatorTrackColor={borderColor}
        >
          <FlatList
            ref={listRef}
            data={articles}
            keyExtractor={(item) => item.id}
            onScroll={(event) => {
              scrollMetricsRef.current.y = event.nativeEvent.contentOffset.y;
            }}
            onLayout={(event) => {
              scrollMetricsRef.current.viewportHeight =
                event.nativeEvent.layout.height;
            }}
            onContentSizeChange={(_w, height) => {
              scrollMetricsRef.current.contentHeight = height;
            }}
            scrollEventThrottle={16}
            contentContainerStyle={{
              paddingBottom: insets.bottom + 32,
              flexGrow: articles.length === 0 ? 1 : undefined,
            }}
            renderItem={({ item }) => (
              <RssArticleCard
                article={item}
                showFeedBadge={false}
                readingQueueIds={articleQueueIds}
                onToggleStar={(target) =>
                  void toggleArticleStarState(target).then((nextStar) =>
                    setArticles((prev) =>
                      prev.map((a) =>
                        a.id === target.id ? { ...a, isStarred: nextStar } : a,
                      ),
                    ),
                  )
                }
                onToggleRead={(target) =>
                  void toggleArticleReadState(target).then(() => loadData())
                }
              />
            )}
            ListEmptyComponent={
              <RNView style={styles.empty}>
                <Ionicons
                  name="newspaper-outline"
                  size={38}
                  color={mutedColor}
                />
                <Text style={styles.emptyTitle}>
                  {filterMode === 'unread' ? '没有未读文章' : '暂无缓存文章'}
                </Text>
                <Text type="secondary" style={styles.emptySub}>
                  下拉列表即可从源站同步最新内容。
                </Text>
              </RNView>
            }
          />
        </PullToRefresh>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filterGroup: { flexDirection: 'row', gap: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  filterText: { fontSize: 13, fontWeight: '600' },
  unreadHint: { fontSize: 12 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptySub: { fontSize: 13, textAlign: 'center' },
});
