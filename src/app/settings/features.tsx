import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useRouter } from 'expo-router';
import {
  View as RNView,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Section, SettingItem, SettingOptions } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { ThemedSwitch } from '@/components/ThemedSwitch';
import { useColorScheme } from '@/components/useColorScheme';
import {
  DEFAULT_RSSHUB_INSTANCE,
  normalizeRsshubInstance,
  PUBLIC_RSSHUB_INSTANCES,
} from '@/rss/rsshub';
import {
  type DoubleTapAction,
  useSettingsStore,
} from '@/store/useSettingsStore';
import { showToast } from '@/utils/toast';

const DOUBLE_TAP_ACTIONS: { value: DoubleTapAction; label: string }[] = [
  { value: 'off', label: '关闭' },
  { value: 'star', label: '星标' },
  { value: 'read', label: '已读' },
];

const RETENTION_OPTIONS: { value: string; label: string }[] = [
  { value: '7', label: '7天' },
  { value: '30', label: '30天' },
  { value: '90', label: '90天' },
  { value: '365', label: '1年' },
];

export default function FeatureSettings() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const controlBg = useThemeColor({}, 'controlBackground');
  const borderColor = useThemeColor({}, 'controlBorder');
  const textColor = useThemeColor({}, 'text');
  const primaryColor = useThemeColor({}, 'primary');
  const {
    enableBrowseHistory,
    autoMarkReadOnOpen,
    autoRefreshOnLaunch,
    backgroundSyncEnabled,
    backgroundCacheArticles,
    articleRetentionDays,
    doubleTapAction,
    rsshubInstanceUrl,
    updateSettings,
  } = useSettingsStore();

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '功能与阅读习惯', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <RNView style={styles.intro}>
          <Text style={styles.introTitle}>定制你的 RSS 阅读流程</Text>
          <Text type="secondary" style={styles.introBody}>
            支持本地 RSS、Inoreader 与 Feedly
            在后台异步增量刷新并预缓存未读及指定订阅的文章正文。启动全量抓取、离线保留、RSSHub
            与正文手势可在此调整。
          </Text>
        </RNView>

        <Section title="同步与存储" colorScheme={colorScheme}>
          <SettingItem
            label="打开文章后自动标为已读"
            icon="checkmark-done-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={autoMarkReadOnOpen}
              onValueChange={(value) =>
                updateSettings({ autoMarkReadOnOpen: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="启动时刷新首页文章列表"
            icon="refresh-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={autoRefreshOnLaunch}
              onValueChange={(value) =>
                updateSettings({ autoRefreshOnLaunch: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="后台自动增量刷新订阅"
            icon="sync-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={backgroundSyncEnabled}
              onValueChange={(value) =>
                updateSettings({ backgroundSyncEnabled: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="后台异步缓存文章正文"
            icon="cloud-download-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={backgroundCacheArticles}
              onValueChange={(value) =>
                updateSettings({ backgroundCacheArticles: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="记录本地阅读历史"
            icon="time-outline"
            colorScheme={colorScheme}
          >
            <ThemedSwitch
              value={enableBrowseHistory}
              onValueChange={(value) =>
                updateSettings({ enableBrowseHistory: value })
              }
            />
          </SettingItem>
          <SettingItem
            label="非星标已读保留期"
            icon="archive-outline"
            colorScheme={colorScheme}
          >
            <SettingOptions
              accessibilityLabel="非星标已读保留期"
              options={RETENTION_OPTIONS}
              value={String(articleRetentionDays)}
              onChange={(value) =>
                updateSettings({ articleRetentionDays: Number(value) })
              }
            />
          </SettingItem>
        </Section>

        <Section title="RSSHub" colorScheme={colorScheme}>
          <RNView style={styles.rsshubBlock}>
            <Text style={styles.sheetLabel}>实例地址</Text>
            <TextInput
              value={rsshubInstanceUrl}
              onChangeText={(value) =>
                updateSettings({ rsshubInstanceUrl: value.trim() })
              }
              onBlur={() =>
                updateSettings({
                  rsshubInstanceUrl: normalizeRsshubInstance(rsshubInstanceUrl),
                })
              }
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={DEFAULT_RSSHUB_INSTANCE}
              placeholderTextColor={mutedColor}
              style={[
                styles.sheetInput,
                { color: textColor, backgroundColor: controlBg, borderColor },
              ]}
            />
            <Text type="secondary" style={styles.hint}>
              订阅 `/zhihu/hotlist` 这类路由时会拼到此实例。公共实例见
              docs.rsshub.app。
            </Text>
            <RNView style={styles.chipRow}>
              {PUBLIC_RSSHUB_INSTANCES.slice(0, 4).map((item) => (
                <BouncyButton
                  key={item.url}
                  onPress={() => {
                    updateSettings({ rsshubInstanceUrl: item.url });
                    showToast(`已切换到 ${item.label}`);
                  }}
                  style={[
                    styles.chip,
                    {
                      borderColor:
                        normalizeRsshubInstance(rsshubInstanceUrl) === item.url
                          ? primaryColor
                          : borderColor,
                      backgroundColor: controlBg,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      color:
                        normalizeRsshubInstance(rsshubInstanceUrl) === item.url
                          ? primaryColor
                          : textColor,
                      fontWeight: '600',
                    }}
                  >
                    {item.label}
                  </Text>
                </BouncyButton>
              ))}
            </RNView>
          </RNView>
        </Section>

        <Section title="阅读器交互" colorScheme={colorScheme}>
          <BouncyButton
            onPress={() => router.push('/settings/appearance')}
            accessibilityRole="button"
          >
            <SettingItem
              label="正文排版与主题引擎"
              icon="text-outline"
              colorScheme={colorScheme}
            >
              <Ionicons name="chevron-forward" size={18} color={mutedColor} />
            </SettingItem>
          </BouncyButton>
          <SettingItem
            label="双击正文"
            icon="hand-left-outline"
            colorScheme={colorScheme}
          >
            <SettingOptions
              accessibilityLabel="双击正文"
              options={DOUBLE_TAP_ACTIONS}
              value={doubleTapAction}
              onChange={(value) => updateSettings({ doubleTapAction: value })}
            />
          </SettingItem>
        </Section>
      </ScrollView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 12 },
  intro: { paddingHorizontal: 16, paddingBottom: 14 },
  introTitle: { fontSize: 16, fontWeight: '600', marginBottom: 6 },
  introBody: { fontSize: 13, lineHeight: 20 },
  rsshubBlock: { paddingHorizontal: 16, paddingBottom: 14, gap: 8 },
  sheetLabel: { fontSize: 13, fontWeight: '600' },
  sheetInput: {
    height: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  hint: { fontSize: 12, lineHeight: 18 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
