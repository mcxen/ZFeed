import { AppState } from 'react-native';
import { runBackgroundArticleCache } from '../src/rss/articleCache';
import {
  BACKGROUND_SYNC_MIN_GAP_MS,
  resetSourceBackgroundSyncForTests,
  runSourceBackgroundSync,
  shouldRunSourceBackgroundSync,
  startSourceBackgroundSync,
} from '../src/rss/backgroundSync';
import {
  BACKGROUND_SOURCE_SYNC_OPTIONS,
  syncActiveSource,
} from '../src/rss/service';
import { useSettingsStore } from '../src/store/useSettingsStore';
import {
  createDefaultLocalAccount,
  DEFAULT_LOCAL_ACCOUNT_ID,
  useSourceStore,
} from '../src/store/useSourceStore';
import type { SourceAccount } from '../src/types/rss';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('../src/rss/service', () => ({
  BACKGROUND_SOURCE_SYNC_OPTIONS: { mode: 'background' },
  syncActiveSource: jest.fn(async () => ({
    syncedFeeds: 0,
    failedFeeds: 0,
    addedOrUpdatedArticles: 0,
    errors: [],
  })),
}));

jest.mock('../src/rss/articleCache', () => ({
  runBackgroundArticleCache: jest.fn(async () => ({
    totalChecked: 0,
    cachedArticles: 0,
    fetchedFullText: 0,
    failedArticles: 0,
  })),
}));

const inoreaderAccount: SourceAccount = {
  id: 'ino-cookie',
  type: 'inoreader',
  name: 'Inoreader Cookie',
  authStatus: 'ready',
  createdAt: 1,
};

const initialAppState = AppState.currentState;

beforeEach(() => {
  jest.clearAllMocks();
  resetSourceBackgroundSyncForTests();
  AppState.currentState = 'active';
  useSettingsStore.setState({
    backgroundSyncEnabled: true,
    backgroundCacheArticles: true,
  });
  useSourceStore.setState({
    accounts: [createDefaultLocalAccount(1000)],
    activeAccountId: DEFAULT_LOCAL_ACCOUNT_ID,
    sessionVersion: 0,
    hasHydrated: true,
  });
});

afterEach(() => {
  AppState.currentState = initialAppState;
});

describe('source background sync scheduler', () => {
  test('shouldRunSourceBackgroundSync only while the app is active and past the min gap', () => {
    expect(shouldRunSourceBackgroundSync(1000, 0, 'active')).toBe(true);
    expect(shouldRunSourceBackgroundSync(1000, 0, 'background')).toBe(false);
    expect(
      shouldRunSourceBackgroundSync(BACKGROUND_SYNC_MIN_GAP_MS, 1, 'active'),
    ).toBe(false);
    expect(
      shouldRunSourceBackgroundSync(
        BACKGROUND_SYNC_MIN_GAP_MS + 2,
        1,
        'active',
      ),
    ).toBe(true);
  });

  test('syncs local RSS accounts and skips unhydrated source state', async () => {
    await expect(runSourceBackgroundSync(10_000)).resolves.toBe(true);
    expect(syncActiveSource).toHaveBeenCalledWith(
      DEFAULT_LOCAL_ACCOUNT_ID,
      BACKGROUND_SOURCE_SYNC_OPTIONS,
    );
    expect(runBackgroundArticleCache).toHaveBeenCalledWith(
      DEFAULT_LOCAL_ACCOUNT_ID,
    );

    jest.clearAllMocks();
    useSourceStore.setState({
      accounts: [inoreaderAccount],
      activeAccountId: 'ino-cookie',
      hasHydrated: false,
    });
    resetSourceBackgroundSyncForTests();
    await expect(runSourceBackgroundSync(10_000)).resolves.toBe(false);
    expect(syncActiveSource).not.toHaveBeenCalled();
  });

  test('respects backgroundSyncEnabled and backgroundCacheArticles settings', async () => {
    useSettingsStore.setState({ backgroundSyncEnabled: false });
    await expect(runSourceBackgroundSync(10_000)).resolves.toBe(false);
    expect(syncActiveSource).not.toHaveBeenCalled();

    useSettingsStore.setState({
      backgroundSyncEnabled: true,
      backgroundCacheArticles: false,
    });
    await expect(runSourceBackgroundSync(20_000)).resolves.toBe(true);
    expect(syncActiveSource).toHaveBeenCalledTimes(1);
    expect(runBackgroundArticleCache).not.toHaveBeenCalled();
  });

  test('skips Inoreader accounts that still need auth', async () => {
    useSourceStore.setState({
      accounts: [{ ...inoreaderAccount, authStatus: 'needs_auth' }],
      activeAccountId: 'ino-cookie',
      hasHydrated: true,
    });
    await expect(runSourceBackgroundSync(10_000)).resolves.toBe(false);
    expect(syncActiveSource).not.toHaveBeenCalled();
  });

  test('pulls the active Inoreader account with background options', async () => {
    useSourceStore.setState({
      accounts: [createDefaultLocalAccount(1000), inoreaderAccount],
      activeAccountId: 'ino-cookie',
      hasHydrated: true,
    });

    await expect(runSourceBackgroundSync(1_000_000)).resolves.toBe(true);
    expect(syncActiveSource).toHaveBeenCalledWith(
      'ino-cookie',
      BACKGROUND_SOURCE_SYNC_OPTIONS,
    );
    expect(runBackgroundArticleCache).toHaveBeenCalledWith('ino-cookie');

    jest.mocked(syncActiveSource).mockClear();
    await expect(runSourceBackgroundSync(1_000_000 + 30_000)).resolves.toBe(
      false,
    );
    expect(syncActiveSource).not.toHaveBeenCalled();

    await expect(
      runSourceBackgroundSync(1_000_000 + BACKGROUND_SYNC_MIN_GAP_MS),
    ).resolves.toBe(true);
    expect(syncActiveSource).toHaveBeenCalledTimes(1);
  });

  test('startSourceBackgroundSync removes AppState listener on stop', () => {
    const remove = jest.fn();
    const spy = jest
      .spyOn(AppState, 'addEventListener')
      .mockReturnValue({ remove } as ReturnType<
        typeof AppState.addEventListener
      >);
    const stop = startSourceBackgroundSync();
    stop();
    expect(remove).toHaveBeenCalled();
    spy.mockRestore();
  });
});
