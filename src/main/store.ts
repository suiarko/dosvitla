import { app } from 'electron';
import Store from 'electron-store';
import type {
  AddressConfig,
  MockScenario,
  ProviderMode,
  ScheduleSnapshot,
  UpdateMode,
} from '../shared/types';

interface PersistedSchema {
  address: AddressConfig | null;
  alwaysOnTop: boolean;
  providerMode: ProviderMode;
  mockScenario: MockScenario;
  updateMode: UpdateMode;
  cachedSnapshot: ScheduleSnapshot | null;
  sentNotificationKeys: Record<string, string>; // key -> YYYY-MM-DD
}

let storeInstance: Store<PersistedSchema> | null = null;

function getStore(): Store<PersistedSchema> {
  if (!storeInstance) {
    storeInstance = new Store<PersistedSchema>({
      name: 'dtek-widget-config',
      cwd: app.getPath('userData'),
      defaults: {
        address: null,
        alwaysOnTop: true,
        providerMode: app.isPackaged ? 'dtek' : 'mock',
        mockScenario: 'power_on',
        updateMode: 'auto',
        cachedSnapshot: null,
        sentNotificationKeys: {},
      },
    });
  }
  return storeInstance;
}

export const appStore = {
  getAddress(): AddressConfig | null {
    return getStore().get('address');
  },
  setAddress(address: AddressConfig): void {
    getStore().set('address', address);
  },

  getAlwaysOnTop(): boolean {
    return getStore().get('alwaysOnTop');
  },
  setAlwaysOnTop(value: boolean): void {
    getStore().set('alwaysOnTop', value);
  },

  getProviderMode(): ProviderMode {
    return getStore().get('providerMode');
  },
  setProviderMode(mode: ProviderMode): void {
    getStore().set('providerMode', mode);
  },

  getMockScenario(): MockScenario {
    return getStore().get('mockScenario');
  },
  setMockScenario(scenario: MockScenario): void {
    getStore().set('mockScenario', scenario);
  },

  getUpdateMode(): UpdateMode {
    return getStore().get('updateMode');
  },
  setUpdateMode(mode: UpdateMode): void {
    getStore().set('updateMode', mode);
  },

  getCachedSnapshot(): ScheduleSnapshot | null {
    return getStore().get('cachedSnapshot');
  },
  setCachedSnapshot(snapshot: ScheduleSnapshot): void {
    getStore().set('cachedSnapshot', snapshot);
  },

  getSentNotificationKeys(todayKey: string): Set<string> {
    const raw = getStore().get('sentNotificationKeys');
    const pruned: Record<string, string> = {};
    let changed = false;

    for (const [k, dateKey] of Object.entries(raw)) {
      if (dateKey === todayKey) {
        pruned[k] = dateKey;
      } else {
        changed = true;
      }
    }

    if (changed) {
      getStore().set('sentNotificationKeys', pruned);
    }

    return new Set(Object.keys(pruned));
  },

  markNotificationSent(key: string, todayKey: string): void {
    const raw = getStore().get('sentNotificationKeys');
    raw[key] = todayKey;
    getStore().set('sentNotificationKeys', raw);
  },

  clearMockNotificationKeys(): void {
    const raw = getStore().get('sentNotificationKeys');
    const filtered: Record<string, string> = {};
    for (const [k, dateKey] of Object.entries(raw)) {
      if (!k.startsWith('mock:')) {
        filtered[k] = dateKey;
      }
    }
    getStore().set('sentNotificationKeys', filtered);
  },
};
