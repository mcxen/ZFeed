import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  SourceAccount,
  SourceAuthStatus,
  SourceCredentials,
  SourceProviderType,
} from '@/types/rss';

export const DEFAULT_LOCAL_ACCOUNT_ID = 'local-default';
const CREDENTIAL_KEY_PREFIX = 'zfeed-cred-';

export function createDefaultLocalAccount(now = Date.now()): SourceAccount {
  return {
    id: DEFAULT_LOCAL_ACCOUNT_ID,
    type: 'local',
    name: '本地 RSS',
    subtitle: '本地离线存储 · 无需账号',
    authStatus: 'ready',
    createdAt: now,
  };
}

function credentialStoreKey(accountId: string): string {
  return `${CREDENTIAL_KEY_PREFIX}${accountId.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

export async function saveSourceCredentials(
  accountId: string,
  credentials: SourceCredentials,
): Promise<void> {
  await SecureStore.setItemAsync(
    credentialStoreKey(accountId),
    JSON.stringify(credentials),
  );
}

export async function loadSourceCredentials(
  accountId: string,
): Promise<SourceCredentials | null> {
  const raw = await SecureStore.getItemAsync(credentialStoreKey(accountId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as SourceCredentials)
      : null;
  } catch {
    return null;
  }
}

export async function deleteSourceCredentials(
  accountId: string,
): Promise<void> {
  await SecureStore.deleteItemAsync(credentialStoreKey(accountId)).catch(
    () => undefined,
  );
}

const sourceAccountStorage = {
  getItem: (name: string) => SecureStore.getItemAsync(name),
  setItem: (name: string, value: string) =>
    SecureStore.setItemAsync(name, value),
  removeItem: (name: string) => SecureStore.deleteItemAsync(name),
};

interface PersistedSourceState {
  accounts: SourceAccount[];
  activeAccountId: string;
}

interface SourceStoreState extends PersistedSourceState {
  sessionVersion: number;
  hasHydrated: boolean;
  markHydrated: () => void;
  getActiveAccount: () => SourceAccount;
  setActiveAccount: (accountId: string) => void;
  upsertAccount: (account: SourceAccount, activate?: boolean) => void;
  updateAccountStatus: (
    accountId: string,
    patch: Partial<
      Pick<
        SourceAccount,
        | 'name'
        | 'subtitle'
        | 'baseUrl'
        | 'userName'
        | 'userEmail'
        | 'avatarUrl'
        | 'authStatus'
        | 'lastSyncedAt'
        | 'lastError'
      >
    >,
  ) => void;
  removeAccount: (accountId: string) => boolean;
}

function isValidProviderType(value: unknown): value is SourceProviderType {
  return value === 'local' || value === 'feedly' || value === 'inoreader';
}

function isValidAuthStatus(value: unknown): value is SourceAuthStatus {
  return value === 'ready' || value === 'needs_auth' || value === 'error';
}

function sanitizeAccounts(rawAccounts: unknown): SourceAccount[] {
  if (!Array.isArray(rawAccounts)) return [createDefaultLocalAccount()];
  const accounts: SourceAccount[] = [];
  const seen = new Set<string>();
  for (const item of rawAccounts) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      !record.id.trim() ||
      !isValidProviderType(record.type) ||
      typeof record.name !== 'string' ||
      !record.name.trim()
    ) {
      continue;
    }
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    accounts.push({
      id: record.id,
      type: record.type,
      name: record.name.trim(),
      subtitle:
        typeof record.subtitle === 'string' ? record.subtitle : undefined,
      baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : undefined,
      userName:
        typeof record.userName === 'string' ? record.userName : undefined,
      userEmail:
        typeof record.userEmail === 'string' ? record.userEmail : undefined,
      avatarUrl:
        typeof record.avatarUrl === 'string' ? record.avatarUrl : undefined,
      authStatus: isValidAuthStatus(record.authStatus)
        ? record.authStatus
        : 'ready',
      lastSyncedAt:
        typeof record.lastSyncedAt === 'number'
          ? record.lastSyncedAt
          : undefined,
      lastError: typeof record.lastError === 'string' ? record.lastError : null,
      createdAt:
        typeof record.createdAt === 'number' ? record.createdAt : Date.now(),
    });
  }
  if (!accounts.some((account) => account.type === 'local')) {
    accounts.unshift(createDefaultLocalAccount());
  }
  return accounts;
}

function sanitizePersistedSourceState(
  persistedState: unknown,
): PersistedSourceState {
  const record =
    persistedState && typeof persistedState === 'object'
      ? (persistedState as Record<string, unknown>)
      : {};
  const accounts = sanitizeAccounts(record.accounts);
  const activeAccountId =
    typeof record.activeAccountId === 'string' &&
    accounts.some((account) => account.id === record.activeAccountId)
      ? record.activeAccountId
      : (accounts[0]?.id ?? DEFAULT_LOCAL_ACCOUNT_ID);
  return { accounts, activeAccountId };
}

export const useSourceStore = create<SourceStoreState>()(
  persist(
    (set, get) => ({
      accounts: [createDefaultLocalAccount()],
      activeAccountId: DEFAULT_LOCAL_ACCOUNT_ID,
      sessionVersion: 0,
      hasHydrated: false,
      markHydrated: () => set({ hasHydrated: true }),
      getActiveAccount: () => {
        const { accounts, activeAccountId } = get();
        return (
          accounts.find((account) => account.id === activeAccountId) ??
          accounts[0] ??
          createDefaultLocalAccount()
        );
      },
      setActiveAccount: (accountId) =>
        set((state) => {
          if (!state.accounts.some((account) => account.id === accountId)) {
            return state;
          }
          if (state.activeAccountId === accountId) return state;
          return {
            activeAccountId: accountId,
            sessionVersion: state.sessionVersion + 1,
          };
        }),
      upsertAccount: (account, activate = true) =>
        set((state) => {
          const exists = state.accounts.some((item) => item.id === account.id);
          const accounts = exists
            ? state.accounts.map((item) =>
                item.id === account.id ? account : item,
              )
            : [...state.accounts, account];
          const nextActiveId = activate ? account.id : state.activeAccountId;
          return {
            accounts,
            activeAccountId: nextActiveId,
            sessionVersion:
              activate && state.activeAccountId !== nextActiveId
                ? state.sessionVersion + 1
                : state.sessionVersion,
          };
        }),
      updateAccountStatus: (accountId, patch) =>
        set((state) => ({
          accounts: state.accounts.map((account) =>
            account.id === accountId ? { ...account, ...patch } : account,
          ),
        })),
      removeAccount: (accountId) => {
        const state = get();
        const target = state.accounts.find((item) => item.id === accountId);
        if (!target) return false;
        const localAccounts = state.accounts.filter(
          (item) => item.type === 'local',
        );
        if (target.type === 'local' && localAccounts.length <= 1) {
          return false;
        }
        const remaining = state.accounts.filter(
          (item) => item.id !== accountId,
        );
        const nextActiveId =
          state.activeAccountId === accountId
            ? (remaining[0]?.id ?? DEFAULT_LOCAL_ACCOUNT_ID)
            : state.activeAccountId;
        set({
          accounts: remaining,
          activeAccountId: nextActiveId,
          sessionVersion:
            state.activeAccountId === accountId
              ? state.sessionVersion + 1
              : state.sessionVersion,
        });
        return true;
      },
    }),
    {
      name: 'zfeed-sources-storage',
      storage: createJSONStorage(() => sourceAccountStorage),
      version: 1,
      partialize: (state): PersistedSourceState => ({
        accounts: state.accounts,
        activeAccountId: state.activeAccountId,
      }),
      migrate: (persistedState: unknown) =>
        sanitizePersistedSourceState(persistedState),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...sanitizePersistedSourceState(persistedState),
      }),
      onRehydrateStorage: () => (state) => {
        state?.markHydrated();
      },
    },
  ),
);

export function getSourceSessionVersion(): number {
  return useSourceStore.getState().sessionVersion;
}

export function getActiveSourceAccount(): SourceAccount {
  return useSourceStore.getState().getActiveAccount();
}
