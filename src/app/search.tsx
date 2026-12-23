import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, View as RNView, StyleSheet, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { RssArticleCard } from '@/components/RssArticleCard';
import { Text, useThemeColor } from '@/components/Themed';
import { toggleArticleReadState, toggleArticleStarState } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSearchStore } from '@/store/useSearchStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';

type SearchScope = 'all' | 'unread' | 'starred';

const SCOPE_LABELS: { value: SearchScope; label: string }[] = [
  { value: 'all', label: '全部文章' },
  { value: 'unread', label: '仅未读' },
  { value: 'starred', label: '仅星标' },
];

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const controlBg = useThemeColor({}, 'controlBackground');
  const borderColor = useThemeColor({}, 'controlBorder');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');

  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const { history, addHistory, removeHistory, clearHistory } = useSearchStore();

  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [results, setResults] = useState<RssArticle[]>([]);
  const resultQueueIds = useMemo(
    () => results.map((article) => article.id),
    [results],
  );
  const [loading, setLoading] = useState(false);

  const runSearch = useCallback(
    async (keyword: string, targetScope: SearchScope) => {
      const trimmed = keyword.trim();
      if (!trimmed) {
        setResults([]);
        return;
      }
      setLoading(true);
      try {
        const items = await rssRepository.queryArticles({
          accountId: activeAccountId,
          filter: targetScope,
          searchQuery: trimmed,
          limit: 100,
        });
        setResults(items);
      } finally {
        setLoading(false);
      }
    },
    [activeAccountId],
  );

  useEffect(() => {
    if (submittedQuery) {
      void runSearch(submittedQuery, scope);
    }
  }, [runSearch, scope, submittedQuery]);

  const submitQuery = (text: string) => {
    const trimmed = text.trim();
    setQuery(text);
    if (!trimmed) {
      setSubmittedQuery('');
      setResults([]);
      return;
    }
    addHistory(trimmed);
    if (trimmed === submittedQuery) {
      void runSearch(trimmed, scope);
    } else {
      setSubmittedQuery(trimmed);
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '搜索本地文章', headerShadowVisible: false }}
      />

      <RNView style={styles.searchHeader}>
        <RNView
          style={[
            styles.searchBox,
            { backgroundColor: controlBg, borderColor },
          ]}
        >
          <Ionicons name="search-outline" size={18} color={mutedColor} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => submitQuery(query)}
            returnKeyType="search"
            accessibilityLabel="搜索订阅文章"
            placeholder="搜索标题、正文、作者或订阅源..."
            placeholderTextColor={mutedColor}
            style={[styles.searchInput, { color: textColor }]}
          />
          {query.length > 0 && (
            <BouncyButton
              accessibilityLabel="清空搜索框"
              onPress={() => {
                setQuery('');
                setSubmittedQuery('');
                setResults([]);
              }}
              style={styles.clearBtn}
            >
              <Ionicons name="close-circle" size={18} color={mutedColor} />
            </BouncyButton>
          )}
        </RNView>

        <RNView style={styles.scopeRow}>
          {SCOPE_LABELS.map((item) => {
            const active = scope === item.value;
            return (
              <BouncyButton
                key={item.value}
                onPress={() => setScope(item.value)}
                style={[
                  styles.scopeChip,
                  {
                    backgroundColor: active ? primaryColor : cardColor,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.scopeText,
                    { color: active ? onPrimaryColor : textColor },
                  ]}
                >
                  {item.label}
                </Text>
              </BouncyButton>
            );
          })}
        </RNView>
      </RNView>

      {!submittedQuery ? (
        <RNView style={styles.historyWrap}>
          {history.length > 0 ? (
            <>
              <RNView style={styles.historyHeader}>
                <Text style={styles.historyTitle}>最近搜索</Text>
                <BouncyButton onPress={clearHistory}>
                  <Text type="secondary" style={styles.clearHistoryText}>
                    清空记录
                  </Text>
                </BouncyButton>
              </RNView>
              <RNView style={styles.historyTags}>
                {history.map((term) => (
                  <RNView
                    key={term}
                    style={[styles.historyChip, { backgroundColor: cardColor }]}
                  >
                    <BouncyButton onPress={() => submitQuery(term)}>
                      <Text style={styles.historyText}>{term}</Text>
                    </BouncyButton>
                    <BouncyButton
                      accessibilityLabel={`移除历史 ${term}`}
                      onPress={() => removeHistory(term)}
                      style={styles.removeChipBtn}
                    >
                      <Ionicons name="close" size={13} color={mutedColor} />
                    </BouncyButton>
                  </RNView>
                ))}
              </RNView>
            </>
          ) : (
            <RNView style={styles.empty}>
              <Ionicons name="search-outline" size={38} color={mutedColor} />
              <Text style={styles.emptyTitle}>检索已缓存的所有 RSS 文章</Text>
              <Text type="secondary" style={styles.emptySub}>
                支持离线按标题、摘要、作者与订阅源名称检索。
              </Text>
            </RNView>
          )}
        </RNView>
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingBottom: insets.bottom + 32,
            flexGrow: results.length === 0 ? 1 : undefined,
          }}
          renderItem={({ item }) => (
            <RssArticleCard
              article={item}
              readingQueueIds={resultQueueIds}
              onToggleStar={(target) =>
                void toggleArticleStarState(target).then((nextStar) =>
                  setResults((prev) =>
                    prev.map((a) =>
                      a.id === target.id ? { ...a, isStarred: nextStar } : a,
                    ),
                  ),
                )
              }
              onToggleRead={(target) =>
                void toggleArticleReadState(target).then((nextRead) =>
                  setResults((prev) =>
                    prev.map((a) =>
                      a.id === target.id ? { ...a, isRead: nextRead } : a,
                    ),
                  ),
                )
              }
            />
          )}
          ListEmptyComponent={
            !loading ? (
              <RNView style={styles.empty}>
                <Ionicons
                  name="document-text-outline"
                  size={38}
                  color={mutedColor}
                />
                <Text style={styles.emptyTitle}>没有匹配的文章</Text>
                <Text type="secondary" style={styles.emptySub}>
                  换个关键词或放宽筛选范围再试试。
                </Text>
              </RNView>
            ) : undefined
          }
        />
      )}
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchHeader: { paddingHorizontal: 16, paddingBottom: 10, gap: 10 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 15, height: 42 },
  clearBtn: { padding: 4 },
  scopeRow: { flexDirection: 'row', gap: 8 },
  scopeChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  scopeText: { fontSize: 12, fontWeight: '600' },
  historyWrap: { flex: 1, paddingHorizontal: 16, paddingTop: 10 },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  historyTitle: { fontSize: 14, fontWeight: '600' },
  clearHistoryText: { fontSize: 12 },
  historyTags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  historyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  historyText: { fontSize: 13 },
  removeChipBtn: { padding: 2 },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 8,
  },
  emptyTitle: { fontSize: 15, fontWeight: '600' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
