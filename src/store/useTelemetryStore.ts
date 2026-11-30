import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

const telemetryStorage = {
  getItem: (name: string) => SecureStore.getItemAsync(name),
  setItem: (name: string, value: string) =>
    SecureStore.setItemAsync(name, value),
  removeItem: (name: string) => SecureStore.deleteItemAsync(name),
};

interface TelemetryState {
  enabled: boolean;
  hasHydrated: boolean;
  setEnabled: (enabled: boolean) => void;
  markHydrated: () => void;
}

export const useTelemetryStore = create<TelemetryState>()(
  persist(
    (set) => ({
      enabled: false,
      hasHydrated: false,
      setEnabled: (enabled) => set({ enabled }),
      markHydrated: () => set({ hasHydrated: true }),
    }),
    {
      name: 'zfeed-telemetry-storage',
      storage: createJSONStorage(() => telemetryStorage),
      partialize: (state) => ({ enabled: state.enabled }),
      onRehydrateStorage: () => (state) => {
        state?.markHydrated();
      },
    },
  ),
);
