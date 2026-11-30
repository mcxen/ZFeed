import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  View as RNView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { BouncyButton } from '@/components/BouncyButton';
import { Text, useThemeColor } from '@/components/Themed';
import { DEFAULT_INOREADER_BASE_URL } from '@/rss/providers/inoreaderCookieClient';
import {
  isInoreaderLoggedInUrl,
  readInoreaderCookieHeader,
} from '@/rss/providers/inoreaderSession';
import { syncActiveSource, testSourceConnection } from '@/rss/service';
import { saveSourceCredentials, useSourceStore } from '@/store/useSourceStore';
import type { SourceAccount, SourceCredentials } from '@/types/rss';
import { showToast } from '@/utils/toast';
import { getSafeExternalUrl } from '@/utils/url';

export default function InoreaderLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    accountId?: string;
    name?: string;
    baseUrl?: string;
  }>();

  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const mutedColor = useThemeColor({}, 'textSecondary');

  const accounts = useSourceStore((state) => state.accounts);
  const upsertAccount = useSourceStore((state) => state.upsertAccount);
  const setActiveAccount = useSourceStore((state) => state.setActiveAccount);

  const existing = accounts.find((item) => item.id === params.accountId);
  const safeBaseUrl =
    getSafeExternalUrl(
      (
        params.baseUrl ||
        existing?.baseUrl ||
        DEFAULT_INOREADER_BASE_URL
      ).trim(),
    ) || DEFAULT_INOREADER_BASE_URL;
  const loginUrl = `${safeBaseUrl.replace(/\/+$/, '')}/login`;

  const [canFinish, setCanFinish] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusText, setStatusText] = useState(
    '请在网页中登录 Inoreader（支持 Free 账号）',
  );
  const finishingRef = useRef(false);

  const tryCaptureCookies = useCallback(async (): Promise<string | null> => {
    return readInoreaderCookieHeader(safeBaseUrl);
  }, [safeBaseUrl]);

  const handleNavigation = useCallback(
    (nav: WebViewNavigation) => {
      if (isInoreaderLoggedInUrl(nav.url)) {
        setCanFinish(true);
        setStatusText('检测到已离开登录页，可点击下方完成登录');
        void tryCaptureCookies().then((header) => {
          if (header) {
            setCanFinish(true);
            setStatusText('已捕获登录 Cookie，点击完成登录');
          }
        });
      }
    },
    [tryCaptureCookies],
  );

  const finishLogin = async () => {
    if (saving || finishingRef.current) return;
    finishingRef.current = true;
    setSaving(true);
    try {
      const cookieHeader = await tryCaptureCookies();
      if (!cookieHeader) {
        showToast('尚未捕获到登录 Cookie，请确认已登录成功');
        setStatusText('未找到 al Cookie，请完成登录后再试');
        return;
      }

      const accountId = existing?.id || `inoreader-${Date.now()}`;
      const account: SourceAccount = {
        id: accountId,
        type: 'inoreader',
        name: (params.name || existing?.name || '').trim() || '我的 Inoreader',
        baseUrl: safeBaseUrl.replace(/\/+$/, ''),
        authStatus: 'ready',
        createdAt: existing?.createdAt ?? Date.now(),
        lastSyncedAt: existing?.lastSyncedAt,
        subtitle: '网页 Cookie 登录',
      };

      const credentials: SourceCredentials = { cookieHeader };
      const verified = await testSourceConnection(account, credentials);
      const nextAccount: SourceAccount = {
        ...account,
        userName: verified.userName ?? account.userName,
        userEmail: verified.userEmail ?? account.userEmail,
        avatarUrl: verified.avatarUrl ?? account.avatarUrl,
        authStatus: 'ready',
        lastError: null,
      };

      await saveSourceCredentials(accountId, credentials);
      upsertAccount(nextAccount, true);
      setActiveAccount(accountId);
      await syncActiveSource(accountId).catch(() => undefined);
      showToast('Inoreader Cookie 登录成功，已开始同步订阅');
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/sources' as never);
      }
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : '保存 Inoreader 登录态失败',
      );
      setStatusText(
        error instanceof Error ? error.message : '保存失败，请重试',
      );
    } finally {
      setSaving(false);
      finishingRef.current = false;
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{
          title: '登录 Inoreader',
          headerShadowVisible: false,
        }}
      />

      <RNView style={[styles.banner, { backgroundColor: cardColor }]}>
        <Text style={styles.bannerTitle}>网页登录（Free 可用）</Text>
        <Text
          type="secondary"
          style={[styles.bannerBody, { color: mutedColor }]}
        >
          {statusText}
        </Text>
      </RNView>

      <WebView
        source={{ uri: loginUrl }}
        style={styles.webview}
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        setSupportMultipleWindows={false}
        onNavigationStateChange={handleNavigation}
        onLoadEnd={() => {
          void tryCaptureCookies().then((header) => {
            if (header) {
              setCanFinish(true);
              setStatusText('已捕获登录 Cookie，点击完成登录');
            }
          });
        }}
        {...(Platform.OS === 'android'
          ? { domStorageEnabled: true, javaScriptEnabled: true }
          : {})}
      />

      <RNView
        style={[
          styles.footer,
          {
            backgroundColor: cardColor,
            paddingBottom: Math.max(insets.bottom, 12),
          },
        ]}
      >
        <BouncyButton
          onPress={() => void finishLogin()}
          disabled={saving || !canFinish}
          style={[
            styles.finishBtn,
            {
              backgroundColor: primaryColor,
              opacity: saving || !canFinish ? 0.5 : 1,
            },
          ]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={onPrimaryColor} />
          ) : (
            <Text style={[styles.finishText, { color: onPrimaryColor }]}>
              完成登录并同步
            </Text>
          )}
        </BouncyButton>
        <BouncyButton
          onPress={() => {
            setCanFinish(true);
            void finishLogin();
          }}
          disabled={saving}
          style={styles.forceBtn}
        >
          <Text type="secondary" style={styles.forceText}>
            我已登录，强制读取 Cookie
          </Text>
        </BouncyButton>
      </RNView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  banner: {
    marginHorizontal: 12,
    marginTop: 8,
    marginBottom: 8,
    padding: 12,
    borderRadius: 12,
    gap: 4,
  },
  bannerTitle: { fontSize: 14, fontWeight: '600' },
  bannerBody: { fontSize: 12, lineHeight: 18 },
  webview: { flex: 1 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(127,127,127,0.25)',
  },
  finishBtn: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishText: { fontSize: 15, fontWeight: '600' },
  forceBtn: {
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  forceText: { fontSize: 13 },
});
