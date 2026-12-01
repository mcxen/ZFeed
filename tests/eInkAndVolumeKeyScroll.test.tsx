import { act, renderHook } from '@testing-library/react-native';
import {
  addVolumeKeyListener,
  setVolumeKeyScrollEnabled,
  type VolumeKeyEvent,
} from '../modules/volume-key-scroll';
import { resolveThemeColors } from '../src/constants/theme';
import {
  computeVolumeScrollOffset,
  resetVolumeKeyScrollForTests,
  useVolumeKeyScroll,
} from '../src/hooks/useVolumeKeyScroll';
import {
  getPressFeedbackMode,
  useSettingsStore,
} from '../src/store/useSettingsStore';

let mockVolumeListener: ((event: VolumeKeyEvent) => void) | null = null;

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('../modules/volume-key-scroll', () => ({
  supportsVolumeKeyScroll: true,
  setVolumeKeyScrollEnabled: jest.fn(),
  addVolumeKeyListener: jest.fn((listener: (event: VolumeKeyEvent) => void) => {
    mockVolumeListener = listener;
    return {
      remove: jest.fn(() => {
        if (mockVolumeListener === listener) {
          mockVolumeListener = null;
        }
      }),
    };
  }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockVolumeListener = null;
  resetVolumeKeyScrollForTests();
  useSettingsStore.setState({
    eInkMode: false,
    volumeKeyScroll: false,
    performanceMode: false,
    enablePressFeedback: true,
  });
});

describe('E-Ink mode', () => {
  test('resolveThemeColors produces pure monochrome high-contrast palettes in light and dark mode', () => {
    const light = resolveThemeColors('light', {
      primaryColor: '#0084ff',
      readingBackground: 'warm',
      textContrast: 'standard',
      surfaceStyle: 'layered',
      eInkMode: true,
    });
    expect(light.background).toBe('#ffffff');
    expect(light.backgroundSecondary).toBe('#ffffff');
    expect(light.text).toBe('#000000');
    expect(light.primary).toBe('#000000');
    expect(light.onPrimary).toBe('#ffffff');

    const dark = resolveThemeColors('dark', {
      primaryColor: '#0084ff',
      readingBackground: 'default',
      textContrast: 'standard',
      surfaceStyle: 'layered',
      eInkMode: true,
    });
    expect(dark.background).toBe('#000000');
    expect(dark.text).toBe('#ffffff');
    expect(dark.primary).toBe('#ffffff');
    expect(dark.onPrimary).toBe('#000000');
  });

  test('getPressFeedbackMode disables press animations when eInkMode is enabled', () => {
    expect(
      getPressFeedbackMode({
        performanceMode: false,
        eInkMode: true,
        enablePressFeedback: true,
        androidFeedbackType: 'ripple',
      }),
    ).toBe('none');
  });
});

describe('Volume key scroll', () => {
  test('computeVolumeScrollOffset steps by ~85% of viewport and clamps to bounds', () => {
    expect(computeVolumeScrollOffset(0, 800, 3000, 'down')).toBe(680);
    expect(computeVolumeScrollOffset(2000, 800, 2400, 'down')).toBe(1600);
    expect(computeVolumeScrollOffset(300, 800, 3000, 'up')).toBe(0);
    expect(computeVolumeScrollOffset(100, 100, 1000, 'down')).toBe(300);
  });

  test('useVolumeKeyScroll activates native listener only when enabled and routes to topmost screen', async () => {
    const firstHandler = jest.fn();
    const secondHandler = jest.fn();

    await renderHook(() =>
      useVolumeKeyScroll({ enabled: true, onScroll: firstHandler }),
    );
    expect(setVolumeKeyScrollEnabled).not.toHaveBeenCalledWith(true);

    await act(async () => {
      useSettingsStore.setState({ volumeKeyScroll: true });
    });
    expect(addVolumeKeyListener).toHaveBeenCalledTimes(1);
    expect(setVolumeKeyScrollEnabled).toHaveBeenLastCalledWith(true);

    const topHook = await renderHook(() =>
      useVolumeKeyScroll({ enabled: true, onScroll: secondHandler }),
    );
    await act(async () => {
      mockVolumeListener?.({ direction: 'down' });
    });
    expect(secondHandler).toHaveBeenCalledWith('down');
    expect(firstHandler).not.toHaveBeenCalled();

    await topHook.unmount();
    await act(async () => {
      mockVolumeListener?.({ direction: 'up' });
    });
    expect(firstHandler).toHaveBeenCalledWith('up');

    await act(async () => {
      useSettingsStore.setState({ volumeKeyScroll: false });
    });
    expect(setVolumeKeyScrollEnabled).toHaveBeenLastCalledWith(false);
  });
});
