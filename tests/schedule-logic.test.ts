import { describe, expect, it } from 'vitest';
import {
  buildHourlySlotsFromIntervals,
  deriveStatus,
  evaluateNotifications,
  isNewerVersion,
} from '../src/shared/schedule-logic';
import type { ScheduleSnapshot } from '../src/shared/types';
import { MockScheduleProvider } from '../src/main/providers/mock-provider';
import { parseYasnoDaySchedule } from '../src/main/providers/dtek-provider';
import { computeSnappedPosition, getWidgetGeometry } from '../src/shared/window-snap';

function makeSnapshot(overrides: Partial<ScheduleSnapshot> = {}): ScheduleSnapshot {
  const outageIntervals = overrides.outageIntervals ?? [
    { startMinute: 14 * 60, endMinute: 17 * 60 },
  ];
  return {
    dateKey: '2026-12-10',
    outageIntervals,
    hourlySlots: buildHourlySlotsFromIntervals(outageIntervals),
    emergency: null,
    fetchedAt: '2026-12-10T10:00:00.000Z',
    source: 'dtek',
    ...overrides,
  };
}

describe('deriveStatus', () => {
  it('returns power_on with countdown before next scheduled outage', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 12, 15, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_on');
    expect(status.minutesRemaining).toBe(105);
    expect(status.targetTimeLabel).toBe('14:00');
    expect(status.trayTitle).toBe('-01:45');
  });

  it('returns power_on with null remaining when no more outages today', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 19, 0, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_on');
    expect(status.minutesRemaining).toBeNull();
    expect(status.trayTitle).toBe('Є світло');
  });

  it('returns power_off with restore time and countdown during outage', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 15, 20, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_off');
    expect(status.targetTimeLabel).toBe('17:00');
    expect(status.minutesRemaining).toBe(100);
    expect(status.trayTitle).toBe('до 17:00');
  });

  it('returns emergency when emergency info overrides schedule', () => {
    const snap = makeSnapshot({
      emergency: { reason: 'Екстрені відключення', restoreAt: '18:30' },
    });
    const status = deriveStatus(snap, new Date(2026, 11, 10, 12, 0, 0));

    expect(status.state).toBe('emergency');
    expect(status.targetTimeLabel).toBe('18:30');
    expect(status.trayTitle).toBe('Аварія');
  });
});

describe('evaluateNotifications (30m, 10m, emergency + dedup)', () => {
  it('fires 30-minute warning once and prevents duplicates', () => {
    const snap = makeSnapshot();
    const sent = new Set<string>();
    const t25 = new Date(2026, 11, 10, 13, 35, 0);

    const first = evaluateNotifications(snap, sent, t25);
    expect(first).toHaveLength(1);
    expect(first[0].title).toContain('30 хв');

    sent.add(first[0].key);
    const second = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 13, 45, 0));
    expect(second).toHaveLength(0);
  });

  it('fires 10-minute warning separately after 30-minute warning', () => {
    const snap = makeSnapshot();
    const sent = new Set<string>();

    const warn30 = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 13, 35, 0));
    sent.add(warn30[0].key);

    const warn10 = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 13, 52, 0));
    expect(warn10).toHaveLength(1);
    expect(warn10[0].title).toContain('10 хв');

    sent.add(warn10[0].key);
    const duplicate = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 13, 55, 0));
    expect(duplicate).toHaveLength(0);
  });

  it('fires emergency push immediately and deduplicates identical emergency', () => {
    const snap = makeSnapshot({
      emergency: { reason: 'Аварійне відключення', restoreAt: '19:00' },
    });
    const sent = new Set<string>();

    const first = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 12, 0, 0));
    expect(first).toHaveLength(1);
    expect(first[0].title).toContain('Аварійне');

    sent.add(first[0].key);
    const second = evaluateNotifications(snap, sent, new Date(2026, 11, 10, 12, 10, 0));
    expect(second).toHaveLength(0);
  });
});

