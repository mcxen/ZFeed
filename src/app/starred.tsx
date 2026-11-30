import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, View as RNView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useThemeColor } from '@/components/Themed';
import { toggleArticleReadState, toggleArticleStarState } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';

export default function StarredArticlesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const canvasColor = useThemeColor({}, 'background');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const activeAccountId = useSourceStore((state) => state.activeAccountId);

  const [articles, setArticles] = useState<RssArticle[]>([]);

  const loadStarred = useCallback(async () => {
    const items = await rssRepository.queryArticles({
      accountId: activeAccountId,
      filter: 'starred',
      limit: 200,
    });
    setArticles(items);
  }, [activeAccountId]);

  useFocusEffect(
    useCallback(() => {
      void loadStarred();
    }, [loadStarred]),
  );

  const handleToggleStar = async (article: RssArticle) => {
    const nextStar = await toggleArticleStarState(article);
    setArticles((current) =>
      nextStar
        ? current.map((item) =>
            item.id === article.id ? { ...item, isStarred: true } : item,
          )
        : current.filter((item) => item.id !== article.id),
    );
  };

  const handleToggleRead = async (article: RssArticle) => {
    const nextRead = await toggleArticleReadState(article);
    setArticles((current) =>
      current.map((item) =>
        item.id === article.id ? { ...item, isRead: nextRead } : item,
      ),
    );
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '星标文章', headerShadowVisible: false }}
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
            onToggleStar={(target) => void handleToggleStar(target)}
            onToggleRead={(target) => void handleToggleRead(target)}
          />
        )}
        ListEmptyComponent={
          <RNView style={styles.empty}>
            <Ionicons name="star-outline" size={40} color={mutedColor} />
            <Text style={styles.emptyTitle}>暂无星标收藏文章</Text>
            <Text type="secondary" style={styles.emptySub}>
              长按卡片或点击工具栏的星标按钮即可永久收藏，星标文章不会被自动清理。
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
