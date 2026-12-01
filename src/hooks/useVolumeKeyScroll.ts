import { useEffect, useRef } from 'react';
import {
  addVolumeKeyListener,
  setVolumeKeyScrollEnabled,
  type VolumeKeyDirection,
} from '@/modules/volume-key-scroll';
import { useSettingsStore } from '@/store/useSettingsStore';

const PAGE_SCROLL_RATIO = 0.85;
const MIN_STEP_PX = 200;

type HandlerEntry = {
  id: number;
  handler: (direction: VolumeKeyDirection) => void;
};

let nextEntryId = 1;
const activeEntries: HandlerEntry[] = [];
let nativeSubscription: { remove(): void } | null = null;

function syncNativeVolumeListener(): void {
  if (activeEntries.length > 0) {
    if (!nativeSubscription) {
      nativeSubscription = addVolumeKeyListener((event) => {
        const top = activeEntries[activeEntries.length - 1];
        top?.handler(event.direction);
      });
    }
    setVolumeKeyScrollEnabled(true);
    return;
  }
  setVolumeKeyScrollEnabled(false);
  nativeSubscription?.remove();
  nativeSubscription = null;
}

export function resetVolumeKeyScrollForTests(): void {
  activeEntries.length = 0;
  setVolumeKeyScrollEnabled(false);
  nativeSubscription?.remove();
  nativeSubscription = null;
}

/**
 * 计算按下音量键后的目标纵向滚动偏移量。
 */
export function computeVolumeScrollOffset(
  currentY: number,
  viewportHeight: number,
  contentHeight: number,
  direction: VolumeKeyDirection,
  ratio = PAGE_SCROLL_RATIO,
): number {
  const step = Math.max(MIN_STEP_PX, Math.round(viewportHeight * ratio));
  const maxOffset =
    contentHeight > 0 && viewportHeight > 0
      ? Math.max(0, contentHeight - viewportHeight)
      : Number.POSITIVE_INFINITY;
  const delta = direction === 'down' ? step : -step;
  return Math.max(0, Math.min(maxOffset, currentY + delta));
}

/**
 * 当屏幕处于激活/聚焦状态且用户开启了「音量键滚动屏幕」时，
 * 拦截设备音量键并触发回调；离开页面或关闭开关时自动释放系统音量键。
 */
export function useVolumeKeyScroll({
  enabled = true,
  onScroll,
}: {
  enabled?: boolean;
  onScroll: (direction: VolumeKeyDirection) => void;
}): void {
  const volumeKeyScroll = useSettingsStore((state) => state.volumeKeyScroll);
  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;

  useEffect(() => {
    if (!enabled || !volumeKeyScroll) return;
    const id = nextEntryId;
    nextEntryId += 1;
    const entry: HandlerEntry = {
      id,
      handler: (direction) => onScrollRef.current(direction),
    };
    activeEntries.push(entry);
    syncNativeVolumeListener();

    return () => {
      const index = activeEntries.findIndex((item) => item.id === id);
      if (index >= 0) activeEntries.splice(index, 1);
      syncNativeVolumeListener();
    };
  }, [enabled, volumeKeyScroll]);
}
