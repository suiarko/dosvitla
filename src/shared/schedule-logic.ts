import type {
  DerivedStatus,
  HourSlotStatus,
  OutageInterval,
  ScheduleSnapshot,
} from './types';

export interface PendingNotification {
  key: string;
  title: string;
  body: string;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);

  const a = parse(candidate);
  const b = parse(current);
  const len = Math.max(a.length, b.length, 3);

  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatMinutesAsClock(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatDurationHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.ceil(totalMinutes));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function formatIsoToHHMM(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function normalizeIntervals(intervals: OutageInterval[]): OutageInterval[] {
  const valid = intervals
    .map((i) => ({
      startMinute: Math.max(0, Math.min(1440, Math.round(i.startMinute))),
      endMinute: Math.max(0, Math.min(1440, Math.round(i.endMinute))),
    }))
    .filter((i) => i.endMinute > i.startMinute)
    .sort((a, b) => a.startMinute - b.startMinute);

  const merged: OutageInterval[] = [];
  for (const current of valid) {
    const prev = merged[merged.length - 1];
    if (prev && current.startMinute <= prev.endMinute) {
      prev.endMinute = Math.max(prev.endMinute, current.endMinute);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
}

export function buildHourlySlotsFromIntervals(
  intervals: OutageInterval[],
  possibleHours: ReadonlySet<number> = new Set(),
): HourSlotStatus[] {
  const merged = normalizeIntervals(intervals);
  const slots: HourSlotStatus[] = [];

  for (let hour = 0; hour < 24; hour++) {
    const hStart = hour * 60;
    const hEnd = hStart + 60;
    let offMinutes = 0;

    for (const iv of merged) {
      const overlapStart = Math.max(hStart, iv.startMinute);
      const overlapEnd = Math.min(hEnd, iv.endMinute);
      if (overlapEnd > overlapStart) {
        offMinutes += overlapEnd - overlapStart;
      }
    }

    if (offMinutes >= 30) {
      slots.push('off');
    } else if (offMinutes > 0 || possibleHours.has(hour)) {
      slots.push('maybe');
    } else {
      slots.push('on');
    }
  }

  return slots;
}

export function deriveStatus(snapshot: ScheduleSnapshot, now: Date = new Date()): DerivedStatus {
  if (snapshot.emergency || snapshot.scheduleType === 'emergency') {
    const emergency = snapshot.emergency ?? {
      reason: 'Тривають ремонтні роботи',
    };
    const restoreSuffix = emergency.restoreAt
      ? ` Орієнтовний час відновлення: ${emergency.restoreAt}.`
      : ' Орієнтовний час відновлення уточнюється.';
    return {
      state: 'emergency',
      scheduleType: 'emergency',
      minutesRemaining: null,
      targetTimeLabel: emergency.restoreAt ?? null,
      eventMinuteKey: null,
      emergency,
      trayTitle: 'Аварія',
      trayTooltip: `ДоСвітла (Аварійне відключення): ${emergency.reason}.${restoreSuffix}`,
    };
  }

  const nowMinutes = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const intervals = normalizeIntervals(snapshot.outageIntervals);

  const activeOutage = intervals.find(
    (iv) => nowMinutes >= iv.startMinute && nowMinutes < iv.endMinute,
  );

  if (activeOutage) {
    const remaining = Math.max(1, Math.ceil(activeOutage.endMinute - nowMinutes));
    const restoreClock =
      activeOutage.endMinute >= 1440 ? '00:00' : formatMinutesAsClock(activeOutage.endMinute);
    return {
      state: 'power_off',
      scheduleType: 'standard',
      minutesRemaining: remaining,
      targetTimeLabel: restoreClock,
      eventMinuteKey: activeOutage.endMinute,
      emergency: null,
      trayTitle: `до ${restoreClock}`,
      trayTooltip: `ДоСвітла (Планове відключення): Світла немає. Орієнтовний час відновлення: ${restoreClock} (через ${formatDurationHHMM(remaining)})`,
    };
  }

  const nextOutage = intervals.find((iv) => iv.startMinute > nowMinutes);
  if (nextOutage) {
    const remaining = Math.max(1, Math.ceil(nextOutage.startMinute - nowMinutes));
    const startClock = formatMinutesAsClock(nextOutage.startMinute);
    return {
      state: 'power_on',
      scheduleType: 'standard',
      minutesRemaining: remaining,
      targetTimeLabel: startClock,
      eventMinuteKey: nextOutage.startMinute,
      emergency: null,
      trayTitle: `-${formatDurationHHMM(remaining)}`,
      trayTooltip: `ДоСвітла (Планові відключення): Світло є. Планове відключення через ${formatDurationHHMM(remaining)} (о ${startClock})`,
    };
  }

  return {
    state: 'power_on',
    scheduleType: 'standard',
    minutesRemaining: null,
    targetTimeLabel: null,
    eventMinuteKey: null,
    emergency: null,
    trayTitle: 'Є світло',
    trayTooltip: 'ДоСвітла (Планові відключення): Світло є. До кінця доби без відключень.',
  };
}

/**
 * Evaluates which native OS notifications should fire right now,
 * filtering out anything already recorded in `sentKeys`.
 */
export function evaluateNotifications(
  snapshot: ScheduleSnapshot,
  sentKeys: ReadonlySet<string>,
  now: Date = new Date(),
): PendingNotification[] {
  const status = deriveStatus(snapshot, now);
  const pending: PendingNotification[] = [];

  if (status.state === 'emergency' && status.emergency) {
    const reasonKey = status.emergency.reason.trim().toLowerCase().slice(0, 60);
    const restoreKey = (status.emergency.restoreAt ?? '').trim();
    const key = `${snapshot.source}:emergency:${snapshot.dateKey}:${reasonKey}:${restoreKey}`;

    if (!sentKeys.has(key)) {
      const hasRepairNote = /ремонт/i.test(status.emergency.reason);
      const repairPrefix = hasRepairNote ? '' : 'Тривають ремонтні роботи. ';
      const restoreLine = status.emergency.restoreAt
        ? ` Орієнтовний час відновлення: ${status.emergency.restoreAt}.`
        : ' Орієнтовний час відновлення уточнюється.';
      pending.push({
        key,
        title: 'ДоСвітла: Аварійне відключення',
        body: `${repairPrefix}${status.emergency.reason}.${restoreLine}`,
      });
    }
    return pending;
  }

  if (
    status.state === 'power_on' &&
    status.minutesRemaining !== null &&
    status.eventMinuteKey !== null &&
    status.targetTimeLabel
  ) {
    const mins = status.minutesRemaining;

    if (mins <= 10 && mins > 0) {
      const key = `${snapshot.source}:warn-10:${snapshot.dateKey}:${status.eventMinuteKey}`;
      if (!sentKeys.has(key)) {
        pending.push({
          key,
          title: 'Вимкнення світла через 10 хв',
          body: `Планове відключення о ${status.targetTimeLabel} (залишилось ~${mins} хв).`,
        });
      }
    } else if (mins <= 30 && mins > 10) {
      const key = `${snapshot.source}:warn-30:${snapshot.dateKey}:${status.eventMinuteKey}`;
      if (!sentKeys.has(key)) {
        pending.push({
          key,
          title: 'Вимкнення світла через 30 хв',
          body: `Планове відключення о ${status.targetTimeLabel} (залишилось ~${mins} хв).`,
        });
      }
    }
  }

  return pending;
}
