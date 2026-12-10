import { describe, expect, it } from 'vitest';
import {
  buildHourlySlotsFromIntervals,
  deriveStatus,
  evaluateNotifications,
  isNewerVersion,
} from '../src/shared/schedule-logic';
import type { ScheduleSnapshot } from '../src/shared/types';
import {
  extractQueueFromText,
  parseYasnoDaySchedule,
} from '../src/main/providers/dtek-provider';
import {
  parseIvanoFrankivskSchedule,
  parseLvivMenuSchedule,
} from '../src/main/providers/regional-parsers';
import { extractQueueSnapshot } from '../src/shared/cdn-schema';
import { formatKyivDateKey } from '../worker/src/collectors';
import { computeSnappedPosition, getWidgetGeometry } from '../src/shared/window-snap';

function makeSnapshot(overrides: Partial<ScheduleSnapshot> = {}): ScheduleSnapshot {
  const outageIntervals = overrides.outageIntervals ?? [
    { startMinute: 14 * 60, endMinute: 17 * 60 },
  ];
  return {
    dateKey: '2026-12-10',
    scheduleType: overrides.emergency ? 'emergency' : 'standard',
    outageIntervals,
    hourlySlots: buildHourlySlotsFromIntervals(outageIntervals),
    emergency: null,
    fetchedAt: '2026-12-10T10:00:00.000Z',
    source: 'dtek',
    ...overrides,
  };
}

