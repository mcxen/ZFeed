import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { useDoubleTapSetupStore } from '@/store/useDoubleTapSetupStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { ImpactFeedbackStyle, impactAsync } from '@/utils/haptics';

export interface DoubleTapActionOptions {
  enabled?: boolean;
  onStar?: () => Promise<void> | void;
  onRead?: () => Promise<void> | void;
}

/**
 * Double-tap handler for RSS article bodies.
 * - unset: prompt the one-time setup sheet
 * - `off`: disabled
 * - `star`: toggle star state
 * - `read`: toggle read/unread state
 */
export function useDoubleTapAction({
  enabled = true,
  onStar,
  onRead,
}: DoubleTapActionOptions) {
  const action = useSettingsStore((state) => state.doubleTapAction);
  const isDoubleTapEnabled = enabled && action !== 'off';
  const showSetup = useDoubleTapSetupStore((state) => state.show);
  const pendingRef = useRef(false);
  const callbacksRef = useRef({ onStar, onRead });

  useEffect(() => {
    callbacksRef.current = { onStar, onRead };
  }, [onRead, onStar]);

  const trigger = useCallback(async () => {
    if (!enabled) return;

    if (action === undefined) {
      void impactAsync(ImpactFeedbackStyle.Light);
      showSetup();
      return;
    }
    if (action === 'off') return;
    if (pendingRef.current) return;

    pendingRef.current = true;
    try {
      await impactAsync(ImpactFeedbackStyle.Light);
      if (action === 'star') {
        await callbacksRef.current.onStar?.();
      } else if (action === 'read') {
        await callbacksRef.current.onRead?.();
      }
    } finally {
      pendingRef.current = false;
    }
  }, [action, enabled, showSetup]);

  const doubleTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .numberOfTaps(2)
        .maxDelay(260)
        .maxDistance(24)
        .runOnJS(true)
        .enabled(isDoubleTapEnabled)
        .onEnd((_event, success) => {
          if (success) void trigger();
        }),
    [isDoubleTapEnabled, trigger],
  );

  return { doubleTapGesture, isDoubleTapEnabled, trigger };
}
