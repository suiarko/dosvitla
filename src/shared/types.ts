export type DtekRegion = 'kyiv' | 'kyiv-region';

export const DTEK_REGIONS: ReadonlyArray<{
  id: DtekRegion;
  label: string;
  defaultCity: string;
  baseUrl: string;
}> = [
  {
    id: 'kyiv',
    label: 'м. Київ (ДТЕК КЕМ)',
    defaultCity: 'м. Київ',
    baseUrl: 'https://www.dtek-kem.com.ua',
  },
  {
    id: 'kyiv-region',
    label: 'Київська область (ДТЕК КРЕМ)',
    defaultCity: '',
    baseUrl: 'https://www.dtek-krem.com.ua',
  },
];

export interface AddressConfig {
  region: DtekRegion;
  city: string;
  street: string;
  house: string;
  /** Optional DTEK queue (e.g. "3.1"), used as fallback for Kyiv Region */
  queue?: string;
}

export type HourSlotStatus = 'on' | 'off' | 'maybe';

export interface OutageInterval {
  /** Minutes since local midnight [0..1439] */
  startMinute: number;
  /** Minutes since local midnight (1..1440] */
  endMinute: number;
}

export interface EmergencyInfo {
  reason: string;
  restoreAt?: string;
}

export interface ScheduleSnapshot {
  /** Local calendar day key: YYYY-MM-DD */
  dateKey: string;
  /** 24 entries for hours 00..23 of today */
  hourlySlots: HourSlotStatus[];
  /** Sorted, non-overlapping scheduled outage intervals for today */
  outageIntervals: OutageInterval[];
  /** Non-null when emergency / unscheduled outages override the schedule */
  emergency: EmergencyInfo | null;
  /** Optional DTEK queue label, e.g. "Черга 3.1" */
  queueName?: string;
  /** ISO string of last successful fetch */
  fetchedAt: string;
  source: ProviderMode;
}

export type ProviderMode = 'mock' | 'dtek';

export type MockScenario = 'power_on' | 'outage_in_10m' | 'power_off' | 'emergency';

export type PowerState = 'power_on' | 'power_off' | 'emergency';

export interface DerivedStatus {
  state: PowerState;
  minutesRemaining: number | null;
  targetTimeLabel: string | null;
  eventMinuteKey: number | null;
  emergency: EmergencyInfo | null;
  trayTitle: string;
  trayTooltip: string;
}

export type ThemeMode = 'system' | 'light' | 'dark';

export type UpdateMode = 'auto' | 'manual';

export type UpdateStatusKind =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'up_to_date'
  | 'error';

export interface UpdateState {
  currentVersion: string;
  mode: UpdateMode;
  status: UpdateStatusKind;
  availableVersion?: string;
  downloadPercent?: number;
  releaseUrl?: string;
  message?: string;
}

export interface WidgetDimensions {
  platform: 'mac' | 'win';
  width: number;
  height: number;
  cornerRadius: number;
}

export interface AppState {
  address: AddressConfig | null;
  providerMode: ProviderMode;
  mockScenario: MockScenario;
  alwaysOnTop: boolean;
  themeMode: ThemeMode;
  snapEnabled: boolean;
  dimensions: WidgetDimensions;
  snapshot: ScheduleSnapshot | null;
  isOffline: boolean;
  lastError: string | null;
  isRefreshing: boolean;
  update: UpdateState;
}

export interface DtekApi {
  getState: () => Promise<AppState>;
  saveAddress: (address: AddressConfig) => Promise<AppState>;
  refreshNow: () => Promise<AppState>;
  setAlwaysOnTop: (enabled: boolean) => Promise<AppState>;
  setThemeMode: (mode: ThemeMode) => Promise<AppState>;
  setSnapEnabled: (enabled: boolean) => Promise<AppState>;
  setDevExpanded: (expanded: boolean) => Promise<void>;
  setProviderMode: (mode: ProviderMode) => Promise<AppState>;
  setMockScenario: (scenario: MockScenario) => Promise<AppState>;
  setUpdateMode: (mode: UpdateMode) => Promise<AppState>;
  checkForUpdates: () => Promise<AppState>;
  installUpdate: () => Promise<void>;
  minimizeToTray: () => Promise<void>;
  onStateChange: (listener: (state: AppState) => void) => () => void;
}
