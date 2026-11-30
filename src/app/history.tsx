import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, View as RNView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useThemeColor } from '@/components/Themed';
import { toggleArticleReadState, toggleArticleStarState } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';
import { showToast } from '@/utils/toast';

export default function ReadHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const canvasColor = useThemeColor({}, 'background');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const dangerColor = useThemeColor({}, 'danger');
  const activeAccountId = useSourceStore((state) => state.activeAccountId);

  const [articles, setArticles] = useState<RssArticle[]>([]);

  const loadHistory = useCallback(async () => {
    const items = await rssRepository.queryArticles({
      accountId: activeAccountId,
      filter: 'history',
      limit: 200,
    });
    setArticles(items);
  }, [activeAccountId]);

  useFocusEffect(
    useCallback(() => {
      void loadHistory();
    }, [loadHistory]),
  );

  const handleClearAll = () => {
    if (articles.length === 0) return;
    Alert.alert('清空阅读历史', '确定清空当前数据源的本地阅读历史记录吗？', [
      { text: '取消', style: 'cancel' },
      {
        text: '清空',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await rssRepository.clearReadHistory(activeAccountId);
            setArticles([]);
            showToast('阅读历史已清空');
          })();
        },
      },
    ]);
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{
          title: '阅读历史',
          headerShadowVisible: false,
          headerRight: () =>
            articles.length > 0 ? (
              <BouncyButton
                onPress={handleClearAll}
                style={{ paddingHorizontal: 8, paddingVertical: 4 }}
              >
                <Text style={{ color: dangerColor, fontWeight: '600' }}>
                  清空
                </Text>
              </BouncyButton>
            ) : null,
        }}
      />
      <FlatList
        data={articles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingTop: 8,
          paddingBottom: insets.bottom + 32,
          flexGrow: articles.length === 0 ? 1 : undefined,
        }}
        renderItem={({ item }) => (
          <RssArticleCard
            article={item}
            onPress={(target) =>
              router.push(`/article/${encodeURIComponent(target.id)}` as Href)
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
              void toggleArticleReadState(target).then((nextRead) =>
                setArticles((prev) =>
                  prev.map((a) =>
                    a.id === target.id ? { ...a, isRead: nextRead } : a,
                  ),
                ),
              )
            }
          />
        )}
        ListEmptyComponent={
          <RNView style={styles.empty}>
            <Ionicons name="time-outline" size={40} color={mutedColor} />
            <Text style={styles.emptyTitle}>暂无阅读历史</Text>
            <Text type="secondary" style={styles.emptySub}>
              你打开阅读过的订阅文章会按时间倒序保留在这里。
            </Text>
          </RNView>
        }
      />
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptySub: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
});
