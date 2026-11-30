import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  View as RNView,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { Section } from '@/components/SettingItem';
import { Text, useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { clearInoreaderWebCookies } from '@/rss/providers/inoreaderSession';
import { getSourceProvider } from '@/rss/providers/registry';
import { syncActiveSource, testSourceConnection } from '@/rss/service';
import {
  loadSourceCredentials,
  saveSourceCredentials,
  useSourceStore,
} from '@/store/useSourceStore';
import type {
  SourceAccount,
  SourceCredentials,
  SourceProviderType,
} from '@/types/rss';
import { showToast } from '@/utils/toast';
import { getSafeExternalUrl } from '@/utils/url';

type InoreaderAuthModeUi = 'cookie' | 'token';

export default function ConfigureSourceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    provider?: string;
    accountId?: string;
  }>();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const controlBg = useThemeColor({}, 'controlBackground');
  const borderColor = useThemeColor({}, 'controlBorder');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');

  const accounts = useSourceStore((state) => state.accounts);
  const upsertAccount = useSourceStore((state) => state.upsertAccount);
  const setActiveAccount = useSourceStore((state) => state.setActiveAccount);

  const existing = accounts.find((item) => item.id === params.accountId);
  const providerType: SourceProviderType =
    existing?.type ??
    (params.provider === 'inoreader' ? 'inoreader' : 'feedly');
  const provider = getSourceProvider(providerType);
  const isInoreader = providerType === 'inoreader';

  const defaultBaseUrl = isInoreader
    ? 'https://www.inoreader.com'
    : 'https://cloud.feedly.com';

  const [name, setName] = useState(
    existing?.name || `我的 ${provider.meta.name}`,
  );
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl || defaultBaseUrl);
  const [accessToken, setAccessToken] = useState('');
  const [appId, setAppId] = useState('');
  const [appKey, setAppKey] = useState('');
  const [cookieHeader, setCookieHeader] = useState('');
  const [authMode, setAuthMode] = useState<InoreaderAuthModeUi>('cookie');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!existing) return;
    void loadSourceCredentials(existing.id).then((creds) => {
      if (!creds) return;
      if (creds.accessToken) setAccessToken(creds.accessToken);
      if (creds.appId) setAppId(creds.appId);
      if (creds.appKey) setAppKey(creds.appKey);
      if (creds.cookieHeader) {
        setCookieHeader(creds.cookieHeader);
        setAuthMode('cookie');
      } else if (creds.accessToken) {
        setAuthMode('token');
      }
    });
  }, [existing]);

  const openInoreaderLogin = () => {
    const query = new URLSearchParams();
    if (existing?.id) query.set('accountId', existing.id);
    if (name.trim()) query.set('name', name.trim());
    if (baseUrl.trim()) query.set('baseUrl', baseUrl.trim());
    router.push(`/sources/inoreader-login?${query.toString()}` as Href);
  };

  const handleClearCookie = async () => {
    setCookieHeader('');
    await clearInoreaderWebCookies(baseUrl.trim() || defaultBaseUrl).catch(
      () => undefined,
    );
    showToast('已清除本机 Inoreader Cookie（需重新登录）');
  };

  const handleSaveToken = async () => {
    if (saving) return;
    const trimmedToken = accessToken.trim();
    if (!trimmedToken) {
      showToast('请输入 Access Token');
      return;
    }

    const safeBaseUrl = getSafeExternalUrl(baseUrl.trim() || defaultBaseUrl);
    if (!safeBaseUrl) {
      showToast('服务端地址必须为有效的 http/https URL');
      return;
    }

    const accountId = existing?.id || `${providerType}-${Date.now()}`;
    const account: SourceAccount = {
      id: accountId,
      type: providerType,
      name: name.trim() || provider.meta.name,
      baseUrl: safeBaseUrl.replace(/\/+$/, ''),
      authStatus: 'ready',
      createdAt: existing?.createdAt ?? Date.now(),
      lastSyncedAt: existing?.lastSyncedAt,
      subtitle: isInoreader ? 'Access Token' : undefined,
    };

    const credentials: SourceCredentials = {
      accessToken: trimmedToken,
      appId: isInoreader ? appId.trim() || undefined : undefined,
      appKey: isInoreader ? appKey.trim() || undefined : undefined,
    };

    setSaving(true);
    try {
      const verified = await testSourceConnection(account, credentials);
      const nextAccount: SourceAccount = {
        ...account,
        userName: verified.userName ?? account.userName,
        userEmail: verified.userEmail ?? account.userEmail,
        avatarUrl: verified.avatarUrl ?? account.avatarUrl,
        authStatus: 'ready',
      };
      await saveSourceCredentials(accountId, credentials);
      upsertAccount(nextAccount);
      setActiveAccount(accountId);
      await syncActiveSource(accountId).catch(() => undefined);
      showToast(`已连接 ${provider.meta.name} 并切换为当前数据源`);
      router.back();
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : `连接 ${provider.meta.name} 失败`,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCookie = async () => {
    if (saving) return;
    if (!cookieHeader.trim()) {
      openInoreaderLogin();
      return;
    }

    const safeBaseUrl = getSafeExternalUrl(baseUrl.trim() || defaultBaseUrl);
    if (!safeBaseUrl) {
      showToast('服务端地址必须为有效的 http/https URL');
      return;
    }

    const accountId = existing?.id || `inoreader-${Date.now()}`;
    const account: SourceAccount = {
      id: accountId,
      type: 'inoreader',
      name: name.trim() || provider.meta.name,
      baseUrl: safeBaseUrl.replace(/\/+$/, ''),
      authStatus: 'ready',
      createdAt: existing?.createdAt ?? Date.now(),
      lastSyncedAt: existing?.lastSyncedAt,
      subtitle: '网页 Cookie 登录',
    };
    const credentials: SourceCredentials = {
      cookieHeader: cookieHeader.trim(),
    };

    setSaving(true);
    try {
      const verified = await testSourceConnection(account, credentials);
      const nextAccount: SourceAccount = {
        ...account,
        userName: verified.userName ?? account.userName,
        userEmail: verified.userEmail ?? account.userEmail,
        authStatus: 'ready',
      };
      await saveSourceCredentials(accountId, credentials);
      upsertAccount(nextAccount);
      setActiveAccount(accountId);
      await syncActiveSource(accountId).catch(() => undefined);
      showToast('已保存 Inoreader Cookie 登录并开始同步');
      router.back();
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Cookie 校验失败，请重新登录',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{
          title: `配置 ${provider.meta.name}`,
          headerShadowVisible: false,
        }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <RNView style={[styles.infoCard, { backgroundColor: cardColor }]}>
          <Text style={styles.infoTitle}>{provider.meta.name} 安全说明</Text>
          <Text type="secondary" style={styles.infoBody}>
            {isInoreader
              ? 'Free 账号请用网页登录保存 Cookie；Pro / 自建 GReader 可填 Access Token。凭据只进 SecureStore，不会写入普通设置或错误日志。'
              : '所有 Token 与密钥仅使用系统安全存储（SecureStore）加密保存在本机，绝不会写入普通设置或错误日志。'}
          </Text>
        </RNView>

        <Section title="连接信息" colorScheme={colorScheme}>
          <RNView style={styles.form}>
            <Text style={styles.label}>显示名称</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={`例如：我的 ${provider.meta.name}`}
              placeholderTextColor={mutedColor}
              style={[
                styles.input,
                { color: textColor, backgroundColor: controlBg, borderColor },
              ]}
            />

            {isInoreader && (
              <>
                <Text style={styles.label}>登录方式</Text>
                <RNView style={styles.modeRow}>
                  <BouncyButton
                    onPress={() => setAuthMode('cookie')}
                    style={[
                      styles.modeChip,
                      {
                        backgroundColor:
                          authMode === 'cookie' ? primaryColor : controlBg,
                        borderColor,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          authMode === 'cookie' ? onPrimaryColor : textColor,
                        fontWeight: '600',
                        fontSize: 13,
                      }}
                    >
                      网页登录（Free）
                    </Text>
                  </BouncyButton>
                  <BouncyButton
                    onPress={() => setAuthMode('token')}
                    style={[
                      styles.modeChip,
                      {
                        backgroundColor:
                          authMode === 'token' ? primaryColor : controlBg,
                        borderColor,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color:
                          authMode === 'token' ? onPrimaryColor : textColor,
                        fontWeight: '600',
                        fontSize: 13,
                      }}
                    >
                      Access Token
                    </Text>
                  </BouncyButton>
                </RNView>
              </>
            )}

            <Text style={styles.label}>
              {isInoreader && authMode === 'cookie' ? '站点地址' : 'API 地址'}
            </Text>
            <TextInput
              value={baseUrl}
              onChangeText={setBaseUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={defaultBaseUrl}
              placeholderTextColor={mutedColor}
              editable={!(isInoreader && authMode === 'cookie')}
              style={[
                styles.input,
                {
                  color: textColor,
                  backgroundColor: controlBg,
                  borderColor,
                  opacity: isInoreader && authMode === 'cookie' ? 0.7 : 1,
                },
              ]}
            />

            {isInoreader && authMode === 'cookie' ? (
              <>
                <Text type="secondary" style={styles.hint}>
                  {cookieHeader
                    ? '本机已保存 Cookie 登录态。可重新登录刷新，或测试连接并保存。'
                    : '点击下方按钮打开 Inoreader 登录页，登录成功后返回即可同步订阅。'}
                </Text>
                <BouncyButton
                  onPress={openInoreaderLogin}
                  style={[styles.secondaryBtn, { borderColor: primaryColor }]}
                >
                  <Text style={{ color: primaryColor, fontWeight: '600' }}>
                    {cookieHeader ? '重新网页登录' : '打开网页登录'}
                  </Text>
                </BouncyButton>
                {cookieHeader ? (
                  <BouncyButton onPress={() => void handleClearCookie()}>
                    <Text type="secondary" style={styles.clearText}>
                      清除已保存 Cookie
                    </Text>
                  </BouncyButton>
                ) : null}
              </>
            ) : (
              <>
                <Text style={styles.label}>Access Token (Bearer)</Text>
                <TextInput
                  value={accessToken}
                  onChangeText={setAccessToken}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  placeholder="粘贴你的个人 Developer / OAuth Token"
                  placeholderTextColor={mutedColor}
                  style={[
                    styles.input,
                    {
                      color: textColor,
                      backgroundColor: controlBg,
                      borderColor,
                    },
                  ]}
                />

                {isInoreader && (
                  <>
                    <Text style={styles.label}>App ID（可选）</Text>
                    <TextInput
                      value={appId}
                      onChangeText={setAppId}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="Inoreader AppId"
                      placeholderTextColor={mutedColor}
                      style={[
                        styles.input,
                        {
                          color: textColor,
                          backgroundColor: controlBg,
                          borderColor,
                        },
                      ]}
                    />

                    <Text style={styles.label}>App Key（可选）</Text>
                    <TextInput
                      value={appKey}
                      onChangeText={setAppKey}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry
                      placeholder="Inoreader AppKey"
                      placeholderTextColor={mutedColor}
                      style={[
                        styles.input,
                        {
                          color: textColor,
                          backgroundColor: controlBg,
                          borderColor,
                        },
                      ]}
                    />
                  </>
                )}
              </>
            )}
          </RNView>
        </Section>

        <BouncyButton
          onPress={() =>
            void (isInoreader && authMode === 'cookie'
              ? handleSaveCookie()
              : handleSaveToken())
          }
          disabled={saving}
          style={[styles.saveBtn, { backgroundColor: primaryColor }]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={onPrimaryColor} />
          ) : (
            <Text style={[styles.saveBtnText, { color: onPrimaryColor }]}>
              {isInoreader && authMode === 'cookie' && !cookieHeader
                ? '去网页登录'
                : '测试连接并保存'}
            </Text>
          )}
        </BouncyButton>
      </ScrollView>
    </RNView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingTop: 12 },
  infoCard: {
    marginHorizontal: 16,
    marginBottom: 14,
    padding: 14,
    borderRadius: 12,
    gap: 4,
  },
  infoTitle: { fontSize: 14, fontWeight: '600' },
  infoBody: { fontSize: 12, lineHeight: 18 },
  form: { padding: 16, gap: 10 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  hint: { fontSize: 12, lineHeight: 18 },
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeChip: {
    flex: 1,
    height: 38,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    height: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: { fontSize: 13, textAlign: 'center', marginTop: 4 },
  saveBtn: {
    marginHorizontal: 16,
    marginTop: 8,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { fontSize: 15, fontWeight: '600' },
});
