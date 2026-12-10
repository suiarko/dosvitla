import type { ScheduleProvider } from '../../shared/provider';
import {
  buildHourlySlotsFromIntervals,
  formatLocalDateKey,
  formatMinutesAsClock,
  normalizeIntervals,
} from '../../shared/schedule-logic';
import type {
  AddressConfig,
  MockScenario,
  OutageInterval,
  ScheduleSnapshot,
} from '../../shared/types';

export class MockScheduleProvider implements ScheduleProvider {
  readonly id = 'mock' as const;
  readonly name = 'Mock Dev Provider';

  private scenario: MockScenario;

  constructor(initialScenario: MockScenario = 'power_on') {
    this.scenario = initialScenario;
  }

  setScenario(scenario: MockScenario): void {
    this.scenario = scenario;
  }

  getScenario(): MockScenario {
    return this.scenario;
  }

  async fetchSchedule(_address: AddressConfig, now: Date = new Date()): Promise<ScheduleSnapshot> {
    const dateKey = formatLocalDateKey(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    if (this.scenario === 'emergency') {
      const restoreMin = Math.min(1435, nowMin + 150);
      return {
        dateKey,
        hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
        outageIntervals: [],
        emergency: {
          reason: 'Екстрені відключення за командою НЕК «Укренерго»',
          restoreAt: formatMinutesAsClock(restoreMin),
        },
        queueName: 'Черга 3.1 (Mock)',
        fetchedAt: now.toISOString(),
        source: 'mock',
      };
    }

    let intervals: OutageInterval[] = [];

    if (this.scenario === 'outage_in_10m') {
      // Outage starts in exactly 10 minutes so the 10-min OS push fires immediately
      const start = Math.min(1420, nowMin + 10);
      const end = Math.min(1440, start + 180);
      intervals = [
        ...(nowMin >= 360 ? [{ startMinute: 120, endMinute: 300 }] : []),
        { startMinute: start, endMinute: end },
      ];
    } else if (this.scenario === 'power_off') {
      // Currently inside an active outage ending in ~1h 45m
      const start = Math.max(0, nowMin - 75);
      const end = Math.min(1440, nowMin + 105);
      intervals = [
        { startMinute: start, endMinute: end },
        ...(end + 180 < 1410 ? [{ startMinute: end + 180, endMinute: Math.min(1440, end + 360) }] : []),
      ];
    } else {
      // 'power_on': Light is currently ON, next outage in ~2h 15m (if room remains today)
      const nextStart = nowMin + 135;
      const pastEnd = Math.max(0, nowMin - 90);
      const pastStart = Math.max(0, pastEnd - 180);

      if (pastEnd - pastStart >= 60) {
        intervals.push({ startMinute: pastStart, endMinute: pastEnd });
      }
      if (nextStart < 1410) {
        intervals.push({
          startMinute: nextStart,
          endMinute: Math.min(1440, nextStart + 210),
        });
      }
    }

    const normalized = normalizeIntervals(intervals);
    return {
      dateKey,
      hourlySlots: buildHourlySlotsFromIntervals(normalized),
      outageIntervals: normalized,
      emergency: null,
      queueName: 'Черга 3.1 (Mock)',
      fetchedAt: now.toISOString(),
      source: 'mock',
    };
  }
}
