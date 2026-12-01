import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type VolumeKeyDirection = 'up' | 'down';

export interface VolumeKeyEvent {
  direction: VolumeKeyDirection;
}

type Listener = (event: VolumeKeyEvent) => void;

interface VolumeKeyScrollNativeModule {
  setEnabled(enabled: boolean): void;
  addListener(event: 'onVolumeKey', listener: Listener): { remove(): void };
}

const nativeModule =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<VolumeKeyScrollNativeModule>(
        'ZFeedVolumeKeyScroll',
      )
    : null;

export const supportsVolumeKeyScroll = nativeModule !== null;

export function setVolumeKeyScrollEnabled(enabled: boolean): void {
  nativeModule?.setEnabled(enabled);
}

export function addVolumeKeyListener(listener: Listener): { remove(): void } {
  return (
    nativeModule?.addListener('onVolumeKey', listener) ?? {
      remove() {},
    }
  );
}
