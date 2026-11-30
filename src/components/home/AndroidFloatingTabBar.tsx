import Ionicons from '@expo/vector-icons/Ionicons';
import { type Href, useRouter } from 'expo-router';
import {
  Platform,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { type AnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BouncyButton } from '@/components/BouncyButton';
import { FloatingSurface } from '@/components/surfaces/FloatingSurface';
import { Text, useThemeColor } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import { useSettingsStore } from '@/store/useSettingsStore';

export type AndroidTabId = 'index' | 'subscriptions' | 'profile';

export const ANDROID_FLOATING_TAB_HEIGHT = 58;

/** 列表底部需要避开胶囊的额外留白（不含系统安全区）。 */
export const ANDROID_FLOATING_TAB_CLEARANCE = ANDROID_FLOATING_TAB_HEIGHT + 28;

const TABS: ReadonlyArray<{
  id: AndroidTabId;
  label: string;
  href: Href;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    id: 'index',
    label: '阅读',
    href: '/(tabs)' as Href,
    icon: 'newspaper-outline',
    activeIcon: 'newspaper',
  },
  {
    id: 'subscriptions',
    label: '订阅',
    href: '/(tabs)/subscriptions' as Href,
    icon: 'radio-outline',
    activeIcon: 'radio',
  },
  {
    id: 'profile',
    label: '我的',
    href: '/(tabs)/profile' as Href,
    icon: 'person-outline',
    activeIcon: 'person',
  },
];

export function shouldShowAndroidFloatingTabBar(
  useNativeIOSBottomTabs: boolean,
): boolean {
  return Platform.OS !== 'ios' || !useNativeIOSBottomTabs;
}

export function AndroidFloatingTabBar({
  active,
  style,
}: {
  active: AndroidTabId;
  style?: StyleProp<AnimatedStyle<ViewStyle>>;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme() ?? 'light';
  const visibleTabs = useSettingsStore((state) => state.visibleTabs);
  const primary = useThemeColor({}, 'primary');
  const muted = useThemeColor({}, 'textSecondary');
  const overlay = useThemeColor({}, 'contentOverlayStrong');

  const tabs = TABS.filter(
    (tab) =>
      tab.id !== 'subscriptions' || visibleTabs.includes('subscriptions'),
  );

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[styles.host, { bottom: Math.max(insets.bottom, 8) + 6 }, style]}
    >
      <FloatingSurface
        intensity={90}
        tint={colorScheme === 'dark' ? 'dark' : 'light'}
        style={[
          styles.capsule,
          {
            backgroundColor:
              colorScheme === 'dark'
                ? 'rgba(28,28,30,0.82)'
                : 'rgba(255,255,255,0.86)',
            borderColor: overlay,
          },
        ]}
      >
        {tabs.map((tab) => {
          const selected = tab.id === active;
          return (
            <BouncyButton
              key={tab.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => {
                if (!selected) router.replace(tab.href);
              }}
              style={[
                styles.tab,
                selected && { backgroundColor: `${primary}18` },
              ]}
            >
              <Ionicons
                name={selected ? tab.activeIcon : tab.icon}
                size={20}
                color={selected ? primary : muted}
              />
              <Text
                style={[styles.label, { color: selected ? primary : muted }]}
              >
                {tab.label}
              </Text>
            </BouncyButton>
          );
        })}
      </FloatingSurface>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: 18,
    right: 18,
    alignItems: 'center',
  },
  capsule: {
    width: '100%',
    maxWidth: 420,
    height: ANDROID_FLOATING_TAB_HEIGHT,
    borderRadius: ANDROID_FLOATING_TAB_HEIGHT / 2,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  tab: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  label: { fontSize: 11, fontWeight: '600' },
});
