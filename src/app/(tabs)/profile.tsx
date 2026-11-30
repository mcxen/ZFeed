import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, View as RNView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { BottomSheet } from '@/components/overlays/BottomSheet';
import { SheetScrollView } from '@/components/overlays/SheetScrollView';
import { MyProfileScrollView } from '@/components/profile/MyProfileScrollView';
import { Section } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { getSourceProvider } from '@/rss/providers/registry';
import { syncActiveSource } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssAccountStats, SourceAccount } from '@/types/rss';
import { formatRelativeTime } from '@/utils/date';
import { showToast } from '@/utils/toast';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const dividerColor = useThemeColor({}, 'divider');
  const textColor = useThemeColor({}, 'text');

  const accounts = useSourceStore((state) => state.accounts);
  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const setActiveAccount = useSourceStore((state) => state.setActiveAccount);
  const activeAccount =
    accounts.find((item) => item.id === activeAccountId) ?? accounts[0];
  const provider = getSourceProvider(activeAccount?.type ?? 'local');

  const useNativeIOSBottomTabs = useSettingsStore(
    (state) => state.useNativeIOSBottomTabs,
  );
  const visibleTabs = useSettingsStore((state) => state.visibleTabs);
  const showAndroidBottomBar = Platform.OS !== 'ios' || !useNativeIOSBottomTabs;

  const [stats, setStats] = useState<RssAccountStats>({
    feedCount: 0,
    articleCount: 0,
    unreadCount: 0,
    starredCount: 0,
  });
  const [refreshing, setRefreshing] = useState(false);
  const [switcherVisible, setSwitcherVisible] = useState(false);

  const loadStats = useCallback(async () => {
    const nextStats = await rssRepository
      .getAccountStats(activeAccountId)
      .catch(() => ({
        feedCount: 0,
        articleCount: 0,
        unreadCount: 0,
        starredCount: 0,
      }));
    setStats(nextStats);
  }, [activeAccountId]);

  useFocusEffect(
    useCallback(() => {
      void loadStats();
    }, [loadStats]),
  );

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const result = await syncActiveSource(activeAccountId);
      await loadStats();
      showToast(`已同步：新增 ${result.addedOrUpdatedArticles} 篇文章`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : '同步失败');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSwitchAccount = (account: SourceAccount) => {
    setActiveAccount(account.id);
    setSwitcherVisible(false);
    showToast(`已切换至 ${account.name}`);
    void loadStats();
  };

  const menuItems: {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    label: string;
    subtitle: string;
    href: Href;
  }[] = [
    {
      icon: 'star-outline',
      label: '星标文章',
      subtitle: `${stats.starredCount} 篇已收藏文章`,
      href: '/starred' as Href,
    },
    {
      icon: 'time-outline',
      label: '阅读历史',
      subtitle: '查看本地阅读记录与恢复进度',
      href: '/history' as Href,
    },
    {
      icon: 'layers-outline',
      label: '多数据源管理',
      subtitle: `当前：${provider.meta.name}（支持 Feedly / Inoreader）`,
      href: '/sources' as Href,
    },
    {
      icon: 'document-text-outline',
      label: 'OPML 导入与导出',
      subtitle: '迁移订阅源与文件夹分类',
      href: '/opml' as Href,
    },
    {
      icon: 'funnel-outline',
      label: '内容过滤规则',
      subtitle: '屏蔽规则与自定义 RE2 正则表达式',
      href: '/settings/filter' as Href,
    },
    {
      icon: 'settings-outline',
      label: '设置',
      subtitle: '主题、排版引擎、自适应双栏与关于知新',
      href: '/settings' as Href,
    },
  ];

  return (
    <RNView style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />

      <MyProfileScrollView
        cutoutEnabled
        name={activeAccount?.name || '本地离线订阅'}
        loading={false}
        identityLabel={
          activeAccount?.lastSyncedAt
            ? `${provider.meta.name} · 上次同步 ${formatRelativeTime(Math.floor(activeAccount.lastSyncedAt / 1000))}`
            : `${provider.meta.name} · 本地 SQLite 离线存储`
        }
        onOpenIdentity={() => setSwitcherVisible(true)}
        onOpenAccounts={() => setSwitcherVisible(true)}
        onOpenSettings={() => router.push('/settings' as Href)}
        refreshing={refreshing}
        onRefresh={() => void handleRefresh()}
      >
        <RNView style={[styles.statsCard, { backgroundColor: cardColor }]}>
          {[
            { label: '订阅源', value: stats.feedCount },
            { label: '未读', value: stats.unreadCount },
            { label: '星标', value: stats.starredCount },
            { label: '文章', value: stats.articleCount },
          ].map((item) => (
            <RNView key={item.label} style={styles.statCol}>
              <Text style={styles.statValue}>{item.value}</Text>
              <Text type="secondary" style={styles.statLabel}>
                {item.label}
              </Text>
            </RNView>
          ))}
        </RNView>

        <Section title="功能与工具" colorScheme={colorScheme}>
          {menuItems.map((item, index) => (
            <RNView key={item.label}>
              <BouncyButton
                onPress={() => router.push(item.href)}
                style={styles.menuRow}
              >
                <Ionicons name={item.icon} size={20} color={primaryColor} />
                <RNView style={styles.menuCopy}>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                  <Text type="secondary" style={styles.menuSub}>
                    {item.subtitle}
                  </Text>
                </RNView>
                <Ionicons name="chevron-forward" size={18} color={mutedColor} />
              </BouncyButton>
              {index < menuItems.length - 1 && (
                <RNView
                  style={[styles.divider, { backgroundColor: dividerColor }]}
                />
              )}
            </RNView>
          ))}
        </Section>

        <RNView
          style={{
            height: insets.bottom + (showAndroidBottomBar ? 92 : 36),
          }}
        />
      </MyProfileScrollView>

      {showAndroidBottomBar && (
        <RNView
          style={[
            styles.bottomBar,
            {
              backgroundColor: cardColor,
              borderTopColor: dividerColor,
              paddingBottom: Math.max(insets.bottom, 8),
            },
          ]}
        >
          <BouncyButton
            onPress={() => router.replace('/(tabs)' as Href)}
            style={styles.bottomTab}
          >
            <Ionicons name="newspaper-outline" size={20} color={mutedColor} />
            <Text style={[styles.bottomLabel, { color: mutedColor }]}>
              阅读
            </Text>
          </BouncyButton>
          {visibleTabs.includes('subscriptions') && (
            <BouncyButton
              onPress={() => router.replace('/(tabs)/subscriptions' as Href)}
              style={styles.bottomTab}
            >
              <Ionicons name="radio-outline" size={20} color={mutedColor} />
              <Text style={[styles.bottomLabel, { color: mutedColor }]}>
                订阅
              </Text>
            </BouncyButton>
          )}
          <BouncyButton onPress={() => {}} style={styles.bottomTab}>
            <Ionicons name="person" size={20} color={primaryColor} />
            <Text style={[styles.bottomLabel, { color: primaryColor }]}>
              我的
            </Text>
          </BouncyButton>
        </RNView>
      )}

      <BottomSheet
        visible={switcherVisible}
        onClose={() => setSwitcherVisible(false)}
        title="切换 RSS 数据源"
        subtitle="每个数据源拥有独立的离线文章库与已读状态"
      >
        <SheetScrollView contentContainerStyle={styles.sheetBody}>
          {accounts.map((account) => {
            const active = account.id === activeAccountId;
            const info = getSourceProvider(account.type);
            return (
              <BouncyButton
                key={account.id}
                onPress={() => handleSwitchAccount(account)}
                style={[
                  styles.accountOption,
                  {
                    backgroundColor: cardColor,
                    borderColor: active ? primaryColor : dividerColor,
                  },
                ]}
              >
                <RNView style={styles.menuCopy}>
                  <Text style={styles.menuLabel}>{account.name}</Text>
                  <Text type="secondary" style={styles.menuSub}>
                    {info.meta.name}
                    {account.userName ? ` · ${account.userName}` : ''}
                  </Text>
                </RNView>
                <Ionicons
                  name={active ? 'checkmark-circle' : 'ellipse-outline'}
                  size={20}
                  color={active ? primaryColor : mutedColor}
                />
              </BouncyButton>
            );
          })}

          <BouncyButton
            onPress={() => {
              setSwitcherVisible(false);
              router.push('/sources' as Href);
            }}
            style={[styles.manageBtn, { borderColor: dividerColor }]}
          >
            <Ionicons name="add-circle-outline" size={18} color={textColor} />
            <Text style={styles.manageBtnText}>管理或添加云端数据源</Text>
          </BouncyButton>
        </SheetScrollView>
      </BottomSheet>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  statsCard: {
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 14,
    paddingVertical: 14,
    borderRadius: 14,
    flexDirection: 'row',
  },
  statCol: { flex: 1, alignItems: 'center', gap: 4 },
  statValue: { fontSize: 18, fontWeight: '700' },
  statLabel: { fontSize: 12 },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  menuCopy: { flex: 1, gap: 2 },
  menuLabel: { fontSize: 15, fontWeight: '600' },
  menuSub: { fontSize: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 48 },
  bottomBar: {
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
  sheetBody: { padding: 16, paddingBottom: 28, gap: 10 },
  accountOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 12,
  },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  manageBtnText: { fontSize: 14, fontWeight: '600' },
});
