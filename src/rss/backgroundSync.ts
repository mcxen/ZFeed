import { AppState, type AppStateStatus } from 'react-native';
import { runBackgroundArticleCache } from '@/rss/articleCache';
import { getSourceProvider } from '@/rss/providers/registry';
import {
  BACKGROUND_SOURCE_SYNC_OPTIONS,
  syncActiveSource,
} from '@/rss/service';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSourceStore } from '@/store/useSourceStore';

/** 前台闲时轮询间隔：异步增量刷新本地 RSS / Inoreader / Feedly 并预缓存部分文章。 */
export const BACKGROUND_SYNC_INTERVAL_MS = 15 * 60 * 1000;
/** 避免启动与 AppState active 连打两次。 */
export const BACKGROUND_SYNC_MIN_GAP_MS = 60 * 1000;

let lastRunAt = 0;
let inFlight: Promise<boolean> | null = null;

export function resetSourceBackgroundSyncForTests(): void {
  lastRunAt = 0;
  inFlight = null;
}

export function shouldRunSourceBackgroundSync(
  now: number,
  lastStartedAt: number,
  appState: AppStateStatus | string | null | undefined,
): boolean {
  if (appState !== 'active') return false;
  if (lastStartedAt <= 0) return true;
  return now - lastStartedAt >= BACKGROUND_SYNC_MIN_GAP_MS;
}

/**
 * 进程内后台同步：写 SQLite，不刷新首页列表。
 * 已读回写在这里做，用户下拉刷新不再夹带上传。
 */
export async function runSourceBackgroundSync(
  now = Date.now(),
): Promise<boolean> {
  if (inFlight) return inFlight;
  const appState = AppState.currentState;
  if (!shouldRunSourceBackgroundSync(now, lastRunAt, appState)) {
    return false;
  }

  const settings = useSettingsStore.getState();
  if (settings.backgroundSyncEnabled === false) return false;

  const store = useSourceStore.getState();
  if (!store.hasHydrated) return false;
  const account = store.getActiveAccount();
  const provider = getSourceProvider(account.type);
  if (
    provider.meta.capabilities.requiresCredentials &&
    account.authStatus === 'needs_auth'
  ) {
    return false;
  }

  lastRunAt = now;
  inFlight = (async () => {
    try {
      await syncActiveSource(account.id, BACKGROUND_SOURCE_SYNC_OPTIONS);
      if (settings.backgroundCacheArticles !== false) {
        await runBackgroundArticleCache(account.id).catch(() => undefined);
      }
      return true;
    } catch {
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export function startSourceBackgroundSync(): () => void {
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    void runSourceBackgroundSync();
  };

  const subscription = AppState.addEventListener('change', (state) => {
    if (state === 'active') tick();
  });
  const timer = setInterval(tick, BACKGROUND_SYNC_INTERVAL_MS);
  let seenHydrated = useSourceStore.getState().hasHydrated;
  let seenAccountId = useSourceStore.getState().activeAccountId;
  const unsubscribeStore = useSourceStore.subscribe((state) => {
    if (!state.hasHydrated) return;
    if (!seenHydrated) {
      seenHydrated = true;
      seenAccountId = state.activeAccountId;
      tick();
      return;
    }
    if (state.activeAccountId !== seenAccountId) {
      seenAccountId = state.activeAccountId;
      tick();
    }
  });
  tick();

  return () => {
    stopped = true;
    subscription.remove();
    clearInterval(timer);
    unsubscribeStore();
  };
}
