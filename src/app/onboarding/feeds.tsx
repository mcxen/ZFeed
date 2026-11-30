import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  View as RNView,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Text, useThemeColor } from '@/components/Themed';
import {
  FEED_INTEREST_CATEGORIES,
  feedsForCategories,
} from '@/rss/defaultFeeds';
import { syncActiveSource } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import { showToast } from '@/utils/toast';

export default function FeedOnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const borderColor = useThemeColor({}, 'controlBorder');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');

  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const rsshubInstanceUrl = useSettingsStore(
    (state) => state.rsshubInstanceUrl,
  );

  const [selected, setSelected] = useState<string[]>(['tech', 'news']);
  const [submitting, setSubmitting] = useState(false);

  const previewFeeds = useMemo(
    () => feedsForCategories(selected, rsshubInstanceUrl),
    [rsshubInstanceUrl, selected],
  );

  const toggleCategory = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const finish = async (presets = previewFeeds) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const count = await rssRepository.completeLocalFeedOnboarding(
        activeAccountId,
        presets,
        rsshubInstanceUrl,
      );
      if (count > 0) {
        showToast(`已添加 ${count} 个订阅，正在同步…`);
        void syncActiveSource(activeAccountId).catch(() => undefined);
      } else {
        showToast('已进入阅读器，可稍后在「订阅」添加源');
      }
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)' as never);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '保存失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '选择兴趣', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 120 },
        ]}
      >
        <Text style={styles.heroTitle}>欢迎来到知新</Text>
        <Text type="secondary" style={styles.heroBody}>
          先选几个感兴趣的方向，我们会批量加入优质 RSS / RSSHub
          源。之后仍可搜索、管理或更换 RSSHub 实例。
        </Text>

        <RNView style={styles.grid}>
          {FEED_INTEREST_CATEGORIES.map((category) => {
            const active = selected.includes(category.id);
            return (
              <BouncyButton
                key={category.id}
                onPress={() => toggleCategory(category.id)}
                style={[
                  styles.card,
                  {
                    backgroundColor: cardColor,
                    borderColor: active ? primaryColor : borderColor,
                  },
                ]}
              >
                <RNView
                  style={[
                    styles.iconWrap,
                    {
                      backgroundColor: `${primaryColor}${active ? '22' : '12'}`,
                    },
                  ]}
                >
                  <Ionicons
                    name={category.icon as never}
                    size={22}
                    color={primaryColor}
                  />
                </RNView>
                <Text style={[styles.cardTitle, { color: textColor }]}>
                  {category.title}
                </Text>
                <Text type="secondary" style={styles.cardBody}>
                  {category.description}
                </Text>
                <Text
                  style={[
                    styles.cardState,
                    { color: active ? primaryColor : mutedColor },
                  ]}
                >
                  {active ? '已选择' : '点击选择'}
                </Text>
              </BouncyButton>
            );
          })}
        </RNView>

        <RNView style={[styles.preview, { backgroundColor: cardColor }]}>
          <Text style={styles.previewTitle}>
            将添加 {previewFeeds.length} 个源
          </Text>
          {previewFeeds.slice(0, 8).map((feed) => (
            <Text key={feed.id} type="secondary" style={styles.previewItem}>
              · {feed.title}
              {feed.kind === 'rsshub' ? '（RSSHub）' : ''}
            </Text>
          ))}
          {previewFeeds.length > 8 ? (
            <Text type="secondary" style={styles.previewItem}>
              · 以及另外 {previewFeeds.length - 8} 个…
            </Text>
          ) : null}
        </RNView>
      </ScrollView>

      <RNView
        style={[
          styles.footer,
          {
            paddingBottom: Math.max(insets.bottom, 12),
            backgroundColor: canvasColor,
            borderTopColor: borderColor,
          },
        ]}
      >
        <BouncyButton
          disabled={submitting}
          onPress={() => void finish([])}
          style={styles.skipBtn}
        >
          <Text type="secondary">暂时跳过</Text>
        </BouncyButton>
        <BouncyButton
          disabled={submitting || selected.length === 0}
          onPress={() => void finish()}
          style={[
            styles.primaryBtn,
            {
              backgroundColor: primaryColor,
              opacity: submitting || selected.length === 0 ? 0.5 : 1,
            },
          ]}
        >
          {submitting ? (
            <ActivityIndicator color={onPrimaryColor} />
          ) : (
            <Text style={[styles.primaryText, { color: onPrimaryColor }]}>
              开始阅读（{previewFeeds.length}）
            </Text>
          )}
        </BouncyButton>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12 },
  heroTitle: { fontSize: 26, fontWeight: '700', marginBottom: 8 },
  heroBody: { fontSize: 14, lineHeight: 22, marginBottom: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  card: {
    width: '48%',
    flexGrow: 1,
    minWidth: 150,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 14,
    gap: 6,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  cardBody: { fontSize: 12, lineHeight: 17, minHeight: 34 },
  cardState: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  preview: {
    marginTop: 16,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  previewTitle: { fontSize: 14, fontWeight: '600', marginBottom: 4 },
  previewItem: { fontSize: 12, lineHeight: 18 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  skipBtn: { paddingHorizontal: 8, paddingVertical: 12 },
  primaryBtn: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { fontSize: 15, fontWeight: '700' },
});