describe('MockScheduleProvider', () => {
  const addr = { region: 'kyiv' as const, city: 'м. Київ', street: 'Хрещатик', house: '22' };

  it('triggers immediate 10-min notification for outage_in_10m scenario', async () => {
    const provider = new MockScheduleProvider('outage_in_10m');
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const snapshot = await provider.fetchSchedule(addr, now);
    const pending = evaluateNotifications(snapshot, new Set(), now);

    expect(pending).toHaveLength(1);
    expect(pending[0].title).toContain('10 хв');
  });

  it('triggers immediate emergency notification for emergency scenario', async () => {
    const provider = new MockScheduleProvider('emergency');
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const snapshot = await provider.fetchSchedule(addr, now);
    const pending = evaluateNotifications(snapshot, new Set(), now);

    expect(pending).toHaveLength(1);
    expect(pending[0].title).toContain('Аварійне');
  });
});

describe('parseYasnoDaySchedule', () => {
  it('parses definite slots into intervals and 24 hourly slots', () => {
    const snap = parseYasnoDaySchedule(
      {
        status: 'ScheduleApplies',
        slots: [
          { start: 0, end: 480, type: 'NotPlanned' },
          { start: 480, end: 780, type: 'Definite' },
          { start: 780, end: 1440, type: 'NotPlanned' },
        ],
      },
      '50.1',
      new Date(2026, 11, 10, 12, 0, 0),
    );

    expect(snap.queueName).toBe('Черга 50.1');
    expect(snap.emergency).toBeNull();
    expect(snap.outageIntervals).toEqual([{ startMinute: 480, endMinute: 780 }]);
    expect(snap.hourlySlots[8]).toBe('off');
    expect(snap.hourlySlots[13]).toBe('on');
  });

  it('detects emergency status', () => {
    const snap = parseYasnoDaySchedule(
      { status: 'EmergencyShutdowns', slots: [] },
      '3.1',
      new Date(2026, 11, 10, 12, 0, 0),
    );

    expect(snap.emergency).not.toBeNull();
  });
});

describe('isNewerVersion', () => {
  it('compares semantic versions accurately', () => {
    expect(isNewerVersion('0.2.0', '0.1.0')).toBe(true);
    expect(isNewerVersion('v1.0.0', '0.9.9')).toBe(true);
    expect(isNewerVersion('0.1.1', '0.1.0')).toBe(true);
    expect(isNewerVersion('0.1.0', '0.1.0')).toBe(false);
    expect(isNewerVersion('0.0.9', '0.1.0')).toBe(false);
  });
});

describe('window-snap (OS standard widget sizes & magnetic grid)', () => {
  it('uses Apple WidgetKit systemMedium dimensions on macOS and Fluent Medium on Windows', () => {
    const mac = getWidgetGeometry('darwin');
    const win = getWidgetGeometry('win32');

    expect(mac).toMatchObject({ width: 364, height: 170, cornerRadius: 22, outerMargin: 16 });
    expect(win).toMatchObject({ width: 360, height: 180, cornerRadius: 12, outerMargin: 12 });
  });

  it('magnetically snaps near macOS desktop widget edges and grid slots', () => {
    const mac = getWidgetGeometry('darwin');
    const workArea = { x: 0, y: 25, width: 1440, height: 875 };

    // Near top-right macOS widget slot (1440 - 16 - 364 = 1060, y = 25 + 16 = 41)
    const snapped = computeSnappedPosition(
      { x: 1050, y: 52, width: mac.width, height: mac.height },
      workArea,
      mac,
      true,
    );
    expect(snapped).toEqual({ x: 1060, y: 41, snappedX: true, snappedY: true });

    // Second row slot on macOS Sonoma/Sequoia grid (y = 41 + 194 = 235)
    const row2 = computeSnappedPosition(
      { x: 24, y: 226, width: mac.width, height: mac.height },
      workArea,
      mac,
      true,
    );
    expect(row2).toEqual({ x: 16, y: 235, snappedX: true, snappedY: true });
  });

  it('respects snapEnabled=false while still clamping inside workArea', () => {
    const win = getWidgetGeometry('win32');
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const free = computeSnappedPosition(
      { x: 105, y: 95, width: win.width, height: win.height },
      workArea,
      win,
      false,
    );
    expect(free).toEqual({ x: 105, y: 95, snappedX: false, snappedY: false });
  });
});
