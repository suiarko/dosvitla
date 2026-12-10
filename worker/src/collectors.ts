import {
  buildHourlySlotsFromIntervals,
  normalizeIntervals,
} from '../../src/shared/schedule-logic';
import {
  STANDARD_QUEUES,
  type DtekRegion,
  type OutageInterval,
} from '../../src/shared/types';
import type {
  NormalizedQueueSchedule,
  NormalizedRegionPayload,
} from '../../src/shared/cdn-schema';
export {
  lookupRegionAddress,
  lookupYasnoAddress,
} from '../../src/shared/address-lookup';
import {
  parseIvanoFrankivskSchedule,
  parseLvivMenuSchedule,
  type LvivMenusResponse,
  type PrykarpattiaDayEntry,
} from '../../src/main/providers/regional-parsers';

const USER_AGENT =
  'Mozilla/5.0 (compatible; DoSvitlaWorker/1.0; +https://dosvitla.app)';
const FETCH_TIMEOUT_MS = 10_000;

const YASNO_BASE = 'https://app.yasno.ua/api/blackout-service/public/shutdowns';
const LVIV_API_URL = 'https://api.loe.lviv.ua/api/menus?page=1&type=photo-grafic';
const IVANO_FRANKIVSK_API_URL = 'https://be-svitlo.oe.if.ua/schedule-by-queue';
const MIRROR_BASE = 'https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data';

export const SUPPORTED_REGIONS: readonly DtekRegion[] = [
  'kyiv',
  'kyiv-region',
  'dnipro-dtek',
  'dnipro-cek',
  'odesa',
  'lviv',
  'ivano-frankivsk',
];

const YASNO_REGIONS: Partial<
  Record<DtekRegion, { regionId: number; dsoId: number; hasCities: boolean; label: string }>
> = {
  kyiv: { regionId: 25, dsoId: 902, hasCities: false, label: 'м. Київ' },
  'dnipro-dtek': { regionId: 3, dsoId: 301, hasCities: true, label: 'Дніпропетровська обл. (ДТЕК)' },
  'dnipro-cek': { regionId: 3, dsoId: 303, hasCities: true, label: 'Дніпропетровська обл. (ЦЕК)' },
};

const MIRROR_FILES: Partial<Record<DtekRegion, string>> = {
  kyiv: `${MIRROR_BASE}/kyiv.json`,
  'kyiv-region': `${MIRROR_BASE}/kyiv-region.json`,
  odesa: `${MIRROR_BASE}/odesa.json`,
  'dnipro-dtek': `${MIRROR_BASE}/dnipro.json`,
};

