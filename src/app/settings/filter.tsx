import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View as RNView, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { FeedRegexSettings } from '@/components/FeedRegexSettings';
import { Section, SettingItem } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { ThemedSwitch } from '@/components/ThemedSwitch';
import { useColorScheme } from '@/components/useColorScheme';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssArticle } from '@/types/rss';
import { computeFilterStats, type FeedFilterRules } from '@/utils/feedFilter';

export default function FilterSettingsScreen() {
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const tintColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const activeAccountId = useSourceStore((state) => state.activeAccountId);

  const {
    enableLocalFeedFilter,
    filterMode,
    filterShowReason,
    filterBlockSponsored,
    filterBlockEmptyBody,
    filterKeepStarred,
    filterRegexPatterns,
    updateSettings,
  } = useSettingsStore();

  const [sampleArticles, setSampleArticles] = useState<RssArticle[]>([]);

  const loadSample = useCallback(async () => {
    try {
      const items = await rssRepository.queryArticles({
        accountId: activeAccountId,
        filter: 'all',
        limit: 120,
      });
      setSampleArticles(items);
    } catch {
      setSampleArticles([]);
    }
  }, [activeAccountId]);

  useEffect(() => {
    void loadSample();
  }, [loadSample]);

  const rules = useMemo<FeedFilterRules>(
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

  const stats = useMemo(
    () => computeFilterStats(sampleArticles, rules),
    [rules, sampleArticles],
  );
  const ratio = stats.total > 0 ? stats.filtered / stats.total : 0;

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '内容过滤规则', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
      >
        <RNView style={[styles.summaryCard, { backgroundColor: cardColor }]}>
          <Text style={styles.summaryTitle}>
            本地规则即时生效（不修改源数据）
          </Text>
          <Text type="secondary" style={styles.summaryText}>
            最近 {stats.total} 篇缓存文章将过滤 {stats.filtered} 篇（推广{' '}
            {stats.byAd} · 过短 {stats.byQuality} · 正则 {stats.byRegex}）
          </Text>
          {enableLocalFeedFilter && ratio >= 0.7 && stats.total >= 5 && (
            <RNView style={styles.warnRow}>
              <Ionicons name="warning-outline" size={16} color="#d97706" />
              <Text style={styles.warnText}>
                当前规则命中比例较高（{Math.round(ratio * 100)}
                %），请注意避免误伤。
              </Text>
            </RNView>
          )}
        </RNView>

        <Section title="总开关" colorScheme={colorScheme}>
          <SettingItem
            label="启用本地文章过滤"
            icon="funnel-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={enableLocalFeedFilter}
              onValueChange={(value) =>
                updateSettings({ enableLocalFeedFilter: value })
              }
            />
          </SettingItem>
        </Section>

        <Section title="预设过滤规则" colorScheme={colorScheme}>
          <SettingItem
            label="屏蔽推广、赞助及广告追踪内容"
            icon="megaphone-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={filterBlockSponsored}
              onValueChange={(value) =>
                updateSettings({ filterBlockSponsored: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="屏蔽无正文或过短的标题党条目"
            icon="document-text-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={filterBlockEmptyBody}
              onValueChange={(value) =>
                updateSettings({ filterBlockEmptyBody: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="豁免已星标文章"
            icon="star-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={filterKeepStarred}
              onValueChange={(value) =>
                updateSettings({ filterKeepStarred: value })
              }
            />
          </SettingItem>
        </Section>

        <FeedRegexSettings
          patterns={filterRegexPatterns}
          onChange={(patterns) =>
            updateSettings({ filterRegexPatterns: patterns })
          }
          colorScheme={colorScheme}
        />

        <Section title="展示方式" colorScheme={colorScheme}>
          <SettingItem
            label="被过滤条目的处理方式"
            icon="eye-off-outline"
            colorScheme={colorScheme}
          >
            <RNView style={styles.chipRow}>
              <BouncyButton
                onPress={() => updateSettings({ filterMode: 'collapse' })}
                style={[
                  styles.chip,
                  filterMode === 'collapse' && { backgroundColor: tintColor },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    filterMode === 'collapse' && { color: onPrimaryColor },
                  ]}
                >
                  折叠占位
                </Text>
              </BouncyButton>
              <BouncyButton
                onPress={() => updateSettings({ filterMode: 'hide' })}
                style={[
                  styles.chip,
                  filterMode === 'hide' && { backgroundColor: tintColor },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    filterMode === 'hide' && { color: onPrimaryColor },
                  ]}
                >
                  直接隐藏
                </Text>
              </BouncyButton>
            </RNView>
          </SettingItem>

          {filterMode === 'collapse' && (
            <SettingItem
              label="在折叠行显示匹配原因"
              icon="information-circle-outline"
              colorScheme={colorScheme}
            >
              <ThemedSwitch
                value={filterShowReason}
                onValueChange={(value) =>
                  updateSettings({ filterShowReason: value })
                }
              />
            </SettingItem>
          )}
        </Section>
      </ScrollView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 12 },
  summaryCard: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 14,
    borderRadius: 12,
    gap: 4,
  },
  summaryTitle: { fontSize: 14, fontWeight: '600' },
  summaryText: { fontSize: 12, lineHeight: 18 },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  warnText: { fontSize: 12, color: '#d97706', flex: 1 },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  chipText: { fontSize: 12, fontWeight: '600' },
});
