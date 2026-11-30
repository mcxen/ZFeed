import Ionicons from '@expo/vector-icons/Ionicons';
import { Stack, useRouter } from 'expo-router';
import { View as RNView, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Section, SettingItem, SettingOptions } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { ThemedSwitch } from '@/components/ThemedSwitch';
import { useColorScheme } from '@/components/useColorScheme';
import {
  type DoubleTapAction,
  useSettingsStore,
} from '@/store/useSettingsStore';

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
  const {
    enableBrowseHistory,
    autoMarkReadOnOpen,
    autoRefreshOnLaunch,
    articleRetentionDays,
    doubleTapAction,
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
      >
        <RNView style={styles.intro}>
          <Text style={styles.introTitle}>定制你的 RSS 阅读流程</Text>
          <Text type="secondary" style={styles.introBody}>
            控制已读状态同步、启动自动抓取、离线保留周期与正文手势动作。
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
            label="启动时自动刷新当前订阅源"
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
});
