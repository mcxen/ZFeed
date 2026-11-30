import { Slot } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { useThemeColor } from '@/components/Themed';
import { useSettingsStore } from '@/store/useSettingsStore';

export default function NativeTabLayout() {
  const useNativeIOSBottomTabs = useSettingsStore(
    (state) => state.useNativeIOSBottomTabs,
  );
  const visibleTabs = useSettingsStore((state) => state.visibleTabs);
  const tintColor = useThemeColor({}, 'primary');
  const inactiveColor = useThemeColor({}, 'textSecondary');
  const borderColor = useThemeColor({}, 'contentBorder');
  const minimizeBehavior =
    Number(Platform.Version) >= 26 ? 'onScrollDown' : undefined;

  if (!useNativeIOSBottomTabs) {
    return <Slot />;
  }

  return (
    <NativeTabs
      minimizeBehavior={minimizeBehavior}
      tintColor={tintColor}
      shadowColor={borderColor}
      iconColor={{ default: inactiveColor, selected: tintColor }}
      labelStyle={{
        default: { color: inactiveColor },
        selected: { color: tintColor },
      }}
    >
      <NativeTabs.Trigger name="index" disableScrollToTop>
        <NativeTabs.Trigger.Label>阅读</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'newspaper', selected: 'newspaper.fill' }}
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger
        name="subscriptions"
        hidden={!visibleTabs.includes('subscriptions')}
      >
        <NativeTabs.Trigger.Label>订阅</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'dot.radiowaves.up.forward',
            selected: 'dot.radiowaves.left.and.right',
          }}
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="profile" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>我的</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'person', selected: 'person.fill' }}
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
