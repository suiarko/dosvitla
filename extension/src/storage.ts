import type {
  DtekRegion,
  ScheduleSnapshot,
  ThemeMode,
} from '../../src/shared/types';

export interface ExtensionConfig {
  region: DtekRegion;
  queue: string;
  label: string;
  /** Optional custom Cloudflare Worker URL (e.g. https://api.dosvitla.app or http://127.0.0.1:8787) */
  apiBaseUrl?: string;
}

export interface ExtensionStoredState {
  config: ExtensionConfig | null;
  themeMode: ThemeMode;
  snapshot: ScheduleSnapshot | null;
  isOffline: boolean;
  lastError: string | null;
  notificationsEnabled: boolean;
  sentNotificationKeys: Record<string, string>; // key -> YYYY-MM-DD
}

const DEFAULT_STATE: ExtensionStoredState = {
  config: null,
  themeMode: 'system',
  snapshot: null,
  isOffline: false,
  lastError: null,
  notificationsEnabled: true,
  sentNotificationKeys: {},
};

const STORAGE_KEY = 'dosvitla_state_v1';

export async function readExtensionState(): Promise<ExtensionStoredState> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY] as Partial<ExtensionStoredState> | undefined;
  return {
    ...DEFAULT_STATE,
    ...(raw ?? {}),
    sentNotificationKeys: { ...(raw?.sentNotificationKeys ?? {}) },
  };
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
