import { act, renderHook } from '@testing-library/react-native';
import { useDoubleTapAction } from '../src/hooks/useDoubleTapAction';
import type { DoubleTapAction } from '../src/store/useSettingsStore';
import { impactAsync } from '../src/utils/haptics';

let mockDoubleTapAction: DoubleTapAction | undefined;
const mockShowSetup = jest.fn();

jest.mock('../src/utils/haptics', () => ({
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('../src/store/useSettingsStore', () => ({
  useSettingsStore: (
    selector: (state: { doubleTapAction?: DoubleTapAction }) => unknown,
  ) => selector({ doubleTapAction: mockDoubleTapAction }),
}));
jest.mock('../src/store/useDoubleTapSetupStore', () => ({
  useDoubleTapSetupStore: (
    selector: (state: { show: () => void }) => unknown,
  ) => selector({ show: mockShowSetup }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockDoubleTapAction = undefined;
});

test('first double tap opens the setup sheet without triggering callbacks', async () => {
  const onStar = jest.fn();
  const onRead = jest.fn();
  const host = await renderHook(() =>
    useDoubleTapAction({ enabled: true, onStar, onRead }),
  );

  await act(async () => {
    await host.result.current.trigger();
  });

  expect(mockShowSetup).toHaveBeenCalledTimes(1);
  expect(impactAsync).toHaveBeenCalledTimes(1);
  expect(onStar).not.toHaveBeenCalled();
  expect(onRead).not.toHaveBeenCalled();
});

test('disables gesture when doubleTapAction is off', async () => {
  mockDoubleTapAction = 'off';
  const onStar = jest.fn();
  const host = await renderHook(() =>
    useDoubleTapAction({ enabled: true, onStar }),
  );

  expect(host.result.current.isDoubleTapEnabled).toBe(false);
  await act(async () => {
    await host.result.current.trigger();
  });

  expect(impactAsync).not.toHaveBeenCalled();
  expect(onStar).not.toHaveBeenCalled();
});

test('triggers star or read callbacks according to setting', async () => {
  mockDoubleTapAction = 'star';
  const onStar = jest.fn();
  const onRead = jest.fn();
  const host = await renderHook(() =>
    useDoubleTapAction({ enabled: true, onStar, onRead }),
  );

  await act(async () => {
    await host.result.current.trigger();
  });
  expect(onStar).toHaveBeenCalledTimes(1);
  expect(onRead).not.toHaveBeenCalled();

  mockDoubleTapAction = 'read';
  await host.rerender({});
  await act(async () => {
    await host.result.current.trigger();
  });
  expect(onRead).toHaveBeenCalledTimes(1);
});
