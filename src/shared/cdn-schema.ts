import type {
  DtekRegion,
  EmergencyInfo,
  HourSlotStatus,
  OutageInterval,
  ScheduleSnapshot,
  ScheduleType,
} from './types';

export type CdnScheduleSource = 'yasno' | 'mirror' | 'loe' | 'prykarpattia';

export interface NormalizedQueueSchedule {
  scheduleType: ScheduleType;
  hourlySlots: HourSlotStatus[];
  outageIntervals: OutageInterval[];
  emergency: EmergencyInfo | null;
}

export interface NormalizedRegionPayload {
  version: 1;
  region: DtekRegion;
  /** Local Kyiv date key: YYYY-MM-DD */
  dateKey: string;
  /** ISO timestamp when worker collected this region */
  updatedAt: string;
  source: CdnScheduleSource;
  queues: Record<string, NormalizedQueueSchedule>;
}

export interface YasnoLookupResult {
  groupKey: string;
  matchedAddress: string;
  note?: string;
}

export function extractQueueSnapshot(
  payload: NormalizedRegionPayload,
  queue: string,
): ScheduleSnapshot | null {
  const normalizedQueue = queue.trim().replace(/^GPV/i, '');
  const entry = payload.queues[normalizedQueue];
  if (!entry) return null;

  return {
    dateKey: payload.dateKey,
    scheduleType: entry.scheduleType,
    hourlySlots: entry.hourlySlots,
    outageIntervals: entry.outageIntervals,
    emergency: entry.emergency,
    queueName: `Черга ${normalizedQueue}`,
    fetchedAt: payload.updatedAt,
    source: payload.source === 'loe' || payload.source === 'prykarpattia' ? 'regional' : 'dtek',
  };
}
