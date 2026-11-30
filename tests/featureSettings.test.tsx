import { fireEvent, render } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import FeatureSettings from '../src/app/settings/features';
import {
  type AppSettings,
  useSettingsStore,
} from '../src/store/useSettingsStore';

jest.mock(
  '@expo/vector-icons/Ionicons',
  () => jest.requireActual('react-native').View,
);
jest.mock('expo-router', () => ({
  Stack: { Screen: () => null },
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../src/components/useColorScheme', () => ({
  useColorScheme: () => 'light',
}));
jest.mock('../src/components/BouncyButton', () => ({
  BouncyButton: jest.requireActual('react-native').Pressable,
}));
jest.mock('../src/utils/haptics', () => ({
  impactAsync: jest.fn(),
  selectionAsync: jest.fn(),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));
jest.mock('../src/store/useSettingsStore', () => ({
  useSettingsStore: jest
    .requireActual('zustand')
    .create((set: (settings: Partial<AppSettings>) => void) => ({
      enableBrowseHistory: true,
      autoMarkReadOnOpen: true,
      autoRefreshOnLaunch: false,
      articleRetentionDays: 30,
      doubleTapAction: undefined,
      updateSettings: set,
    })),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
}));

beforeEach(() => {
  useSettingsStore.setState({
    enableBrowseHistory: true,
    autoMarkReadOnOpen: true,
    autoRefreshOnLaunch: false,
    articleRetentionDays: 30,
    doubleTapAction: undefined,
  });
});

test('double-tap and retention options update RSS feature settings immediately', async () => {
  const host = await render(<FeatureSettings />);

  expect(useSettingsStore.getState().doubleTapAction).toBeUndefined();
  await fireEvent.press(host.getByRole('radio', { name: '星标' }));
  expect(useSettingsStore.getState().doubleTapAction).toBe('star');

  await fireEvent.press(host.getByRole('radio', { name: '已读' }));
  expect(useSettingsStore.getState().doubleTapAction).toBe('read');

  await fireEvent.press(host.getByRole('radio', { name: '90天' }));
  expect(useSettingsStore.getState().articleRetentionDays).toBe(90);

  await fireEvent.press(host.getByRole('radio', { name: '关闭' }));
  expect(useSettingsStore.getState().doubleTapAction).toBe('off');
});
