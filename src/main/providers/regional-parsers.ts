import {
  buildHourlySlotsFromIntervals,
  formatLocalDateKey,
  normalizeIntervals,
} from '../../shared/schedule-logic';
import type { OutageInterval, ScheduleSnapshot } from '../../shared/types';

function formatDDMMYYYY(now: Date): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function parseTimeToMinutes(hhmm: string, isEnd: boolean): number | null {
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || m > 59 || h > 24) return null;
  const total = h * 60 + m;
  if (isEnd && total === 0) return 24 * 60;
  return total;
}

export interface LvivMenuItem {
  name?: string;
  rawHtml?: string;
}

export type LvivMenusResponse =
  | {
      'hydra:member'?: Array<{
        menuItems?: LvivMenuItem[];
      }>;
    }
  | Array<{
      menuItems?: LvivMenuItem[];
    }>;

/**
 * Parses official Lvivoblenergo JSON API:
 * GET https://api.loe.lviv.ua/api/menus?page=1&type=photo-grafic
 */
export function parseLvivMenuSchedule(
  payload: LvivMenusResponse,
  queue: string,
  now: Date = new Date(),
): ScheduleSnapshot {
  const normalizedQueue = queue.trim().replace(/^GPV/i, '');
  const menuItems = Array.isArray(payload)
    ? (payload[0]?.menuItems ?? [])
    : (payload['hydra:member']?.[0]?.menuItems ?? []);
  const todayDDMMYYYY = formatDDMMYYYY(now);

  const todayItem =
    menuItems.find((item) => item.name?.toLowerCase() === 'today') ??
    menuItems.find((item) => item.rawHtml?.includes(todayDDMMYYYY)) ??
    menuItems.find((item) => Boolean(item.rawHtml?.trim()));

  const rawHtml = todayItem?.rawHtml ?? '';
  if (!rawHtml.trim()) {
    throw new Error('Графік Львівобленерго на сьогодні тимчасово відсутній');
  }

  const plainLines = rawHtml
    .replace(/<\/(p|div|li|br|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const fullText = plainLines.join(' ');
  const isEmergency =
    /(аварійні|екстрені)\s+відключення|введено\s+ГАВ|графіки\s+погодинних\s+відключень\s+не\s+діють/i.test(
      fullText,
    ) && !/Група\s+[1-6]\.[1-2]/i.test(fullText);

  if (isEmergency) {
    return {
      dateKey: formatLocalDateKey(now),
      scheduleType: 'emergency',
      hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
      outageIntervals: [],
      emergency: {
        reason: 'Аварійні відключення у Львівській області (графіки не діють)',
      },
      queueName: `Черга ${normalizedQueue}`,
      fetchedAt: now.toISOString(),
      source: 'regional',
    };
  }

  const escapedQueue = normalizedQueue.replace('.', '\\.');
  const groupRegex = new RegExp(`(?:Група|Черга)\\s*${escapedQueue}\\b`, 'i');
  const groupLine = plainLines.find((line) => groupRegex.test(line));

  if (!groupLine) {
    // Check if announcement states no outages today
    if (/не\s+застосову|відключень\s+не\s+планується|скасовано/i.test(fullText)) {
      return {
        dateKey: formatLocalDateKey(now),
        scheduleType: 'standard',
        hourlySlots: Array.from({ length: 24 }, () => 'on'),
        outageIntervals: [],
        emergency: null,
        queueName: `Черга ${normalizedQueue}`,
        fetchedAt: now.toISOString(),
        source: 'regional',
      };
    }
    throw new Error(`Чергу ${normalizedQueue} не знайдено у графіку Львівобленерго`);
  }

  const intervals: OutageInterval[] = [];
  const rangePattern =
    /(?:з\s*)?(\d{1,2}:\d{2})\s*(?:до|по|-|–|—)\s*(\d{1,2}:\d{2})/gi;

  for (const match of groupLine.matchAll(rangePattern)) {
    const startMinute = parseTimeToMinutes(match[1], false);
    const endMinute = parseTimeToMinutes(match[2], true);
    if (startMinute !== null && endMinute !== null && endMinute > startMinute) {
      intervals.push({ startMinute, endMinute });
    }
  }

  const normalized = normalizeIntervals(intervals);
  return {
    dateKey: formatLocalDateKey(now),
    scheduleType: 'standard',
    hourlySlots: buildHourlySlotsFromIntervals(normalized),
    outageIntervals: normalized,
    emergency: null,
    queueName: `Черга ${normalizedQueue}`,
    fetchedAt: now.toISOString(),
    source: 'regional',
  };
}

export interface PrykarpattiaSlot {
  from?: string;
  to?: string;
  shutdownHours?: string;
  status?: number;
}

export interface PrykarpattiaDayEntry {
  eventDate?: string;
  queues?: Record<string, PrykarpattiaSlot[]>;
}

/**
 * Parses official Prykarpattiaoblenergo (Ivano-Frankivsk) JSON API:
 * GET https://be-svitlo.oe.if.ua/schedule-by-queue?queue=1.1
 */
export function parseIvanoFrankivskSchedule(
  payload: PrykarpattiaDayEntry[],
  queue: string,
  now: Date = new Date(),
): ScheduleSnapshot {
  const normalizedQueue = queue.trim().replace(/^GPV/i, '');
  if (!Array.isArray(payload) || payload.length === 0) {
    throw new Error('Графік Прикарпаттяобленерго тимчасово відсутній');
  }

  const todayDDMMYYYY = formatDDMMYYYY(now);
  const todayEntry =
    payload.find((entry) => entry.eventDate === todayDDMMYYYY) ?? payload[0];

  const queueSlots = todayEntry?.queues?.[normalizedQueue];
  if (!Array.isArray(queueSlots)) {
    throw new Error(
      `Чергу ${normalizedQueue} не знайдено у графіку Прикарпаттяобленерго`,
    );
  }

  const intervals: OutageInterval[] = [];
  const possibleHours = new Set<number>();

  for (const slot of queueSlots) {
    let fromRaw = slot.from;
    let toRaw = slot.to;
    if ((!fromRaw || !toRaw) && slot.shutdownHours) {
      const parts = slot.shutdownHours.split(/[-–—]/);
      if (parts.length === 2) {
        fromRaw = parts[0].trim();
        toRaw = parts[1].trim();
      }
    }

    if (!fromRaw || !toRaw) continue;
    const startMinute = parseTimeToMinutes(fromRaw, false);
    const endMinute = parseTimeToMinutes(toRaw, true);
    if (startMinute === null || endMinute === null || endMinute <= startMinute) continue;

    if (slot.status === 2) {
      const startH = Math.floor(startMinute / 60);
      const endH = Math.ceil(endMinute / 60);
      for (let h = startH; h < endH && h < 24; h++) {
        possibleHours.add(h);
      }
    } else {
      intervals.push({ startMinute, endMinute });
    }
  }

  const normalized = normalizeIntervals(intervals);
  return {
    dateKey: formatLocalDateKey(now),
    scheduleType: 'standard',
    hourlySlots: buildHourlySlotsFromIntervals(normalized, possibleHours),
    outageIntervals: normalized,
    emergency: null,
    queueName: `Черга ${normalizedQueue}`,
    fetchedAt: now.toISOString(),
    source: 'regional',
  };
}
