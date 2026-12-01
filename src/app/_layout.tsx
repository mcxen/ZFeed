import * as Sentry from '@sentry/react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import {
  DarkTheme,
  DefaultTheme,
  type Href,
  ThemeProvider,
  useRouter,
} from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { vars } from 'nativewind';
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus, Linking, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RootSiblingParent } from 'react-native-root-siblings';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ClipboardLinkModal } from '@/components/ClipboardLinkModal';
import { DoubleTapActionSheet } from '@/components/DoubleTapActionSheet';
import { GradientMaskOverlay } from '@/components/GradientMaskOverlay';
import { ScreenOverlayHost } from '@/components/overlays/ScreenOverlay';
import { ProfileAvatarBridgeOverlay } from '@/components/profile/ProfileAvatarBridge';
import { useRuntimeThemeColors } from '@/components/Themed';
import { UpdateChecker } from '@/components/UpdateChecker';
import { AdaptiveStack as Stack } from '@/features/adaptive-layout/AdaptiveStack';
import { AndroidBackNavigation } from '@/features/adaptive-layout/AndroidBackNavigation';
import { useQueryConnectivity } from '@/hooks/useQueryConnectivity';
import { startSourceBackgroundSync } from '@/rss/backgroundSync';
import { useInitialSettingsReady } from '@/store/useSettingsStore';
import {
  useSyncThemeWithNativeWind,
  useThemeStore,
} from '@/store/useThemeStore';
import { consumeAppClipboardText } from '@/utils/clipboard';
import { createAppQueryClient } from '@/utils/queryClient';
import { initializeTelemetry } from '@/utils/telemetry';
import { initializeTelemetryPreferences } from '@/utils/telemetryPreferences';
import { themeVariables } from '@/utils/themeVariables';
import {
  extractFeedSubscriptionUrl,
  isExpoInternalUrl,
  parseAppUrl,
} from '@/utils/url';
import '../global.css';

export { AppErrorBoundary as ErrorBoundary } from '@/components/AppErrorBoundary';

initializeTelemetry();
initializeTelemetryPreferences();

SplashScreen.preventAutoHideAsync();

const queryClient = createAppQueryClient();

export const unstable_settings = {
  anchor: '(tabs)',
  initialRouteName: '(tabs)',
};

const screenLayout = ({ children }: React.PropsWithChildren) => (
  <ScreenOverlayHost>{children}</ScreenOverlayHost>
);