/** Formats YYYY-MM-DD strictly in Europe/Kyiv timezone (safe on UTC edge nodes) */
export function formatKyivDateKey(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Creates a Date whose local getDate()/getMonth()/getFullYear() reflect Europe/Kyiv wall date */
function getKyivWallDate(now: Date = new Date()): Date {
  const [y, m, d] = formatKyivDateKey(now).split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as T;
}

interface YasnoSlot {
  start: number;
  end: number;
  type: string;
}

interface YasnoPlannedOutages {
  [groupKey: string]: {
    today?: {
      slots?: YasnoSlot[];
      status?: string;
    };
  };
}

async function collectYasnoRegion(
  region: DtekRegion,
  cfg: { regionId: number; dsoId: number; label: string },
  now: Date,
): Promise<NormalizedRegionPayload> {
  const url = `${YASNO_BASE}/regions/${cfg.regionId}/dsos/${cfg.dsoId}/planned-outages`;
  const data = await fetchJson<YasnoPlannedOutages>(url);

  const queues: Record<string, NormalizedQueueSchedule> = {};

  for (const [groupKey, groupData] of Object.entries(data)) {
    const day = groupData?.today;
    if (!day) continue;

    const isEmergency = /emergency/i.test(day.status ?? '');
    if (isEmergency) {
      queues[groupKey] = {
        scheduleType: 'emergency',
        hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
        outageIntervals: [],
        emergency: {
          reason: `Екстрені відключення (${cfg.label}) — графіки тимчасово не діють`,
        },
      };
      continue;
    }

    const intervals: OutageInterval[] = [];
    const possibleHours = new Set<number>();

    for (const slot of day.slots ?? []) {
      if (slot.type === 'Definite') {
        intervals.push({ startMinute: slot.start, endMinute: slot.end });
      } else if (slot.type === 'Possible' || slot.type === 'Probable') {
        const startH = Math.floor(slot.start / 60);
        const endH = Math.ceil(slot.end / 60);
        for (let h = startH; h < endH && h < 24; h++) {
          possibleHours.add(h);
        }
      }
    }

    const normalized = normalizeIntervals(intervals);
    queues[groupKey] = {
      scheduleType: 'standard',
      hourlySlots: buildHourlySlotsFromIntervals(normalized, possibleHours),
      outageIntervals: normalized,
      emergency: null,
    };
  }

  return {
    version: 1,
    region,
    dateKey: formatKyivDateKey(now),
    updatedAt: now.toISOString(),
    source: 'yasno',
    queues,
  };
}

interface MirrorRegionPayload {
  fact?: {
    today?: number;
    data?: Record<string, Record<string, Record<string, string>>>;
  };
  attention?: { text?: string };
}

function parseHourMap(hourMap: Record<string, string>): {
  intervals: OutageInterval[];
  possibleHours: Set<number>;
} {
  const intervals: OutageInterval[] = [];
  const possibleHours = new Set<number>();

  for (let slot = 1; slot <= 24; slot++) {
    const val = hourMap[String(slot)];
    if (!val) continue;
    const h = slot - 1;
    const start = h * 60;
    if (val === 'no') intervals.push({ startMinute: start, endMinute: start + 60 });
    else if (val === 'first') intervals.push({ startMinute: start, endMinute: start + 30 });
    else if (val === 'second') intervals.push({ startMinute: start + 30, endMinute: start + 60 });
    else if (val === 'maybe' || val === 'mfirst' || val === 'msecond') possibleHours.add(h);
  }

  return { intervals: normalizeIntervals(intervals), possibleHours };
}

async function collectMirrorRegion(
  region: DtekRegion,
  mirrorUrl: string,
  now: Date,
): Promise<NormalizedRegionPayload> {
  const payload = await fetchJson<MirrorRegionPayload>(mirrorUrl);
  const todayTs = payload.fact?.today
    ? String(payload.fact.today)
    : Object.keys(payload.fact?.data ?? {})[0];
  const dayData = todayTs ? payload.fact?.data?.[todayTs] : undefined;

  if (!dayData) {
    throw new Error(`Mirror payload for ${region} contains no today data`);
  }

  const attentionText = payload.attention?.text?.trim() ?? '';
  const isFullEmergency =
    /(екстрені|аварійні)\s+відключення/i.test(attentionText) &&
    !/діють\s+стабілізаційні/i.test(attentionText);

  const queues: Record<string, NormalizedQueueSchedule> = {};

  for (const [rawCode, hourMap] of Object.entries(dayData)) {
    const queueKey = rawCode.replace(/^GPV/i, '');
    if (isFullEmergency) {
      queues[queueKey] = {
        scheduleType: 'emergency',
        hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
        outageIntervals: [],
        emergency: { reason: attentionText },
      };
      continue;
    }

    const { intervals, possibleHours } = parseHourMap(hourMap);
    queues[queueKey] = {
      scheduleType: 'standard',
      hourlySlots: buildHourlySlotsFromIntervals(intervals, possibleHours),
      outageIntervals: intervals,
      emergency: null,
    };
  }

  return {
    version: 1,
    region,
    dateKey: formatKyivDateKey(now),
    updatedAt: now.toISOString(),
    source: 'mirror',
    queues,
  };
}

async function collectLvivRegion(now: Date): Promise<NormalizedRegionPayload> {
  const payload = await fetchJson<LvivMenusResponse>(LVIV_API_URL);
  const wallNow = getKyivWallDate(now);
  const queues: Record<string, NormalizedQueueSchedule> = {};

  for (const q of STANDARD_QUEUES) {
    try {
      const snap = parseLvivMenuSchedule(payload, q, wallNow);
      queues[q] = {
        scheduleType: snap.scheduleType,
        hourlySlots: snap.hourlySlots,
        outageIntervals: snap.outageIntervals,
        emergency: snap.emergency,
      };
    } catch {
      // Skip missing queue if operator omits it
    }
  }

  if (Object.keys(queues).length === 0) {
    throw new Error('Failed to parse any queue from Lvivoblenergo API');
  }

  return {
    version: 1,
    region: 'lviv',
    dateKey: formatKyivDateKey(now),
    updatedAt: now.toISOString(),
    source: 'loe',
    queues,
  };
}

async function collectIvanoFrankivskRegion(now: Date): Promise<NormalizedRegionPayload> {
  const wallNow = getKyivWallDate(now);
  const queues: Record<string, NormalizedQueueSchedule> = {};

  // Fetch all 12 standard queues in parallel (fast small JSON responses)
  const results = await Promise.allSettled(
    STANDARD_QUEUES.map(async (q) => {
      const data = await fetchJson<PrykarpattiaDayEntry[]>(
        `${IVANO_FRANKIVSK_API_URL}?queue=${encodeURIComponent(q)}`,
      );
      return { q, snap: parseIvanoFrankivskSchedule(data, q, wallNow) };
    }),
  );

  for (const item of results) {
    if (item.status === 'fulfilled') {
      const { q, snap } = item.value;
      queues[q] = {
        scheduleType: snap.scheduleType,
        hourlySlots: snap.hourlySlots,
        outageIntervals: snap.outageIntervals,
        emergency: snap.emergency,
      };
    }
  }

  if (Object.keys(queues).length === 0) {
    throw new Error('Failed to fetch queues from Prykarpattiaoblenergo API');
  }

  return {
    version: 1,
    region: 'ivano-frankivsk',
    dateKey: formatKyivDateKey(now),
    updatedAt: now.toISOString(),
    source: 'prykarpattia',
    queues,
  };
}

export async function collectRegionSchedule(
  region: DtekRegion,
  now: Date = new Date(),
): Promise<NormalizedRegionPayload> {
  if (region === 'lviv') {
    return collectLvivRegion(now);
  }
  if (region === 'ivano-frankivsk') {
    return collectIvanoFrankivskRegion(now);
  }

  const yasnoCfg = YASNO_REGIONS[region];
  if (yasnoCfg) {
    try {
      return await collectYasnoRegion(region, yasnoCfg, now);
    } catch (err) {
      const mirrorUrl = MIRROR_FILES[region];
      if (mirrorUrl) {
        return collectMirrorRegion(region, mirrorUrl, now);
      }
      throw err;
    }
  }

  const mirrorUrl = MIRROR_FILES[region];
  if (mirrorUrl) {
    return collectMirrorRegion(region, mirrorUrl, now);
  }

  throw new Error(`Unsupported region: ${region}`);
}
