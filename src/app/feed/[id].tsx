import Ionicons from '@expo/vector-icons/Ionicons';
import {
  type Href,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, View as RNView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { PullToRefresh } from '@/components/PullToRefresh';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useThemeColor } from '@/components/Themed';
import {
  markFeedOrAllRead,
  syncSingleFeed,
  toggleArticleReadState,
  toggleArticleStarState,
  unsubscribeFeed,
} from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle, RssFeed } from '@/types/rss';
import { showToast } from '@/utils/toast';

export default function FeedDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string }>();
  const feedId = decodeURIComponent(
    Array.isArray(params.id) ? params.id[0] || '' : params.id || '',
  );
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

  const [feed, setFeed] = useState<RssFeed | null>(null);
  const [articles, setArticles] = useState<RssArticle[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    if (!feedId) return;
    const [loadedFeed, loadedArticles] = await Promise.all([
      rssRepository.getFeedById(activeAccountId, feedId),
      rssRepository.queryArticles({
        accountId: activeAccountId,
        feedId,
        filter: filterMode,
        limit: 200,
      }),
    ]);
    setFeed(loadedFeed);
    setArticles(loadedArticles);
  }, [activeAccountId, feedId, filterMode]);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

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
        {feed?.unreadCount ? (
          <Text type="secondary" style={styles.unreadHint}>
            {feed.unreadCount} 篇未读
          </Text>
        ) : null}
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
            data={articles}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{
              paddingBottom: insets.bottom + 32,
              flexGrow: articles.length === 0 ? 1 : undefined,
            }}
            renderItem={({ item }) => (
              <RssArticleCard
                article={item}
                showFeedBadge={false}
                onPress={(target) =>
                  router.push(
                    `/article/${encodeURIComponent(target.id)}` as Href,
                  )
                }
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