function RootLayout() {
  useQueryConnectivity(queryClient);
  const router = useRouter();
  const isDark = useThemeStore((state) => state.isDark);
  const hasThemeHydrated = useThemeStore((state) => state.hasHydrated);
  const settingsReady = useInitialSettingsReady();
  const appThemeColors = useRuntimeThemeColors();
  const currentTint = appThemeColors.primary;
  const baseNavigationTheme = isDark ? DarkTheme : DefaultTheme;
  const theme = {
    ...baseNavigationTheme,
    colors: {
      ...baseNavigationTheme.colors,
      primary: currentTint,
      background: appThemeColors.background,
      card: appThemeColors.backgroundSecondary,
      text: appThemeColors.text,
      border: appThemeColors.border,
      notification: appThemeColors.danger,
    },
  };

  useSyncThemeWithNativeWind();

  useEffect(() => {
    async function enableAutoRotation() {
      try {
        await ScreenOrientation.lockAsync(
          ScreenOrientation.OrientationLock.DEFAULT,
        );
      } catch {
        console.warn('Failed to enable default screen auto-rotation');
      }
    }
    void enableAutoRotation();
  }, []);

  const [clipboardModalVisible, setClipboardModalVisible] = useState(false);
  const [clipboardUrl, setClipboardUrl] = useState('');

  const lastCheckedUrlRef = useRef<string | null>(null);
  const pendingExternalPathRef = useRef<string | null>(null);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (isExpoInternalUrl(url)) return;
      pendingExternalPathRef.current = parseAppUrl(url);
      setClipboardModalVisible(false);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const handleAppStateChange = async (nextAppState: AppStateStatus) => {
      if (nextAppState === 'background') {
        pendingExternalPathRef.current = null;
        return;
      }
      if (nextAppState === 'active') {
        try {
          const hasText = await Clipboard.hasStringAsync();
          if (!hasText) return;
          const text = await Clipboard.getStringAsync();
          if (!text || consumeAppClipboardText(text)) {
            if (text) lastCheckedUrlRef.current = text;
            return;
          }
          if (text === lastCheckedUrlRef.current) return;
          const feedUrl = extractFeedSubscriptionUrl(text);
          if (feedUrl) {
            lastCheckedUrlRef.current = text;
            const pendingPath = pendingExternalPathRef.current;
            pendingExternalPathRef.current = null;
            if (parseAppUrl(feedUrl) === pendingPath) return;
            setClipboardUrl(feedUrl);
            setClipboardModalVisible(true);
          }
        } catch {
          console.warn('Failed to read clipboard on app active');
        }
      }
    };

    const subscription = AppState.addEventListener(
      'change',
      handleAppStateChange,
    );
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (hasThemeHydrated && settingsReady) {
      void SplashScreen.hideAsync();
    }
  }, [hasThemeHydrated, settingsReady]);

  useEffect(() => {
    if (!settingsReady) return undefined;
    return startSourceBackgroundSync();
  }, [settingsReady]);

  if (!settingsReady) return null;

  return (
    <GestureHandlerRootView
      style={[
        { flex: 1, backgroundColor: appThemeColors.background },
        vars(themeVariables(appThemeColors)),
      ]}
    >
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <RootSiblingParent>
            <ThemeProvider value={theme}>
              <ClipboardLinkModal
                visible={clipboardModalVisible}
                url={clipboardUrl}
                onDismiss={() => setClipboardModalVisible(false)}
                onConfirm={() => {
                  setClipboardModalVisible(false);
                  const path = parseAppUrl(clipboardUrl);
                  if (path) {
                    router.push(path as Href);
                  } else if (clipboardUrl) {
                    router.push(
                      `/(tabs)/subscriptions?subscribeUrl=${encodeURIComponent(clipboardUrl)}` as Href,
                    );
                  }
                }}
              />
              <Stack
                screenLayout={screenLayout}
                screenOptions={{
                  headerStyle: {
                    backgroundColor: appThemeColors.backgroundSecondary,
                  },
                  headerTitleStyle: {
                    color: appThemeColors.text,
                    fontSize: 18,
                    fontWeight: '600',
                  },
                  headerTintColor: appThemeColors.text,
                  headerShadowVisible: false,
                  headerBackButtonDisplayMode: 'minimal',
                }}
              >
                <Stack.Screen name="dev" options={{ headerShown: false }} />
                <Stack.Screen
                  name="(tabs)"
                  options={{
                    headerShown: false,
                    title: '知新',
                    gestureEnabled: false,
                  }}
                />
                <Stack.Screen
                  name="article/[id]"
                  options={{
                    headerShown: false,
                    animation: Platform.OS === 'android' ? 'fade' : 'default',
                  }}
                />
                <Stack.Screen
                  name="feed/[id]"
                  options={{
                    title: '订阅源',
                    animation: Platform.OS === 'android' ? 'fade' : 'default',
                  }}
                />
              </Stack>
              {Platform.OS === 'android' && <AndroidBackNavigation />}

              <GradientMaskOverlay isDark={isDark} />
              <ProfileAvatarBridgeOverlay />

              <StatusBar style={isDark ? 'light' : 'dark'} />

              <DoubleTapActionSheet />
              <UpdateChecker />
            </ThemeProvider>
          </RootSiblingParent>
        </SafeAreaProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

export default Sentry.wrap(RootLayout);
