import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, Stack, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View as RNView, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Section } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { clearInoreaderWebCookies } from '@/rss/providers/inoreaderSession';
import {
  getSourceProvider,
  PLANNED_SOURCE_ROADMAP,
  SOURCE_PROVIDER_LIST,
} from '@/rss/providers/registry';
import { syncActiveSource, USER_FEED_SYNC_OPTIONS } from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import {
  DEFAULT_LOCAL_ACCOUNT_ID,
  deleteSourceCredentials,
  useSourceStore,
} from '@/store/useSourceStore';
import type { RssAccountStats, SourceAccount } from '@/types/rss';
import { formatRelativeTime } from '@/utils/date';
import { showToast } from '@/utils/toast';

function getProviderIcon(
  type: SourceAccount['type'],
): React.ComponentProps<typeof Ionicons>['name'] {
  if (type === 'feedly') return 'leaf-outline';
  if (type === 'inoreader') return 'cloud-outline';
  return 'folder-open-outline';
}

export default function SourcesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const dangerColor = useThemeColor({}, 'danger');
  const dividerColor = useThemeColor({}, 'divider');

  const accounts = useSourceStore((state) => state.accounts);
  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const setActiveAccount = useSourceStore((state) => state.setActiveAccount);
  const removeAccount = useSourceStore((state) => state.removeAccount);

  const [statsById, setStatsById] = useState<Record<string, RssAccountStats>>(
    {},
  );
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const refreshStats = useCallback(async () => {
    const entries = await Promise.all(
      accounts.map(async (account) => {
        const stats = await rssRepository
          .getAccountStats(account.id)
          .catch(() => ({
            feedCount: 0,
            articleCount: 0,
            unreadCount: 0,
            starredCount: 0,
          }));
        return [account.id, stats] as const;
      }),
    );
    setStatsById(Object.fromEntries(entries));
  }, [accounts]);

  useFocusEffect(
    useCallback(() => {
      void refreshStats();
    }, [refreshStats]),
  );

  const handleSelectAccount = async (account: SourceAccount) => {
    setActiveAccount(account.id);
    if (account.type === 'local') {
      // 本地默认源改由兴趣引导完成，这里不再自动灌入。
    }
    showToast(`已切换数据源：${account.name}`);
    void refreshStats();
  };

  const handleSyncAccount = async (account: SourceAccount) => {
    if (syncingId) return;
    setSyncingId(account.id);
    try {
      const result = await syncActiveSource(account.id, USER_FEED_SYNC_OPTIONS);
      await refreshStats();
      showToast(
        result.failedFeeds > 0
          ? `同步完成：新增 ${result.addedOrUpdatedArticles} 篇，${result.failedFeeds} 个源失败`
          : `同步完成：共更新 ${result.addedOrUpdatedArticles} 篇文章`,
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : '同步失败，请检查网络或凭证',
      );
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteAccount = (account: SourceAccount) => {
    if (account.id === DEFAULT_LOCAL_ACCOUNT_ID) return;
    Alert.alert(
      '移除同步数据源',
      `将删除「${account.name}」在本机的订阅缓存与安全凭证（不会影响云端账号数据）。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '移除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await rssRepository.clearAccountData(account.id);
              await deleteSourceCredentials(account.id);
              if (account.type === 'inoreader') {
                await clearInoreaderWebCookies(account.baseUrl).catch(
                  () => undefined,
                );
              }
              removeAccount(account.id);
              showToast('已移除数据源');
            })();
          },
        },
      ],
    );
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '多数据源管理', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
      >
        <RNView style={[styles.banner, { backgroundColor: cardColor }]}>
          <Text style={styles.bannerTitle}>本地优先 · 多源无缝切换</Text>
          <Text type="secondary" style={styles.bannerBody}>
            默认启用本地离线 RSS 引擎（SQLite 持久化）；也可添加 Feedly，或用
            Inoreader 网页登录（Free）/ Token（Pro），随时切换与同步。
          </Text>
        </RNView>

        <Section title="已配置的数据源" colorScheme={colorScheme}>
          {accounts.map((account, index) => {
            const isActive = account.id === activeAccountId;
            const stats = statsById[account.id];
            const provider = getSourceProvider(account.type);
            return (
              <RNView key={account.id}>
                <BouncyButton
                  onPress={() => void handleSelectAccount(account)}
                  style={styles.accountRow}
                >
                  <RNView
                    style={[
                      styles.iconWrap,
                      {
                        backgroundColor: isActive
                          ? `${primaryColor}1A`
                          : 'transparent',
                      },
                    ]}
                  >
                    <Ionicons
                      name={getProviderIcon(account.type)}
                      size={22}
                      color={isActive ? primaryColor : mutedColor}
                    />
                  </RNView>

                  <RNView style={styles.accountBody}>
                    <RNView style={styles.accountTitleRow}>
                      <Text style={styles.accountTitle}>{account.name}</Text>
                      <RNView
                        style={[
                          styles.badge,
                          {
                            backgroundColor: isActive
                              ? primaryColor
                              : `${mutedColor}22`,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.badgeText,
                            { color: isActive ? onPrimaryColor : mutedColor },
                          ]}
                        >
                          {isActive ? '当前使用' : provider.meta.name}
                        </Text>
                      </RNView>
                    </RNView>

                    <Text type="secondary" style={styles.accountMeta}>
                      {stats
                        ? `${stats.feedCount} 订阅源 · ${stats.unreadCount} 未读 · ${stats.articleCount} 篇`
                        : provider.meta.name}
                    </Text>
                    <Text type="secondary" style={styles.accountSub}>
                      {account.lastSyncedAt
                        ? `上次同步：${formatRelativeTime(Math.floor(account.lastSyncedAt / 1000))}`
                        : '尚未同步'}
                      {account.authStatus === 'needs_auth'
                        ? ' · 凭证需更新'
                        : ''}
                    </Text>

                    <RNView style={styles.accountActions}>
                      <BouncyButton
                        onPress={() => void handleSyncAccount(account)}
                        style={[styles.smallBtn, { borderColor: dividerColor }]}
                      >
                        <Text style={{ fontSize: 12, color: primaryColor }}>
                          {syncingId === account.id ? '同步中…' : '立即同步'}
                        </Text>
                      </BouncyButton>

                      {account.type !== 'local' && (
                        <>
                          <BouncyButton
                            onPress={() =>
                              router.push(
                                `/sources/configure?provider=${account.type}&accountId=${encodeURIComponent(account.id)}` as Href,
                              )
                            }
                            style={[
                              styles.smallBtn,
                              { borderColor: dividerColor },
                            ]}
                          >
                            <Text style={{ fontSize: 12 }}>编辑凭证</Text>
                          </BouncyButton>
                          {account.id !== DEFAULT_LOCAL_ACCOUNT_ID && (
                            <BouncyButton
                              onPress={() => handleDeleteAccount(account)}
                              style={[
                                styles.smallBtn,
                                { borderColor: dividerColor },
                              ]}
                            >
                              <Text
                                style={{ fontSize: 12, color: dangerColor }}
                              >
                                移除
                              </Text>
                            </BouncyButton>
                          )}
                        </>
                      )}
                    </RNView>
                  </RNView>
                </BouncyButton>
                {index < accounts.length - 1 && (
                  <RNView
                    style={[styles.divider, { backgroundColor: dividerColor }]}
                  />
                )}
              </RNView>
            );
          })}
        </Section>

        <Section title="添加云端 RSS 数据源" colorScheme={colorScheme}>
          {SOURCE_PROVIDER_LIST.filter((p) => p.type !== 'local').map(
            (provider, index, arr) => (
              <RNView key={provider.type}>
                <BouncyButton
                  onPress={() =>
                    router.push(
                      `/sources/configure?provider=${provider.type}` as Href,
                    )
                  }
                  style={styles.addRow}
                >
                  <Ionicons
                    name={getProviderIcon(provider.type)}
                    size={22}
                    color={primaryColor}
                  />
                  <RNView style={styles.addBody}>
                    <Text style={styles.addTitle}>连接 {provider.name}</Text>
                    <Text type="secondary" style={styles.addDesc}>
                      {provider.description}
                    </Text>
                  </RNView>
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={mutedColor}
                  />
                </BouncyButton>
                {index < arr.length - 1 && (
                  <RNView
                    style={[styles.divider, { backgroundColor: dividerColor }]}
                  />
                )}
              </RNView>
            ),
          )}
        </Section>

        <Section title="后续接入规划" colorScheme={colorScheme}>
          {PLANNED_SOURCE_ROADMAP.map((item, index) => (
            <RNView key={item.id}>
              <RNView style={styles.roadmapRow}>
                <RNView style={styles.addBody}>
                  <Text style={styles.roadmapTitle}>{item.name}</Text>
                  <Text type="secondary" style={styles.addDesc}>
                    {item.description}
                  </Text>
                </RNView>
                <RNView
                  style={[styles.badge, { backgroundColor: `${mutedColor}20` }]}
                >
                  <Text style={[styles.badgeText, { color: mutedColor }]}>
                    规划中
                  </Text>
                </RNView>
              </RNView>
              {index < PLANNED_SOURCE_ROADMAP.length - 1 && (
                <RNView
                  style={[styles.divider, { backgroundColor: dividerColor }]}
                />
              )}
            </RNView>
          ))}
        </Section>
      </ScrollView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 12 },
  banner: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 14,
    borderRadius: 12,
    gap: 4,
  },
  bannerTitle: { fontSize: 15, fontWeight: '600' },
  bannerBody: { fontSize: 12, lineHeight: 18 },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountBody: { flex: 1, gap: 4 },
  accountTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accountTitle: { fontSize: 15, fontWeight: '600' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  accountMeta: { fontSize: 12 },
  accountSub: { fontSize: 12 },
  accountActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  addBody: { flex: 1, gap: 2 },
  addTitle: { fontSize: 15, fontWeight: '600' },
  addDesc: { fontSize: 12, lineHeight: 17 },
  roadmapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  roadmapTitle: { fontSize: 14, fontWeight: '600' },
});
