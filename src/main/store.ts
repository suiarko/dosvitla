import { app } from 'electron';
import Store from 'electron-store';
import type {
  AddressConfig,
  ScheduleSnapshot,
  ThemeMode,
  UpdateMode,
} from '../shared/types';

export interface WindowPosition {
  x: number;
  y: number;
}

export interface ResolvedQueueEntry {
  addressKey: string;
  queue: string;
}

interface PersistedSchema {
  address: AddressConfig | null;
  resolvedQueue: ResolvedQueueEntry | null;
  alwaysOnTop: boolean;
  themeMode: ThemeMode;
  monoMode: boolean;
  snapEnabled: boolean;
  windowPosition: WindowPosition | null;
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
        resolvedQueue: null,
        alwaysOnTop: true,
        themeMode: 'system',
        monoMode: false,
        snapEnabled: true,
        windowPosition: null,
        updateMode: 'auto',
        cachedSnapshot: null,
        sentNotificationKeys: {},
      },
    });
  }
  return storeInstance;
}

export function makeAddressKey(address: AddressConfig): string {
  return [
    address.region,
    address.city.trim().toLowerCase(),
    address.street.trim().toLowerCase(),
    address.house.trim().toLowerCase(),
    (address.queue ?? '').trim().toLowerCase(),
  ].join('|');
}

export const appStore = {
  getAddress(): AddressConfig | null {
    return getStore().get('address');
  },
  setAddress(address: AddressConfig): void {
    const prev = getStore().get('address');
    const prevKey = prev ? makeAddressKey(prev) : null;
    const nextKey = makeAddressKey(address);
    getStore().set('address', address);
    if (prevKey !== nextKey) {
      getStore().set('resolvedQueue', null);
    }
  },

  getResolvedQueueFor(address: AddressConfig): string | null {
    const entry = getStore().get('resolvedQueue');
    if (!entry) return null;
    return entry.addressKey === makeAddressKey(address) ? entry.queue : null;
  },
  setResolvedQueue(address: AddressConfig, queue: string): void {
    getStore().set('resolvedQueue', {
      addressKey: makeAddressKey(address),
      queue: queue.trim().replace(/^GPV/i, ''),
    });
  },

  getAlwaysOnTop(): boolean {
    return getStore().get('alwaysOnTop');
  },
  setAlwaysOnTop(value: boolean): void {
    getStore().set('alwaysOnTop', value);
  },

  getThemeMode(): ThemeMode {
    return getStore().get('themeMode');
  },
  setThemeMode(mode: ThemeMode): void {
    getStore().set('themeMode', mode);
  },

  getMonoMode(): boolean {
    return getStore().get('monoMode') ?? false;
  },
  setMonoMode(enabled: boolean): void {
    getStore().set('monoMode', enabled);
  },

  getSnapEnabled(): boolean {
    return getStore().get('snapEnabled');
  },
  setSnapEnabled(enabled: boolean): void {
    getStore().set('snapEnabled', enabled);
  },

  getWindowPosition(): WindowPosition | null {
    return getStore().get('windowPosition');
  },
  setWindowPosition(pos: WindowPosition): void {
    getStore().set('windowPosition', pos);
  },

  getUpdateMode(): UpdateMode {
    return getStore().get('updateMode');
  },
  setUpdateMode(mode: UpdateMode): void {
    getStore().set('updateMode', mode);
  },

  getCachedSnapshot(): ScheduleSnapshot | null {
    const cached = getStore().get('cachedSnapshot');
    const source = (cached as { source?: string } | null)?.source;
    if (!cached || (source !== 'dtek' && source !== 'regional')) {
      return null;
    }
    return cached;
  },
  setCachedSnapshot(snapshot: ScheduleSnapshot): void {
    getStore().set('cachedSnapshot', snapshot);
  },

  getSentNotificationKeys(todayKey: string): Set<string> {
    const raw = getStore().get('sentNotificationKeys');
    const pruned: Record<string, string> = {};
    let changed = false;

    for (const [k, dateKey] of Object.entries(raw)) {
      if (dateKey === todayKey && !k.startsWith('mock:')) {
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
};
