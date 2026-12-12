export type DtekRegion =
  | 'kyiv'
  | 'kyiv-region'
  | 'dnipro-dtek'
  | 'dnipro-cek'
  | 'odesa'
  | 'lviv'
  | 'ivano-frankivsk';

export type RegionInputMode = 'address' | 'queue';

export interface RegionMeta {
  id: DtekRegion;
  label: string;
  shortLabel: string;
  defaultCity: string;
  cityPlaceholder: string;
  inputMode: RegionInputMode;
  baseUrl: string;
  lookupUrl: string;
  /** Who publishes the outage data, as shown after «За даними» */
  operatorName: string;
}

export const STANDARD_QUEUES: readonly string[] = [
  '1.1',
  '1.2',
  '2.1',
  '2.2',
  '3.1',
  '3.2',
  '4.1',
  '4.2',
  '5.1',
  '5.2',
  '6.1',
  '6.2',
];

export const DTEK_REGIONS: ReadonlyArray<RegionMeta> = [
  {
    id: 'kyiv',
    label: 'м. Київ (ДТЕК КЕМ)',
    shortLabel: 'м. Київ',
    defaultCity: 'м. Київ',
    cityPlaceholder: 'м. Київ',
    inputMode: 'address',
    baseUrl: 'https://www.dtek-kem.com.ua',
    lookupUrl: 'https://www.dtek-kem.com.ua/ua/shutdowns',
    operatorName: 'ДТЕК',
  },
  {
    id: 'kyiv-region',
    label: 'Київська обл. (ДТЕК КРЕМ)',
    shortLabel: 'Київська обл.',
    defaultCity: '',
    cityPlaceholder: 'Місто (напр. Ірпінь)',
    inputMode: 'address',
    baseUrl: 'https://www.dtek-krem.com.ua',
    lookupUrl: 'https://www.dtek-krem.com.ua/ua/shutdowns',
    operatorName: 'ДТЕК',
  },
  {
    id: 'dnipro-dtek',
    label: 'Дніпропетровська обл. (ДТЕК)',
    shortLabel: 'Дніпро (ДТЕК)',
    defaultCity: 'м. Дніпро',
    cityPlaceholder: 'Місто (напр. Дніпро)',
    inputMode: 'address',
    baseUrl: 'https://www.dtek-dnem.com.ua',
    lookupUrl: 'https://www.dtek-dnem.com.ua/ua/shutdowns',
    operatorName: 'ДТЕК',
  },
  {
    id: 'dnipro-cek',
    label: 'Дніпропетровська обл. (ЦЕК)',
    shortLabel: 'Дніпро (ЦЕК)',
    defaultCity: 'м. Дніпро',
    cityPlaceholder: 'Місто (напр. Дніпро)',
    inputMode: 'address',
    baseUrl: 'https://cek.dp.ua',
    lookupUrl: 'https://static.yasno.ua/dnipro/outages',
    operatorName: 'ЦЕК',
  },
  {
    id: 'odesa',
    label: 'Одеська обл. (ДТЕК ОЕМ)',
    shortLabel: 'Одеська обл.',
    defaultCity: 'м. Одеса',
    cityPlaceholder: 'Місто (напр. Одеса)',
    inputMode: 'address',
    baseUrl: 'https://www.dtek-oem.com.ua',
    lookupUrl: 'https://www.dtek-oem.com.ua/ua/shutdowns',
    operatorName: 'ДТЕК',
  },
  {
    id: 'lviv',
    label: 'Львівська обл. (Львівобленерго)',
    shortLabel: 'Львівська обл.',
    defaultCity: 'м. Львів',
    cityPlaceholder: 'Місто (напр. Львів)',
    inputMode: 'address',
    baseUrl: 'https://poweron.loe.lviv.ua',
    lookupUrl: 'https://poweron.loe.lviv.ua/',
    operatorName: 'Львівобленерго',
  },
  {
    id: 'ivano-frankivsk',
    label: 'Івано-Франківська обл. (Прикарпаття)',
    shortLabel: 'Івано-Франківськ',
    defaultCity: 'м. Івано-Франківськ',
    cityPlaceholder: 'Місто (напр. Івано-Франківськ)',
    inputMode: 'address',
    baseUrl: 'https://svitlo.oe.if.ua',
    lookupUrl: 'https://svitlo.oe.if.ua/',
    operatorName: 'Прикарпаттяобленерго',
  },
];

export function getRegionMeta(region: DtekRegion): RegionMeta {
  return DTEK_REGIONS.find((r) => r.id === region) ?? DTEK_REGIONS[0];
}

export interface AddressConfig {
  region: DtekRegion;
  city: string;
  street: string;
  house: string;
  /** Explicit queue (e.g. "1.1".."6.2") for queue-based regional oblenergos */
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

export type ScheduleType = 'standard' | 'emergency';

export interface ScheduleSnapshot {
  /** Local calendar day key: YYYY-MM-DD */
  dateKey: string;
  /** Explicitly indicates whether standard schedules or emergency outages are active */
  scheduleType: ScheduleType;
  /** 24 entries for hours 00..23 of today */
  hourlySlots: HourSlotStatus[];
  /** Sorted, non-overlapping scheduled outage intervals for today */
  outageIntervals: OutageInterval[];
  /** Non-null when emergency / unscheduled outages override the schedule */
  emergency: EmergencyInfo | null;
  /** Automatically resolved or selected queue label, e.g. "Черга 3.1" */
  queueName?: string;
  /** ISO string of last successful fetch */
  fetchedAt: string;
  source: 'dtek' | 'regional';
}

export type PowerState = 'power_on' | 'power_off' | 'emergency';

export interface DerivedStatus {
  state: PowerState;
  scheduleType: ScheduleType;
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
  alwaysOnTop: boolean;
  themeMode: ThemeMode;
  monoMode: boolean;
  snapEnabled: boolean;
  dimensions: WidgetDimensions;
  snapshot: ScheduleSnapshot | null;
  isOffline: boolean;
  needsQueueDiscovery: boolean;
  lastError: string | null;
  isRefreshing: boolean;
  update: UpdateState;
}

export interface DtekApi {
  getState: () => Promise<AppState>;
  saveAddress: (address: AddressConfig) => Promise<AppState>;
  refreshNow: () => Promise<AppState>;
  openDtekQueueLookup: (region?: DtekRegion) => Promise<AppState>;
  /** Opens the operator's outage page in the default browser */
  openOutagePage: (region: DtekRegion) => Promise<void>;
  setAlwaysOnTop: (enabled: boolean) => Promise<AppState>;
  setThemeMode: (mode: ThemeMode) => Promise<AppState>;
  setMonoMode: (enabled: boolean) => Promise<AppState>;
  setSnapEnabled: (enabled: boolean) => Promise<AppState>;
  setUpdateMode: (mode: UpdateMode) => Promise<AppState>;
  checkForUpdates: () => Promise<AppState>;
  installUpdate: () => Promise<void>;
  minimizeToTray: () => Promise<void>;
  onStateChange: (listener: (state: AppState) => void) => () => void;
}
