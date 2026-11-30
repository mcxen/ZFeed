import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import { Stack } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import {
  ActivityIndicator,
  Platform,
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
import { parseOpml } from '@/rss/opml';
import { exportAccountOpml, importOpmlEntries } from '@/rss/service';
import type { OpmlOutlineEntry } from '@/types/rss';
import { copyToClipboard } from '@/utils/clipboard';
import { showToast } from '@/utils/toast';

export default function OpmlScreen() {
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const canvasColor = useThemeColor({}, 'background');
  const cardColor = useThemeColor({}, 'backgroundSecondary');
  const controlBg = useThemeColor({}, 'controlBackground');
  const borderColor = useThemeColor({}, 'controlBorder');
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'textSecondary');
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimaryColor = useThemeColor({}, 'onPrimary');
  const dividerColor = useThemeColor({}, 'divider');

  const [xmlInput, setXmlInput] = useState('');
  const [parsedEntries, setParsedEntries] = useState<OpmlOutlineEntry[] | null>(
    null,
  );
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleReadClipboard = async () => {
    try {
      const content = await Clipboard.getStringAsync();
      if (!content.trim()) {
        showToast('剪贴板为空');
        return;
      }
      setXmlInput(content);
      setParsedEntries(parseOpml(content));
      showToast('已从剪贴板读取并解析');
    } catch {
      showToast('无法读取剪贴板');
    }
  };

  const handleParse = () => {
    const entries = parseOpml(xmlInput);
    setParsedEntries(entries);
    if (entries.length === 0) {
      showToast('未识别到有效的 <outline xmlUrl="..."/> 订阅条目');
    } else {
      showToast(`解析成功，共发现 ${entries.length} 个订阅源`);
    }
  };

  const handleImport = async () => {
    if (importing) return;
    const entries = parsedEntries ?? parseOpml(xmlInput);
    if (entries.length === 0) {
      showToast('请先输入或粘贴有效的 OPML XML 内容');
      return;
    }

    setImporting(true);
    try {
      const result = await importOpmlEntries(entries);
      showToast(
        `导入完成：成功 ${result.imported} 个${result.failed > 0 ? `，失败 ${result.failed} 个` : ''}`,
      );
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'OPML 导入失败');
    } finally {
      setImporting(false);
    }
  };

  const handleExportCopy = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const xml = await exportAccountOpml();
      if (await copyToClipboard(xml)) {
        showToast('已将 OPML XML 复制到剪贴板');
      }
    } finally {
      setExporting(false);
    }
  };

  const handleExportShareFile = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const xml = await exportAccountOpml();
      if (Platform.OS === 'web' || !FileSystem.cacheDirectory) {
        if (await copyToClipboard(xml)) {
          showToast('Web 端已复制 OPML XML 到剪贴板');
        }
        return;
      }
      const path = `${FileSystem.cacheDirectory}zfeed-subscriptions.opml`;
      await FileSystem.writeAsStringAsync(path, xml, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, {
          mimeType: 'text/x-opml',
          dialogTitle: '导出知新 OPML 订阅列表',
        });
      } else {
        await copyToClipboard(xml);
        showToast('当前环境不支持文件分享，已复制 OPML XML');
      }
    } catch {
      showToast('导出 OPML 文件失败');
    } finally {
      setExporting(false);
    }
  };

  return (
    <RNView style={[styles.container, { backgroundColor: canvasColor }]}>
      <Stack.Screen
        options={{ title: 'OPML 导入与导出', headerShadowVisible: false }}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 40 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <RNView style={[styles.infoCard, { backgroundColor: cardColor }]}>
          <Text style={styles.infoTitle}>标准 OPML 2.0 兼容</Text>
          <Text type="secondary" style={styles.infoBody}>
            完整保留订阅分组文件夹结构，可与
            Reeder、NetNewsWire、Feedly、Inoreader、FreshRSS 无缝迁移。
          </Text>
        </RNView>

        <Section title="导出当前数据源订阅" colorScheme={colorScheme}>
          <BouncyButton
            onPress={() => void handleExportShareFile()}
            disabled={exporting}
            style={styles.actionRow}
          >
            <Ionicons name="share-outline" size={20} color={primaryColor} />
            <RNView style={styles.actionBody}>
              <Text style={styles.actionTitle}>生成并分享 .opml 文件</Text>
              <Text type="secondary" style={styles.actionSub}>
                导出当前所有分组和订阅链接，发送至文件 App 或其他设备
              </Text>
            </RNView>
          </BouncyButton>

          <RNView style={[styles.divider, { backgroundColor: dividerColor }]} />

          <BouncyButton
            onPress={() => void handleExportCopy()}
            disabled={exporting}
            style={styles.actionRow}
          >
            <Ionicons name="copy-outline" size={20} color={primaryColor} />
            <RNView style={styles.actionBody}>
              <Text style={styles.actionTitle}>复制 OPML XML 文本</Text>
              <Text type="secondary" style={styles.actionSub}>
                直接复制到剪贴板，便于备份到笔记或发送文本
              </Text>
            </RNView>
          </BouncyButton>
        </Section>

        <Section title="从 OPML XML 导入" colorScheme={colorScheme}>
          <RNView style={styles.importBox}>
            <RNView style={styles.importToolbar}>
              <BouncyButton
                onPress={() => void handleReadClipboard()}
                style={[styles.secondaryBtn, { borderColor: dividerColor }]}
              >
                <Ionicons
                  name="clipboard-outline"
                  size={15}
                  color={primaryColor}
                />
                <Text style={[styles.secondaryText, { color: primaryColor }]}>
                  读取剪贴板
                </Text>
              </BouncyButton>
              <BouncyButton
                onPress={handleParse}
                style={[styles.secondaryBtn, { borderColor: dividerColor }]}
              >
                <Text style={styles.secondaryText}>预览条目</Text>
              </BouncyButton>
            </RNView>

            <TextInput
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              textAlignVertical="top"
              value={xmlInput}
              onChangeText={(text) => {
                setXmlInput(text);
                setParsedEntries(null);
              }}
              placeholder="在此粘贴 <opml version=&quot;2.0&quot;>...</opml> 内容"
              placeholderTextColor={mutedColor}
              style={[
                styles.textarea,
                { color: textColor, backgroundColor: controlBg, borderColor },
              ]}
            />

            {parsedEntries && parsedEntries.length > 0 && (
              <RNView style={styles.previewList}>
                <Text type="secondary" style={styles.previewHeading}>
                  共识别到 {parsedEntries.length} 个订阅（预览前 8 条）：
                </Text>
                {parsedEntries.slice(0, 8).map((entry) => (
                  <Text
                    key={entry.url}
                    type="secondary"
                    numberOfLines={1}
                    style={styles.previewItem}
                  >
                    • {entry.folderName ? `[${entry.folderName}] ` : ''}
                    {entry.title}
                  </Text>
                ))}
              </RNView>
            )}

            <BouncyButton
              onPress={() => void handleImport()}
              disabled={importing}
              style={[styles.importBtn, { backgroundColor: primaryColor }]}
            >
              {importing ? (
                <ActivityIndicator size="small" color={onPrimaryColor} />
              ) : (
                <Text style={[styles.importBtnText, { color: onPrimaryColor }]}>
                  导入到当前数据源
                </Text>
              )}
            </BouncyButton>
          </RNView>
        </Section>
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
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 12,
  },
  actionBody: { flex: 1, gap: 2 },
  actionTitle: { fontSize: 15, fontWeight: '600' },
  actionSub: { fontSize: 12, lineHeight: 17 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 48 },
  importBox: { padding: 16, gap: 12 },
  importToolbar: { flexDirection: 'row', gap: 10 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryText: { fontSize: 13, fontWeight: '600' },
  textarea: {
    minHeight: 150,
    maxHeight: 240,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    fontSize: 12,
    lineHeight: 18,
  },
  previewList: { gap: 4 },
  previewHeading: { fontSize: 12, fontWeight: '600' },
  previewItem: { fontSize: 12 },
  importBtn: {
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importBtnText: { fontSize: 15, fontWeight: '600' },
});
