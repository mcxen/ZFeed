import Ionicons from '@expo/vector-icons/Ionicons';
import {
  type Href,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  View as RNView,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import {
  ANDROID_FLOATING_TAB_CLEARANCE,
  AndroidFloatingTabBar,
  shouldShowAndroidFloatingTabBar,
} from '@/components/home/AndroidFloatingTabBar';
import { ActionSheet } from '@/components/overlays/ActionSheet';
import { BottomSheet } from '@/components/overlays/BottomSheet';
import { SheetScrollView } from '@/components/overlays/SheetScrollView';
import { PullToRefresh } from '@/components/PullToRefresh';
import { Section } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { UnreadBadge } from '@/components/UnreadBadge';
import { useColorScheme } from '@/components/useColorScheme';
import { searchCuratedFeeds } from '@/rss/defaultFeeds';
import { normalizeFeedUrl, resolveSafeHttpUrl } from '@/rss/parser';
import { getSourceProvider } from '@/rss/providers/registry';
import {
  isOfficialRsshubUrl,
  normalizeRsshubInstance,
  remapOfficialRsshubFeed,
  resolveUserFeedInput,
} from '@/rss/rsshub';
import {
  cacheSingleFeed,
  markFeedOrAllRead,
  setFeedOfflineCache,
  subscribeFeed,
  syncActiveSource,
  syncSingleFeed,
  USER_FEED_SYNC_OPTIONS,
  unsubscribeFeed,
} from '@/rss/service';
import { rssRepository } from '@/storage/rssRepository';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';
import type { RssFeed } from '@/types/rss';
import { formatRelativeTime } from '@/utils/date';
import { showToast } from '@/utils/toast';

export default function SubscriptionsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ subscribeUrl?: string }>();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const controlBg = useThemeColor({}, 'controlBackground');
  const borderColor = useThemeColor({}, 'controlBorder');
  const dividerColor = useThemeColor({}, 'divider');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const dangerColor = useThemeColor({}, 'danger');

  const accounts = useSourceStore((state) => state.accounts);
  const activeAccountId = useSourceStore((state) => state.activeAccountId);
  const activeAccount =
    accounts.find((item) => item.id === activeAccountId) ?? accounts[0];

  const rsshubInstanceUrl = useSettingsStore(
    (state) => state.rsshubInstanceUrl,
  );
  const useNativeIOSBottomTabs = useSettingsStore(
    (state) => state.useNativeIOSBottomTabs,
  );
  const showAndroidBottomBar = shouldShowAndroidFloatingTabBar(
    useNativeIOSBottomTabs,
  );

  const [feeds, setFeeds] = useState<RssFeed[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [addVisible, setAddVisible] = useState(false);
  const [presetsVisible, setPresetsVisible] = useState(false);
  const [feedUrlInput, setFeedUrlInput] = useState('');
  const [folderInput, setFolderInput] = useState('常规订阅');
  const [presetQuery, setPresetQuery] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [menuFeed, setMenuFeed] = useState<RssFeed | null>(null);

  const loadFeeds = useCallback(async () => {
    if (activeAccount?.type === 'local') {
      const needsOnboarding = await rssRepository.needsLocalFeedOnboarding(
        activeAccount.id,
      );
      if (needsOnboarding) {
        router.push('/onboarding/feeds' as Href);
        return;
      }
    }
    const items = await rssRepository.listFeeds(activeAccountId);
    setFeeds(items);
  }, [activeAccount?.id, activeAccount?.type, activeAccountId, router]);

  useFocusEffect(
    useCallback(() => {
      void loadFeeds();
    }, [loadFeeds]),
  );

  useEffect(() => {
    if (
      typeof params.subscribeUrl === 'string' &&
      params.subscribeUrl.trim().length > 0
    ) {
      setFeedUrlInput(params.subscribeUrl.trim());
      setAddVisible(true);
    }
  }, [params.subscribeUrl]);

  const handleSyncAll = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const result = await syncActiveSource(
        activeAccountId,
        USER_FEED_SYNC_OPTIONS,
      );
      await loadFeeds();
      showToast(
        result.failedFeeds > 0
          ? `同步完成：新增 ${result.addedOrUpdatedArticles} 篇，${result.failedFeeds} 个源失败`
          : `已同步：共新增 ${result.addedOrUpdatedArticles} 篇文章`,
      );
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : '同步失败，请稍后重试',
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubscribe = async (url: string, folder?: string) => {
    if (submitting) return;
    const resolved = resolveUserFeedInput(url, rsshubInstanceUrl);
    if (!resolved) {
      showToast('请输入有效的 RSS 链接或 RSSHub 路由（如 /zhihu/hotlist）');
      return;
    }
    setSubmitting(true);
    try {
      const feed = await subscribeFeed(
        {
          url: resolved,
          folderName: folder?.trim() || '常规订阅',
        },
        activeAccountId,
      );
      await loadFeeds();
      setAddVisible(false);
      setPresetsVisible(false);
      setFeedUrlInput('');
      showToast(`已订阅「${feed.title}」`);
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : '订阅失败，请确认地址可访问',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const curatedResults = useMemo(
    () => searchCuratedFeeds(presetQuery, rsshubInstanceUrl),
    [presetQuery, rsshubInstanceUrl],
  );

  const officialRsshub = isOfficialRsshubUrl(
    normalizeRsshubInstance(rsshubInstanceUrl),
  );
  const openRsshubSettings = () => {
    setPresetsVisible(false);
    setMenuFeed(null);
    router.push('/settings/features' as Href);
  };
  const replacementUrl =
    menuFeed && activeAccount?.type === 'local'
      ? remapOfficialRsshubFeed(menuFeed.url, rsshubInstanceUrl)
      : null;

  const handleReplaceRsshub = (feed: RssFeed, url: string) => {
    Alert.alert(
      '更换此订阅的 RSSHub 实例',
      `更换为 ${new URL(url).origin}，保留已有文章和设置。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '更换',
          onPress: () => {
            void (async () => {
              try {
                await rssRepository.replaceFeedEndpoint(
                  activeAccountId,
                  feed.id,
                  feed.url,
                  url,
                );
                await loadFeeds();
                showToast('已更换实例，可立即同步此订阅');
              } catch (error) {
                showToast(
                  error instanceof Error ? error.message : '更换实例失败',
                );
              }
            })();
          },
        },
      ],
    );
  };

  const handleDeleteFeed = (feed: RssFeed) => {
    Alert.alert(
      '取消订阅',
      `确定取消订阅「${feed.title}」并清除其离线缓存文章？`,
      [
        { text: '保留', style: 'cancel' },
        {
          text: '取消订阅',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                await unsubscribeFeed(feed, activeAccountId);
                await loadFeeds();
                showToast(`已取消订阅「${feed.title}」`);
              } catch (error) {
                showToast(
                  error instanceof Error ? error.message : '取消订阅失败',
                );
              }
            })();
          },
        },
      ],
    );
  };

  const groupedFeeds = useMemo(() => {
    const map = new Map<string, RssFeed[]>();
    for (const feed of feeds) {
      const folder = feed.folderName || '未分组';
      const bucket = map.get(folder) ?? [];
      bucket.push(feed);
      map.set(folder, bucket);
    }
    return [...map.entries()];
  }, [feeds]);

  const subscribedUrls = useMemo(
    () => new Set(feeds.map((feed) => normalizeFeedUrl(feed.url))),
    [feeds],
  );

  const totalUnread = useMemo(
    () => feeds.reduce((sum, item) => sum + (item.unreadCount ?? 0), 0),
    [feeds],
  );

  const providerInfo = getSourceProvider(activeAccount?.type ?? 'local');

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <RNView
        style={[
          styles.header,
          { paddingTop: insets.top + 8, borderBottomColor: dividerColor },
        ]}
      >
        <RNView>
          <Text style={styles.headerTitle}>订阅源</Text>
          <Text type="secondary" style={styles.headerSub}>
            {activeAccount?.name} · {feeds.length} 个源 · {totalUnread} 未读
          </Text>
        </RNView>
        <RNView style={styles.headerActions}>
          <BouncyButton
            accessibilityLabel="添加 RSS 订阅源"
            onPress={() => setAddVisible(true)}
            style={[styles.iconButton, { backgroundColor: primaryColor }]}
          >
            <Ionicons name="add" size={20} color={onPrimaryColor} />
          </BouncyButton>
          <BouncyButton
            accessibilityLabel="数据源切换"
            onPress={() => router.push('/sources' as Href)}
            style={[styles.iconButton, { backgroundColor: cardColor }]}
          >
            <Ionicons name="layers-outline" size={18} color={textColor} />
          </BouncyButton>
        </RNView>
      </RNView>

      <RNView style={{ flex: 1 }}>
        <PullToRefresh
          refreshing={refreshing}
          onRefresh={() => void handleSyncAll()}
          indicatorTop={12}
          backgroundColor={canvasColor}
          indicatorColor={primaryColor}
          indicatorTrackColor={borderColor}
        >
          <ScrollView
            contentContainerStyle={{
              paddingTop: 12,
              paddingBottom:
                insets.bottom +
                (showAndroidBottomBar ? ANDROID_FLOATING_TAB_CLEARANCE : 24),
            }}
          >
            <RNView style={[styles.sourceCard, { backgroundColor: cardColor }]}>
              <RNView style={styles.sourceInfo}>
                <Text style={styles.sourceTitle}>
                  当前模式：{providerInfo.meta.name}
                </Text>
                <Text type="secondary" style={styles.sourceDesc}>
                  {activeAccount?.lastSyncedAt
                    ? `最近同步 ${formatRelativeTime(Math.floor(activeAccount.lastSyncedAt / 1000))}`
                    : '下拉列表或点击右侧按钮同步全部订阅'}
                </Text>
              </RNView>
              <BouncyButton
                onPress={() => void handleSyncAll()}
                style={[
                  styles.syncBtn,
                  { backgroundColor: `${primaryColor}16` },
                ]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={primaryColor} />
                ) : (
                  <Text style={[styles.syncBtnText, { color: primaryColor }]}>
                    全部刷新
                  </Text>
                )}
              </BouncyButton>
            </RNView>

            <RNView style={styles.quickRow}>
              <BouncyButton
                onPress={() => setAddVisible(true)}
                style={[styles.quickBtn, { backgroundColor: cardColor }]}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={18}
                  color={primaryColor}
                />
                <Text style={styles.quickText}>添加链接</Text>
              </BouncyButton>

              <BouncyButton
                onPress={() => setPresetsVisible(true)}
                style={[styles.quickBtn, { backgroundColor: cardColor }]}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={18}
                  color={primaryColor}
                />
                <Text style={styles.quickText}>精选源库</Text>
              </BouncyButton>

              <BouncyButton
                onPress={() => router.push('/opml' as Href)}
                style={[styles.quickBtn, { backgroundColor: cardColor }]}
              >
                <Ionicons
                  name="document-text-outline"
                  size={18}
                  color={primaryColor}
                />
                <Text style={styles.quickText}>OPML</Text>
              </BouncyButton>
            </RNView>

            {groupedFeeds.length === 0 ? (
              <RNView style={styles.emptyBox}>
                <Ionicons name="logo-rss" size={40} color={mutedColor} />
                <Text style={styles.emptyTitle}>还没有任何 RSS 订阅</Text>
                <Text type="secondary" style={styles.emptySub}>
                  可打开「精选源库」搜索知乎/B站等 RSSHub 路由，或手动添加链接 /
                  OPML。本地模式首次也可重新进入兴趣引导。
                </Text>
                <BouncyButton
                  onPress={() => router.push('/onboarding/feeds' as Href)}
                  style={[
                    styles.quickBtn,
                    { backgroundColor: `${primaryColor}16`, marginTop: 8 },
                  ]}
                >
                  <Text style={{ color: primaryColor, fontWeight: '600' }}>
                    打开兴趣引导
                  </Text>
                </BouncyButton>
              </RNView>
            ) : (
              groupedFeeds.map(([folder, folderFeeds]) => (
                <Section
                  key={folder}
                  title={`${folder} (${folderFeeds.length})`}
                  colorScheme={colorScheme}
                >
                  {folderFeeds.map((feed, index) => (
                    <RNView key={feed.id}>
                      <BouncyButton
                        onPress={() =>
                          router.push(
                            `/feed/${encodeURIComponent(feed.id)}` as Href,
                          )
                        }
                        onLongPress={() => setMenuFeed(feed)}
                        style={styles.feedRow}
                      >
                        <RNView
                          style={[
                            styles.feedAvatar,
                            { backgroundColor: `${primaryColor}16` },
                          ]}
                        >
                          <Text
                            style={[
                              styles.feedAvatarText,
                              { color: primaryColor },
                            ]}
                          >
                            {feed.title.trim().slice(0, 1).toUpperCase() || 'R'}
                          </Text>
                        </RNView>

                        <RNView style={styles.feedCopy}>
                          <RNView style={styles.feedTitleRow}>
                            <Text
                              style={[styles.feedTitle, { flexShrink: 1 }]}
                              numberOfLines={1}
                            >
                              {feed.title}
                            </Text>
                            {feed.offlineCache ? (
                              <Ionicons
                                name="cloud-done-outline"
                                size={14}
                                color={primaryColor}
                              />
                            ) : null}
                          </RNView>
                          <Text
                            type="secondary"
                            style={[
                              styles.feedMeta,
                              feed.lastError
                                ? { color: dangerColor }
                                : undefined,
                            ]}
                            numberOfLines={1}
                          >
                            {feed.lastError
                              ? `上次拉取异常：${feed.lastError}`
                              : feed.description || feed.url}
                          </Text>
                        </RNView>

                        <UnreadBadge
                          count={feed.unreadCount ?? 0}
                          placement="inline"
                        />

                        <BouncyButton
                          accessibilityLabel={`${feed.title} 更多操作`}
                          onPress={() => setMenuFeed(feed)}
                          style={styles.moreBtn}
                        >
                          <Ionicons
                            name="ellipsis-horizontal"
                            size={18}
                            color={mutedColor}
                          />
                        </BouncyButton>
                      </BouncyButton>
                      {index < folderFeeds.length - 1 && (
                        <RNView
                          style={[
                            styles.divider,
                            { backgroundColor: dividerColor },
                          ]}
                        />
                      )}
                    </RNView>
                  ))}
                </Section>
              ))
            )}
          </ScrollView>
        </PullToRefresh>
      </RNView>

      <BottomSheet
        visible={addVisible}
        onClose={() => setAddVisible(false)}
        title="添加 RSS / RSSHub"
        subtitle={`支持 RSS 链接、网页发现，或 RSSHub 路由（当前实例 ${normalizeRsshubInstance(rsshubInstanceUrl)}）`}
      >
        <SheetScrollView
          contentContainerStyle={styles.sheetBody}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sheetLabel}>订阅地址 / RSSHub 路由</Text>
          <TextInput
            value={feedUrlInput}
            onChangeText={setFeedUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://…/feed.xml 或 /zhihu/hotlist"
            placeholderTextColor={mutedColor}
            style={[
              styles.sheetInput,
              { color: textColor, backgroundColor: controlBg, borderColor },
            ]}
          />
          <Text type="secondary" style={styles.sheetHint}>
            以 / 开头会自动拼到 RSSHub 实例。可在设置里更换公共或自建实例。
          </Text>

          <Text style={styles.sheetLabel}>分组名称</Text>
          <TextInput
            value={folderInput}
            onChangeText={setFolderInput}
            placeholder="例如：技术博客 / 科技新闻"
            placeholderTextColor={mutedColor}
            style={[
              styles.sheetInput,
              { color: textColor, backgroundColor: controlBg, borderColor },
            ]}
          />

          <BouncyButton
            disabled={submitting || !feedUrlInput.trim()}
            onPress={() =>
              void handleSubscribe(feedUrlInput.trim(), folderInput)
            }
            style={[
              styles.submitBtn,
              {
                backgroundColor: primaryColor,
                opacity: submitting || !feedUrlInput.trim() ? 0.55 : 1,
              },
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={onPrimaryColor} />
            ) : (
              <Text style={[styles.submitText, { color: onPrimaryColor }]}>
                解析并添加订阅
              </Text>
            )}
          </BouncyButton>
        </SheetScrollView>
      </BottomSheet>

      <BottomSheet
        visible={presetsVisible}
        onClose={() => {
          setPresetsVisible(false);
          setPresetQuery('');
        }}
        title="搜索与管理精选源"
        subtitle="含普通 RSS 与 RSSHub 热门路由，可按关键词筛选"
      >
        <SheetScrollView
          contentContainerStyle={styles.sheetBody}
          keyboardShouldPersistTaps="handled"
        >
          <TextInput
            value={presetQuery}
            onChangeText={setPresetQuery}
            placeholder="搜索：知乎、B站、GitHub、少数派…"
            placeholderTextColor={mutedColor}
            style={[
              styles.sheetInput,
              { color: textColor, backgroundColor: controlBg, borderColor },
            ]}
          />
          <Text type="secondary" style={styles.sheetHint}>
            RSSHub 实例：{normalizeRsshubInstance(rsshubInstanceUrl)}
          </Text>
          {officialRsshub ? (
            <BouncyButton onPress={openRsshubSettings}>
              <Text type="secondary" style={styles.sheetHint}>
                RSSHub 官方实例仅供测试。配置自己的实例后可添加这些精选源。
              </Text>
            </BouncyButton>
          ) : null}
          {curatedResults.map((preset) => {
            const resolved = preset.resolvedUrl;
            const added = Boolean(
              resolved && subscribedUrls.has(normalizeFeedUrl(resolved)),
            );
            return (
              <RNView
                key={preset.id}
                style={[styles.presetCard, { backgroundColor: cardColor }]}
              >
                <RNView style={styles.presetCopy}>
                  <Text style={styles.presetTitle}>
                    {preset.title}
                    {preset.kind === 'rsshub' ? ' · RSSHub' : ''}
                  </Text>
                  <Text type="secondary" style={styles.presetMeta}>
                    {preset.folderName} · {preset.description}
                  </Text>
                </RNView>
                <BouncyButton
                  disabled={!resolved || added || submitting}
                  onPress={() =>
                    void handleSubscribe(resolved, preset.folderName)
                  }
                  style={[
                    styles.presetBtn,
                    {
                      backgroundColor:
                        !resolved || added ? `${mutedColor}25` : primaryColor,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '600',
                      color: !resolved || added ? mutedColor : onPrimaryColor,
                    }}
                  >
                    {!resolved ? '需配置' : added ? '已订阅' : '订阅'}
                  </Text>
                </BouncyButton>
              </RNView>
            );
          })}
        </SheetScrollView>
      </BottomSheet>

      <ActionSheet
        visible={Boolean(menuFeed)}
        onClose={() => setMenuFeed(null)}
        title={menuFeed?.title ?? '订阅操作'}
        subtitle={menuFeed?.url}
        options={
          menuFeed
            ? [
                {
                  key: 'refresh',
                  icon: 'refresh-outline',
                  label: '立即同步此订阅源',
                  onPress: async () => {
                    try {
                      const added = await syncSingleFeed(
                        menuFeed,
                        activeAccountId,
                      );
                      await loadFeeds();
                      showToast(`同步完成：新增 ${added} 篇`);
                    } catch (error) {
                      await loadFeeds();
                      showToast(
                        error instanceof Error ? error.message : '同步失败',
                      );
                    }
                  },
                },
                ...(activeAccount?.type === 'local' &&
                isOfficialRsshubUrl(menuFeed.url)
                  ? [
                      {
                        key: 'rsshub-instance',
                        icon: 'settings-outline' as const,
                        label: replacementUrl
                          ? '更换为已配置的 RSSHub 实例'
                          : '配置 RSSHub 实例',
                        onPress: () => {
                          if (replacementUrl)
                            handleReplaceRsshub(menuFeed, replacementUrl);
                          else openRsshubSettings();
                        },
                      },
                    ]
                  : []),
                {
                  key: 'cache-now',
                  icon: 'cloud-download-outline',
                  label: '立即缓存此订阅（最近 20 篇）',
                  onPress: () => {
                    const target = menuFeed;
                    showToast(`正在后台缓存「${target.title}」…`);
                    void cacheSingleFeed(target, activeAccountId)
                      .then(async (res) => {
                        await loadFeeds();
                        showToast(
                          res.cachedArticles > 0
                            ? `已缓存 ${res.cachedArticles} 篇文章`
                            : '暂无需要缓存的新文章',
                        );
                      })
                      .catch((error) => {
                        showToast(
                          error instanceof Error ? error.message : '缓存失败',
                        );
                      });
                  },
                },
                {
                  key: 'toggle-offline-cache',
                  icon: menuFeed.offlineCache
                    ? 'cloud-done-outline'
                    : 'bookmark-outline',
                  label: menuFeed.offlineCache
                    ? '关闭后台自动离线缓存'
                    : '开启后台自动离线缓存',
                  onPress: async () => {
                    const nextEnabled = !menuFeed.offlineCache;
                    await setFeedOfflineCache(
                      menuFeed,
                      nextEnabled,
                      activeAccountId,
                    );
                    await loadFeeds();
                    showToast(
                      nextEnabled
                        ? `已为「${menuFeed.title}」开启后台离线缓存`
                        : `已关闭「${menuFeed.title}」后台离线缓存`,
                    );
                  },
                },
                {
                  key: 'mark-read',
                  icon: 'checkmark-done-outline',
                  label: '将此源全部标为已读',
                  onPress: async () => {
                    await markFeedOrAllRead(
                      { feedId: menuFeed.id },
                      activeAccountId,
                    );
                    await loadFeeds();
                    showToast('已全部标为已读');
                  },
                },
                ...(resolveSafeHttpUrl(menuFeed.siteUrl || menuFeed.url)
                  ? [
                      {
                        key: 'open-site',
                        icon: 'open-outline' as const,
                        label: '访问源站主页',
                        onPress: () => {
                          const targetUrl = resolveSafeHttpUrl(
                            menuFeed.siteUrl || menuFeed.url,
                          );
                          if (targetUrl) void Linking.openURL(targetUrl);
                        },
                      },
                    ]
                  : []),
                {
                  key: 'unsubscribe',
                  icon: 'trash-outline',
                  label: '取消订阅',
                  destructive: true,
                  onPress: () => handleDeleteFeed(menuFeed),
                },
              ]
            : []
        }
      />
      {showAndroidBottomBar ? (
        <AndroidFloatingTabBar active="subscriptions" />
      ) : null}
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { fontSize: 22, fontWeight: '700' },
  headerSub: { fontSize: 12, marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceCard: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  sourceInfo: { flex: 1, gap: 3 },
  sourceTitle: { fontSize: 14, fontWeight: '600' },
  sourceDesc: { fontSize: 12 },
  syncBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  syncBtnText: { fontSize: 12, fontWeight: '600' },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  quickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
  },
  quickText: { fontSize: 13, fontWeight: '600' },
  emptyBox: {
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingVertical: 48,
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '600' },
  emptySub: { fontSize: 13, lineHeight: 20, textAlign: 'center' },
  feedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  feedAvatar: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedAvatarText: { fontSize: 16, fontWeight: '700' },
  feedCopy: { flex: 1, gap: 2 },
  feedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  feedTitle: { fontSize: 15, fontWeight: '600' },
  feedMeta: { fontSize: 12 },
  moreBtn: { padding: 6 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 64 },
  sheetBody: { padding: 16, paddingBottom: 28, gap: 12 },
  sheetLabel: { fontSize: 13, fontWeight: '600' },
  sheetHint: { fontSize: 12, lineHeight: 18, marginTop: -4 },
  sheetInput: {
    height: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  submitBtn: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  submitText: { fontSize: 15, fontWeight: '600' },
  presetCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    gap: 10,
  },
  presetCopy: { flex: 1, gap: 2 },
  presetTitle: { fontSize: 14, fontWeight: '600' },
  presetMeta: { fontSize: 12 },
  presetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
});
