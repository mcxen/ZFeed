import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { BouncyButton } from '@/components/BouncyButton';
import { BottomSheet } from '@/components/overlays/BottomSheet';
import { SheetScrollView } from '@/components/overlays/SheetScrollView';
import { Text, useThemeColor, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useDoubleTapSetupStore } from '@/store/useDoubleTapSetupStore';
import {
  type DoubleTapAction,
  useSettingsStore,
} from '@/store/useSettingsStore';

const OPTIONS: {
  value: DoubleTapAction;
  label: string;
  description: string;
}[] = [
  {
    value: 'off',
    label: '关闭',
    description: '双击正文不执行任何操作',
  },
  {
    value: 'star',
    label: '星标收藏',
    description: '双击正文切换文章星标状态',
  },
  {
    value: 'read',
    label: '切换已读',
    description: '双击正文在已读与未读之间切换',
  },
];

export function DoubleTapActionSheet() {
  const visible = useDoubleTapSetupStore((state) => state.visible);
  const hide = useDoubleTapSetupStore((state) => state.hide);
  const updateSettings = useSettingsStore((state) => state.updateSettings);
  const [selected, setSelected] = useState<DoubleTapAction>('star');

  useEffect(() => {
    if (visible) setSelected('star');
  }, [visible]);

  const colorScheme = useColorScheme();
  const primaryColor = useThemeColor({}, 'primary');
  const onPrimary = useThemeColor({}, 'onPrimary');
  const itemBackground = Colors[colorScheme].backgroundTertiary;

  return (
    <BottomSheet
      visible={visible}
      onClose={hide}
      title="双击正文的动作"
      subtitle="之后可在设置页修改"
    >
      <SheetScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.group, { backgroundColor: itemBackground }]}>
          {OPTIONS.map((option, index) => {
            const checked = selected === option.value;
            return (
              <View key={option.value}>
                <BouncyButton
                  accessibilityRole="radio"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected: checked }}
                  onPress={() => setSelected(option.value)}
                  className="flex-row items-center px-4 py-3.5 bg-transparent"
                >
                  <Ionicons
                    name={checked ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={
                      checked ? primaryColor : Colors[colorScheme].textSecondary
                    }
                  />
                  <View className="flex-1 ml-3 bg-transparent">
                    <Text style={styles.optionLabel}>{option.label}</Text>
                    <Text type="secondary" style={styles.optionDescription}>
                      {option.description}
                    </Text>
                  </View>
                </BouncyButton>
                {index < OPTIONS.length - 1 && (
                  <View
                    style={[
                      styles.divider,
                      { backgroundColor: Colors[colorScheme].divider },
                    ]}
                  />
                )}
              </View>
            );
          })}
        </View>
        <BouncyButton
          accessibilityRole="button"
          accessibilityLabel="确定"
          onPress={() => {
            updateSettings({ doubleTapAction: selected });
            hide();
          }}
          style={[styles.confirmButton, { backgroundColor: primaryColor }]}
        >
          <Text style={[styles.confirmLabel, { color: onPrimary }]}>确定</Text>
        </BouncyButton>
      </SheetScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scroll: { maxHeight: 420 },
  body: { padding: 16, paddingBottom: 24, gap: 16 },
  group: { borderRadius: 12, overflow: 'hidden' },
  optionLabel: { fontSize: 15, fontWeight: '600' },
  optionDescription: { fontSize: 13, marginTop: 2 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
  confirmButton: {
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmLabel: { fontSize: 15, fontWeight: '600' },
});
