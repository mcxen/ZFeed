import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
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

  const defaultBaseUrl =
    providerType === 'inoreader'
      ? 'https://www.inoreader.com'
      : 'https://cloud.feedly.com';

  const [name, setName] = useState(
    existing?.name || `我的 ${provider.meta.name}`,
  );
  const [baseUrl, setBaseUrl] = useState(existing?.baseUrl || defaultBaseUrl);
  const [accessToken, setAccessToken] = useState('');
  const [appId, setAppId] = useState('');
  const [appKey, setAppKey] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!existing) return;
    void loadSourceCredentials(existing.id).then((creds) => {
      if (!creds) return;
      if (creds.accessToken) setAccessToken(creds.accessToken);
      if (creds.appId) setAppId(creds.appId);
      if (creds.appKey) setAppKey(creds.appKey);
    });
  }, [existing]);

  const handleSave = async () => {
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
    };

    const credentials: SourceCredentials = {
      accessToken: trimmedToken,
      appId:
        providerType === 'inoreader' ? appId.trim() || undefined : undefined,
      appKey:
        providerType === 'inoreader' ? appKey.trim() || undefined : undefined,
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
            所有 Token
            与密钥仅使用系统安全存储（SecureStore）加密保存在本机，绝不会写入普通设置或错误日志。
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

            <Text style={styles.label}>API 地址</Text>
            <TextInput
              value={baseUrl}
              onChangeText={setBaseUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder={defaultBaseUrl}
              placeholderTextColor={mutedColor}
              style={[
                styles.input,
                { color: textColor, backgroundColor: controlBg, borderColor },
              ]}
            />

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
                { color: textColor, backgroundColor: controlBg, borderColor },
              ]}
            />

            {providerType === 'inoreader' && (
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
          </RNView>
        </Section>

        <BouncyButton
          onPress={() => void handleSave()}
          disabled={saving}
          style={[styles.saveBtn, { backgroundColor: primaryColor }]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={onPrimaryColor} />
          ) : (
            <Text style={[styles.saveBtnText, { color: onPrimaryColor }]}>
              测试连接并保存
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
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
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
