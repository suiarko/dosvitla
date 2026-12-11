import type {
  DtekRegion,
  ScheduleSnapshot,
  ThemeMode,
} from '../../src/shared/types';

export interface ExtensionLocation {
  id: string;
  name: string;
  region: DtekRegion;
  queue: string;
  city?: string;
  street?: string;
  house?: string;
}

export interface ExtensionConfig {
  region: DtekRegion;
  queue: string;
  label: string;
  city?: string;
  street?: string;
  house?: string;
  /** Optional custom Cloudflare Worker URL (e.g. https://api.dosvitla.app or http://127.0.0.1:8787) */
  apiBaseUrl?: string;
}

export type AlertLeadMinutes = 0 | 10 | 15 | 30 | 60;

export interface ExtensionUpdateInfo {
  latestVersion: string;
  downloadUrl: string;
  checkedAt: string;
}

export interface ExtensionStoredState {
  config: ExtensionConfig | null;
  locations: ExtensionLocation[];
  activeLocationId: string | null;
  themeMode: ThemeMode;
  monoMode: boolean;
  snapshot: ScheduleSnapshot | null;
  isOffline: boolean;
  lastError: string | null;
  notificationsEnabled: boolean;
  alertLeadMinutes: AlertLeadMinutes;
  alertScheduleChanges: boolean;
  alertEmergency: boolean;
  updateAvailable: ExtensionUpdateInfo | null;
  sentNotificationKeys: Record<string, string>; // key -> YYYY-MM-DD
}

const DEFAULT_STATE: ExtensionStoredState = {
  config: null,
  locations: [],
  activeLocationId: null,
  themeMode: 'system',
  monoMode: false,
  snapshot: null,
  isOffline: false,
  lastError: null,
  notificationsEnabled: true,
  alertLeadMinutes: 30,
  alertScheduleChanges: true,
  alertEmergency: true,
  updateAvailable: null,
  sentNotificationKeys: {},
};

const STORAGE_KEY = 'dosvitla_state_v1';

export async function readExtensionState(): Promise<ExtensionStoredState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY] as Partial<ExtensionStoredState> | undefined;
  const merged: ExtensionStoredState = {
    ...DEFAULT_STATE,
    ...(raw ?? {}),
    locations: Array.isArray(raw?.locations) ? raw.locations : [],
    sentNotificationKeys: { ...(raw?.sentNotificationKeys ?? {}) },
  };

  // Migrate single config into locations list seamlessly
  if (merged.config && merged.locations.length === 0) {
    const migrated: ExtensionLocation = {
      id: 'default',
      name: merged.config.label || 'Дім',
      region: merged.config.region,
      queue: merged.config.queue,
      city: merged.config.city,
      street: merged.config.street,
      house: merged.config.house,
    };
    merged.locations = [migrated];
    merged.activeLocationId = migrated.id;
  }

  return merged;
}

export async function writeExtensionState(
  patch: Partial<ExtensionStoredState>,
): Promise<ExtensionStoredState> {
  const current = await readExtensionState();
  const next: ExtensionStoredState = {
    ...current,
    ...patch,
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}
