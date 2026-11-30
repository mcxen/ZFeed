const mockSecureStoreMap = new Map<string, string>();

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(
    async (key: string) => mockSecureStoreMap.get(key) ?? null,
  ),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecureStoreMap.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecureStoreMap.delete(key);
  }),
}));

import {
  createDefaultLocalAccount,
  DEFAULT_LOCAL_ACCOUNT_ID,
  deleteSourceCredentials,
  loadSourceCredentials,
  saveSourceCredentials,
  useSourceStore,
} from '../src/store/useSourceStore';
import type { SourceAccount } from '../src/types/rss';

beforeEach(() => {
  mockSecureStoreMap.clear();
  jest.clearAllMocks();
  useSourceStore.setState({
    accounts: [createDefaultLocalAccount(1000)],
    activeAccountId: DEFAULT_LOCAL_ACCOUNT_ID,
    sessionVersion: 0,
    hasHydrated: true,
  });
});

describe('useSourceStore & SecureStore credential isolation', () => {
  test('isolates source credentials in SecureStore and never stores tokens in source state', async () => {
    await saveSourceCredentials('feedly-1', {
      accessToken: 'super-secret-token',
      appId: 'app-id-1',
    });

    expect(await loadSourceCredentials('feedly-1')).toEqual({
      accessToken: 'super-secret-token',
      appId: 'app-id-1',
    });
    expect(mockSecureStoreMap.has('zfeed-cred-feedly-1')).toBe(true);
    expect(JSON.stringify(useSourceStore.getState())).not.toContain(
      'super-secret-token',
    );

    await deleteSourceCredentials('feedly-1');
    expect(await loadSourceCredentials('feedly-1')).toBeNull();
  });

  test('protects last local account, increments sessionVersion on active switches, and cleans up removed remote account', () => {
    expect(
      useSourceStore.getState().removeAccount(DEFAULT_LOCAL_ACCOUNT_ID),
    ).toBe(false);

    const feedly: SourceAccount = {
      id: 'feedly-work',
      type: 'feedly',
      name: 'Feedly Work',
      authStatus: 'ready',
      createdAt: 2000,
    };

    useSourceStore.getState().upsertAccount(feedly, true);
    expect(useSourceStore.getState().activeAccountId).toBe('feedly-work');
    expect(useSourceStore.getState().sessionVersion).toBe(1);

    useSourceStore.getState().setActiveAccount(DEFAULT_LOCAL_ACCOUNT_ID);
    expect(useSourceStore.getState().sessionVersion).toBe(2);

    useSourceStore.getState().setActiveAccount('feedly-work');
    expect(useSourceStore.getState().sessionVersion).toBe(3);

    expect(useSourceStore.getState().removeAccount('feedly-work')).toBe(true);
    expect(useSourceStore.getState().activeAccountId).toBe(
      DEFAULT_LOCAL_ACCOUNT_ID,
    );
    expect(useSourceStore.getState().sessionVersion).toBe(4);
  });

  test('sanitizes malformed persisted state during rehydration', async () => {
    mockSecureStoreMap.set(
      'zfeed-sources-storage',
      JSON.stringify({
        state: {
          accounts: [
            { id: 'bad', type: 'unknown-type', name: 'Invalid' },
            { id: 'ino-1', type: 'inoreader', name: '  Ino Account  ' },
          ],
          activeAccountId: 'missing-id',
        },
        version: 1,
      }),
    );

    await useSourceStore.persist.rehydrate();
    const state = useSourceStore.getState();
    expect(state.accounts.map((item) => item.id)).toEqual([
      DEFAULT_LOCAL_ACCOUNT_ID,
      'ino-1',
    ]);
    expect(state.accounts[1].name).toBe('Ino Account');
    expect(state.activeAccountId).toBe(DEFAULT_LOCAL_ACCOUNT_ID);
  });
});
