import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import { type Href, Stack, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  View as RNView,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Section } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { getUpdateInfo } from '@/components/UpdateChecker';
import { useColorScheme } from '@/components/useColorScheme';
import { showToast } from '@/utils/toast';
import { getSafeExternalUrl } from '@/utils/url';

const REPOSITORY_URL = 'https://github.com/mcxen/ZFeed';
const UPSTREAM_URL = 'https://github.com/huamurui/zhihu-minus-minus';

export default function AboutScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const dividerColor = useThemeColor({}, 'divider');
  const appVersion = Constants.expoConfig?.version || '0.1.0';
  const [checking, setChecking] = useState(false);
  const [updateText, setUpdateText] = useState('从 GitHub Releases 检查更新');

  const openUrl = (url: string) => {
    const safeUrl = getSafeExternalUrl(url);
    if (safeUrl) {
      void Linking.openURL(safeUrl);
    }
  };

  const handleCheckUpdate = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const info = await getUpdateInfo();
      if (info.updateAvailable) {
        setUpdateText(`发现新版本 ${info.latestVersion}`);
        showToast(`发现新版本 ${info.latestVersion}`);
        const target = info.apkUrl || info.releaseUrl;
        if (target) {
          openUrl(target);
        }
      } else {
        setUpdateText(`当前已为最新版 (${appVersion})`);
        showToast('当前已是最新版本');
      }
    } catch {
      showToast('检查更新失败，请稍后重试');
    } finally {
      setChecking(false);
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: '关于 知新', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
      >
        <RNView style={styles.hero}>
          <Image
            source={require('@/assets/images/app-icons/default.png')}
            style={styles.appIcon}
            accessibilityLabel="知新应用图标"
          />
          <Text style={styles.appName}>知新 · ZFeed</Text>
          <Text type="secondary" style={styles.version}>
            v{appVersion}
          </Text>
          <Text type="secondary" style={styles.tagline}>
            轻量、纯净的多源 RSS 阅读器 · 本地离线 / Feedly / Inoreader
          </Text>
        </RNView>

        <RNView
          style={[
            styles.thanksCard,
            {
              backgroundColor: cardColor,
              borderColor: primaryColor,
            },
          ]}
        >
          <RNView style={styles.thanksHeader}>
            <Ionicons name="heart" size={18} color={primaryColor} />
            <Text style={[styles.thanksTitle, { color: primaryColor }]}>
              致谢与开源传承 (GPL-3.0)
            </Text>
          </RNView>
          <Text style={styles.thanksBody}>
            知新 (ZFeed) 基于开源项目 huamurui/zhihu-minus-minus
            的工程架构与设计系统重构而来，完整保留并传承了其多套阅读主题、原生图文渲染（tiqian-super-mini
            / WebView）、KaTeX 公式、RE2 本地内容过滤、长图/PDF/Markdown
            导出与自适应双栏能力。
          </Text>
          <Text type="secondary" style={styles.thanksSub}>
            谨向原作者 @huamurui 及所有贡献者致以诚挚谢意！本项目严格遵守 GNU
            General Public License v3.0 (GPL-3.0) 开源协议。
          </Text>
          <BouncyButton
            onPress={() => openUrl(UPSTREAM_URL)}
            style={[styles.upstreamLink, { borderColor: dividerColor }]}
          >
            <Ionicons name="logo-github" size={16} color={primaryColor} />
            <Text style={[styles.upstreamLinkText, { color: primaryColor }]}>
              访问上游项目 huamurui/zhihu-minus-minus
            </Text>
            <Ionicons name="open-outline" size={14} color={mutedColor} />
          </BouncyButton>
        </RNView>

        <Section title="项目与更新" colorScheme={colorScheme}>
          <BouncyButton
            onPress={() => openUrl(REPOSITORY_URL)}
            onLongPress={() => {
              void Clipboard.setStringAsync(REPOSITORY_URL);
              showToast('仓库地址已复制');
            }}
            style={styles.row}
          >
            <Ionicons name="logo-github" size={20} color={primaryColor} />
            <RNView style={styles.rowCopy}>
              <Text style={styles.rowTitle}>ZFeed 源码仓库</Text>
              <Text type="secondary" style={styles.rowSub}>
                github.com/mcxen/ZFeed (GPL-3.0)
              </Text>
            </RNView>
            <Ionicons name="open-outline" size={18} color={mutedColor} />
          </BouncyButton>

          <RNView style={[styles.divider, { backgroundColor: dividerColor }]} />

          <BouncyButton
            onPress={() => void handleCheckUpdate()}
            disabled={checking}
            style={styles.row}
          >
            <Ionicons
              name="cloud-download-outline"
              size={20}
              color={primaryColor}
            />
            <RNView style={styles.rowCopy}>
              <Text style={styles.rowTitle}>检查新版本</Text>
              <Text type="secondary" style={styles.rowSub}>
                {updateText}
              </Text>
            </RNView>
            {checking ? (
              <ActivityIndicator size="small" color={primaryColor} />
            ) : (
              <Ionicons name="refresh-outline" size={18} color={mutedColor} />
            )}
          </BouncyButton>

          <RNView style={[styles.divider, { backgroundColor: dividerColor }]} />

          <BouncyButton
            onPress={() => router.push('/releases' as Href)}
            style={styles.row}
          >
            <Ionicons name="list-outline" size={20} color={primaryColor} />
            <RNView style={styles.rowCopy}>
              <Text style={styles.rowTitle}>版本发布记录</Text>
              <Text type="secondary" style={styles.rowSub}>
                查看历史更新日志与架构说明
              </Text>
            </RNView>
            <Ionicons name="chevron-forward" size={18} color={mutedColor} />
          </BouncyButton>
        </Section>

        <Text type="secondary" style={styles.footer}>
          GNU General Public License v3.0 · Built with Expo & React Native
        </Text>
      </ScrollView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 24, paddingBottom: 40 },
  hero: { alignItems: 'center', paddingHorizontal: 24, marginBottom: 24 },
  appIcon: { width: 84, height: 84, borderRadius: 20, marginBottom: 14 },
  appName: { fontSize: 22, fontWeight: 'bold' },
  version: { fontSize: 13, marginTop: 4 },
  tagline: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
  },
  thanksCard: {
    marginHorizontal: 16,
    marginBottom: 20,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  thanksHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  thanksTitle: { fontSize: 15, fontWeight: '700' },
  thanksBody: { fontSize: 13, lineHeight: 20 },
  thanksSub: { fontSize: 12, lineHeight: 18 },
  upstreamLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  upstreamLinkText: { flex: 1, fontSize: 13, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  rowCopy: { flex: 1 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12, marginTop: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 48 },
  footer: { textAlign: 'center', fontSize: 12, marginTop: 12 },
});