describe('deriveStatus', () => {
  it('returns standard power_on with countdown before next scheduled outage', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 12, 15, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_on');
    expect(status.scheduleType).toBe('standard');
    expect(status.minutesRemaining).toBe(105);
    expect(status.targetTimeLabel).toBe('14:00');
    expect(status.trayTitle).toBe('-01:45');
  });

  it('returns standard power_on with null remaining when no more outages today', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 19, 0, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_on');
    expect(status.scheduleType).toBe('standard');
    expect(status.minutesRemaining).toBeNull();
    expect(status.trayTitle).toBe('Є світло');
  });

  it('returns standard power_off with restore time and countdown during outage', () => {
    const snap = makeSnapshot();
    const now = new Date(2026, 11, 10, 15, 20, 0);
    const status = deriveStatus(snap, now);

    expect(status.state).toBe('power_off');
    expect(status.scheduleType).toBe('standard');
    expect(status.targetTimeLabel).toBe('17:00');
    expect(status.minutesRemaining).toBe(100);
    expect(status.trayTitle).toBe('до 17:00');
  });

  it('returns emergency regime when emergency info overrides schedule', () => {
    const snap = makeSnapshot({
      emergency: { reason: 'Екстрені відключення', restoreAt: '18:30' },
    });
    const status = deriveStatus(snap, new Date(2026, 11, 10, 12, 0, 0));

    expect(status.state).toBe('emergency');
    expect(status.scheduleType).toBe('emergency');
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

describe('DTEK provider parsing & automatic queue extraction', () => {
  it('parses definite slots into standard schedule intervals and 24 hourly slots', () => {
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

    expect(snap.scheduleType).toBe('standard');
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

    expect(snap.scheduleType).toBe('emergency');
    expect(snap.emergency).not.toBeNull();
  });

  it('extracts queue identifiers from official DTEK page text', () => {
    expect(extractQueueFromText('Ваша черга: 3.1')).toBe('3.1');
    expect(extractQueueFromText('Група 5.2 (ДТЕК КРЕМ)')).toBe('5.2');
    expect(extractQueueFromText('GPV1.2')).toBe('1.2');
    expect(extractQueueFromText('Черга 17.1')).toBe('17.1');
    expect(extractQueueFromText('Черга 50.1')).toBe('50.1');
    expect(extractQueueFromText('Немає даних про адресу')).toBeNull();
  });
});

describe('Regional official API parsers (Lviv & Ivano-Frankivsk)', () => {
  const now = new Date(2026, 11, 10, 12, 0, 0);

  it('parses Lvivoblenergo multi-interval rawHtml schedule for selected queue', () => {
    const snap = parseLvivMenuSchedule(
      {
        'hydra:member': [
          {
            menuItems: [
              {
                name: 'Today',
                rawHtml:
                  '<div><p><b>Графік погодинних відключень на 10.12.2026</b></p>' +
                  '<p>Група 6.2. Електроенергії немає з 13:00 до 13:30, з 15:00 до 17:00.</p></div>',
              },
            ],
          },
        ],
      },
      '6.2',
      now,
    );

    expect(snap.source).toBe('regional');
    expect(snap.scheduleType).toBe('standard');
    expect(snap.queueName).toBe('Черга 6.2');
    expect(snap.outageIntervals).toEqual([
      { startMinute: 13 * 60, endMinute: 13 * 60 + 30 },
      { startMinute: 15 * 60, endMinute: 17 * 60 },
    ]);
    expect(snap.hourlySlots[13]).toBe('off');
    expect(snap.hourlySlots[15]).toBe('off');
    expect(snap.hourlySlots[14]).toBe('on');
  });

  it('parses Lvivoblenergo emergency shutdown notice', () => {
    const snap = parseLvivMenuSchedule(
      {
        'hydra:member': [
          {
            menuItems: [
              {
                name: 'Today',
                rawHtml: '<p>У Львівській області введено аварійні відключення.</p>',
              },
            ],
          },
        ],
      },
      '2.1',
      now,
    );

    expect(snap.scheduleType).toBe('emergency');
    expect(snap.emergency).not.toBeNull();
  });

  it('parses Prykarpattiaoblenergo (Ivano-Frankivsk) JSON schedule including midnight end', () => {
    const snap = parseIvanoFrankivskSchedule(
      [
        {
          eventDate: '10.12.2026',
          queues: {
            '1.1': [
              { from: '07:00', to: '08:00', status: 1 },
              { from: '14:30', to: '18:00', status: 1 },
              { from: '22:00', to: '00:00', status: 1 },
            ],
          },
        },
      ],
      '1.1',
      now,
    );

    expect(snap.source).toBe('regional');
    expect(snap.scheduleType).toBe('standard');
    expect(snap.queueName).toBe('Черга 1.1');
    expect(snap.outageIntervals).toEqual([
      { startMinute: 7 * 60, endMinute: 8 * 60 },
      { startMinute: 14 * 60 + 30, endMinute: 18 * 60 },
      { startMinute: 22 * 60, endMinute: 24 * 60 },
    ]);
    expect(snap.hourlySlots[23]).toBe('off');
    expect(snap.hourlySlots[9]).toBe('on');
  });

  it('extracts normalized queue snapshots from Cloudflare Worker CDN payload', () => {
    const snap = extractQueueSnapshot(
      {
        version: 1,
        region: 'lviv',
        dateKey: '2026-12-10',
        updatedAt: '2026-12-10T14:00:00.000Z',
        source: 'loe',
        queues: {
          '3.1': {
            scheduleType: 'standard',
            hourlySlots: buildHourlySlotsFromIntervals([{ startMinute: 17 * 60, endMinute: 20 * 60 }]),
            outageIntervals: [{ startMinute: 17 * 60, endMinute: 20 * 60 }],
            emergency: null,
          },
        },
      },
      'GPV3.1',
    );

    expect(snap).not.toBeNull();
    expect(snap?.queueName).toBe('Черга 3.1');
    expect(snap?.source).toBe('regional');
    expect(snap?.outageIntervals).toEqual([{ startMinute: 17 * 60, endMinute: 20 * 60 }]);
    expect(formatKyivDateKey(new Date('2026-12-10T22:30:00.000Z'))).toBe('2026-12-11');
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
  it('uses exact macOS desktop Medium dimensions (346x165) and Fluent Medium on Windows', () => {
    const mac = getWidgetGeometry('darwin');
    const win = getWidgetGeometry('win32');

    expect(mac).toMatchObject({ width: 346, height: 165, cornerRadius: 28, outerMargin: 16 });
    expect(win).toMatchObject({ width: 360, height: 180, cornerRadius: 12, outerMargin: 12 });
  });

  it('magnetically snaps near macOS desktop widget edges and 165+16 grid slots', () => {
    const mac = getWidgetGeometry('darwin');
    const workArea = { x: 0, y: 25, width: 1440, height: 875 };

    // Top-right slot: 1440 - 16 - 346 = 1078, y = 25 + 16 = 41
    const snapped = computeSnappedPosition(
      { x: 1068, y: 52, width: mac.width, height: mac.height },
      workArea,
      mac,
      true,
    );
    expect(snapped).toEqual({ x: 1078, y: 41, snappedX: true, snappedY: true });

    // Second row slot: y = 41 + 181 = 222
    const row2 = computeSnappedPosition(
      { x: 24, y: 214, width: mac.width, height: mac.height },
      workArea,
      mac,
      true,
    );
    expect(row2).toEqual({ x: 16, y: 222, snappedX: true, snappedY: true });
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
