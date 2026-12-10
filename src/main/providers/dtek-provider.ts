import type { ScheduleProvider } from '../../shared/provider';
import {
  buildHourlySlotsFromIntervals,
  formatLocalDateKey,
  normalizeIntervals,
} from '../../shared/schedule-logic';
import {
  DTEK_REGIONS,
  type AddressConfig,
  type EmergencyInfo,
  type OutageInterval,
  type ScheduleSnapshot,
} from '../../shared/types';

const FETCH_TIMEOUT_MS = 12_000;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const YASNO_BASE = 'https://app.yasno.ua/api/blackout-service/public/shutdowns';
const YASNO_KYIV_REGION_ID = 25;
const YASNO_KYIV_DSO_ID = 902;

const KYIV_REGION_MIRROR_URL =
  'https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/kyiv-region.json';

export class QueueDiscoveryRequiredError extends Error {
  constructor(message = 'Потрібно визначити чергу на офіційній сторінці ДТЕК') {
    super(message);
    this.name = 'QueueDiscoveryRequiredError';
  }
}

export function extractQueueFromText(text: string): string | null {
  const match = text.match(/(?:GPV|черг[аиу]|груп[аиу]|підчерг[аиу]|підгруп[аиу])\s*[:№#-]?\s*([1-6]\.[1-2])\b/i);
  return match ? match[1] : null;
}

interface YasnoLookupItem {
  id: number;
  value: string;
}

interface YasnoGroupResponse {
  group?: number;
  subgroup?: number;
}

export interface YasnoSlot {
  start: number;
  end: number;
  type: string;
}

export interface YasnoDaySchedule {
  slots?: YasnoSlot[];
  date?: string;
  status?: string;
}

interface YasnoPlannedOutagesResponse {
  [groupKey: string]: {
    today?: YasnoDaySchedule;
    updatedOn?: string;
  };
}

interface DtekHouseEntry {
  sub_type?: string;
  start_date?: string;
  end_date?: string;
  type?: string | number;
  sub_type_reason?: string[];
}

interface DtekAjaxResponse {
  result?: boolean;
  data?: Record<string, DtekHouseEntry>;
  updateTimestamp?: string;
}

interface DtekFactPayload {
  data?: Record<string, Record<string, Record<string, string>>>;
  today?: number;
  update?: string;
}

interface MirrorRegionPayload {
  lastUpdated?: string;
  fact?: DtekFactPayload;
  attention?: { text?: string };
}

function getBaseUrl(region: AddressConfig['region']): string {
  const found = DTEK_REGIONS.find((r) => r.id === region);
  return found?.baseUrl ?? 'https://www.dtek-kem.com.ua';
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function stripStreetPrefixes(raw: string): string {
  return raw
    .replace(
      /^(вул\.?|вулиця|просп\.?|проспект|пр-т|б-р|бульвар|пров\.?|провулок|пл\.?|площа|наб\.?|набережна|шосе)\s+/i,
      '',
    )
    .trim();
}

function normalizeHouse(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export function parseYasnoDaySchedule(
  day: YasnoDaySchedule | undefined,
  groupKey: string,
  now: Date = new Date(),
): ScheduleSnapshot {
  const status = day?.status ?? '';
  const isEmergency = /emergency/i.test(status);

  if (isEmergency) {
    return {
      dateKey: formatLocalDateKey(now),
      scheduleType: 'emergency',
      hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
      outageIntervals: [],
      emergency: {
        reason: 'Екстрені відключення у м. Києві (графіки не діють)',
      },
      queueName: `Черга ${groupKey}`,
      fetchedAt: now.toISOString(),
      source: 'dtek',
    };
  }

  const intervals: OutageInterval[] = [];
  const possibleHours = new Set<number>();

  for (const slot of day?.slots ?? []) {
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
  return {
    dateKey: formatLocalDateKey(now),
    scheduleType: 'standard',
    hourlySlots: buildHourlySlotsFromIntervals(normalized, possibleHours),
    outageIntervals: normalized,
    emergency: null,
    queueName: `Черга ${groupKey}`,
    fetchedAt: now.toISOString(),
    source: 'dtek',
  };
}

async function fetchKyivViaYasno(address: AddressConfig, now: Date): Promise<ScheduleSnapshot> {
  const rawStreet = address.street.trim();
  const stripped = stripStreetPrefixes(rawStreet);
  const words = stripped.split(/\s+/).filter((w) => w.length >= 3);

  const streetQueries = Array.from(
    new Set([stripped, rawStreet, ...words.slice().reverse()].filter(Boolean)),
  );

  let matchedStreet: YasnoLookupItem | null = null;
  for (const q of streetQueries) {
    const url = `${YASNO_BASE}/addresses/v2/streets?regionId=${YASNO_KYIV_REGION_ID}&dsoId=${YASNO_KYIV_DSO_ID}&query=${encodeURIComponent(q)}`;
    const res = await fetchWithTimeout(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    });
    if (!res.ok) continue;

    const list = (await res.json()) as YasnoLookupItem[];
    if (Array.isArray(list) && list.length > 0) {
      const lowerFull = stripped.toLowerCase();
      matchedStreet =
        list.find((item) => item.value.toLowerCase().includes(lowerFull)) ?? list[0];
      break;
    }
  }

  if (!matchedStreet) {
    throw new Error(`Вулицю «${address.street}» не знайдено в базі ДТЕК (Київ)`);
  }

  const houseQuery = address.house.trim();
  const housesUrl = `${YASNO_BASE}/addresses/v2/houses?regionId=${YASNO_KYIV_REGION_ID}&dsoId=${YASNO_KYIV_DSO_ID}&streetId=${matchedStreet.id}&query=${encodeURIComponent(houseQuery)}`;
  const housesRes = await fetchWithTimeout(housesUrl, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!housesRes.ok) {
    throw new Error(`Помилка пошуку будинку (HTTP ${housesRes.status})`);
  }

  const houses = (await housesRes.json()) as YasnoLookupItem[];
  const targetHouse = normalizeHouse(houseQuery);
  const matchedHouse =
    houses.find((h) => normalizeHouse(h.value) === targetHouse) ?? houses[0];

  if (!matchedHouse) {
    throw new Error(`Будинок «${houseQuery}» не знайдено на ${matchedStreet.value}`);
  }

  const groupUrl = `${YASNO_BASE}/addresses/v2/group?regionId=${YASNO_KYIV_REGION_ID}&dsoId=${YASNO_KYIV_DSO_ID}&streetId=${matchedStreet.id}&houseId=${matchedHouse.id}`;
  const groupRes = await fetchWithTimeout(groupUrl, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!groupRes.ok) {
    throw new Error(`Не вдалося визначити чергу адреси (HTTP ${groupRes.status})`);
  }

  const groupData = (await groupRes.json()) as YasnoGroupResponse;
  if (groupData.group === undefined || groupData.subgroup === undefined) {
    throw new Error(`Для ${matchedStreet.value}, ${matchedHouse.value} черга не визначена`);
  }

  const groupKey = `${groupData.group}.${groupData.subgroup}`;

  const outagesUrl = `${YASNO_BASE}/regions/${YASNO_KYIV_REGION_ID}/dsos/${YASNO_KYIV_DSO_ID}/planned-outages`;
  const outagesRes = await fetchWithTimeout(outagesUrl, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!outagesRes.ok) {
    throw new Error(`Помилка завантаження графіка (HTTP ${outagesRes.status})`);
  }

  const outages = (await outagesRes.json()) as YasnoPlannedOutagesResponse;
  const groupSchedule = outages[groupKey];
  if (!groupSchedule?.today) {
    throw new Error(`Графік для черги ${groupKey} тимчасово відсутній`);
  }

  return parseYasnoDaySchedule(groupSchedule.today, groupKey, now);
}

function parseDayHourMap(hourMap: Record<string, string>): {
  intervals: OutageInterval[];
  possibleHours: Set<number>;
} {
  const intervals: OutageInterval[] = [];
  const possibleHours = new Set<number>();

  for (let slot = 1; slot <= 24; slot++) {
    const value = hourMap[String(slot)];
    if (!value) continue;
    const hourIndex = slot - 1;
    const hStart = hourIndex * 60;

    if (value === 'no') {
      intervals.push({ startMinute: hStart, endMinute: hStart + 60 });
    } else if (value === 'first') {
      intervals.push({ startMinute: hStart, endMinute: hStart + 30 });
    } else if (value === 'second') {
      intervals.push({ startMinute: hStart + 30, endMinute: hStart + 60 });
    } else if (value === 'maybe' || value === 'mfirst' || value === 'msecond') {
      possibleHours.add(hourIndex);
    }
  }

  return { intervals: normalizeIntervals(intervals), possibleHours };
}

async function fetchKyivRegionViaMirror(
  queue: string,
  now: Date,
): Promise<ScheduleSnapshot> {
  const res = await fetchWithTimeout(KYIV_REGION_MIRROR_URL, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Помилка завантаження графіка Київської області (HTTP ${res.status})`);
  }

  const payload = (await res.json()) as MirrorRegionPayload;
  const normalizedQueue = queue.trim().replace(/^GPV/i, '');
  const groupCode = `GPV${normalizedQueue}`;

  const todayTs = payload.fact?.today
    ? String(payload.fact.today)
    : Object.keys(payload.fact?.data ?? {})[0];
  const hourMap = todayTs ? payload.fact?.data?.[todayTs]?.[groupCode] : undefined;

  if (!hourMap) {
    throw new Error(`Чергу ${normalizedQueue} не знайдено у графіку Київської області`);
  }

  const attentionText = payload.attention?.text?.trim() ?? '';
  const isFullEmergency =
    /(екстрені|аварійні)\s+відключення/i.test(attentionText) &&
    !/діють\s+стабілізаційні/i.test(attentionText);

  if (isFullEmergency) {
    return {
      dateKey: formatLocalDateKey(now),
      scheduleType: 'emergency',
      hourlySlots: Array.from({ length: 24 }, () => 'maybe'),
      outageIntervals: [],
      emergency: { reason: attentionText },
      queueName: `Черга ${normalizedQueue}`,
      fetchedAt: now.toISOString(),
      source: 'dtek',
    };
  }

  const { intervals, possibleHours } = parseDayHourMap(hourMap);
  return {
    dateKey: formatLocalDateKey(now),
    scheduleType: 'standard',
    hourlySlots: buildHourlySlotsFromIntervals(intervals, possibleHours),
    outageIntervals: intervals,
    emergency: null,
    queueName: `Черга ${normalizedQueue}`,
    fetchedAt: now.toISOString(),
    source: 'dtek',
  };
}

function extractCookies(response: Response): string {
  const setCookies = response.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) {
    return setCookies.map((c) => c.split(';')[0]).join('; ');
  }
  const single = response.headers.get('set-cookie');
  return single ? single.split(';')[0] : '';
}

function extractBalancedJson(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function extractTimeHHMM(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = raw.match(/\b(\d{1,2}:\d{2})\b/);
  if (!match) return undefined;
  const [h, m] = match[1].split(':');
  return `${h.padStart(2, '0')}:${m}`;
}

function parseDtekTimeToMinute(raw?: string): number | null {
  const hhmm = extractTimeHHMM(raw);
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function findHouseEntry(
  data: Record<string, DtekHouseEntry> | undefined,
  houseInput: string,
): DtekHouseEntry | null {
  if (!data) return null;
  const target = houseInput.trim().toLowerCase();
  if (data[houseInput.trim()]) return data[houseInput.trim()];

  for (const [key, entry] of Object.entries(data)) {
    if (key.trim().toLowerCase() === target) {
      return entry;
    }
  }
  return null;
}

function detectEmergency(entry: DtekHouseEntry | null, html: string): EmergencyInfo | null {
  const subType = (entry?.sub_type ?? '').trim();
  const isEmergencyText = /аварійн|екстрені|екстрених|стабілізаційн.*не діють/i.test(subType);

  if (isEmergencyText) {
    return {
      reason: subType,
      restoreAt: extractTimeHHMM(entry?.end_date),
    };
  }

  const bannerMatch = html.match(
    /(екстрені\s+відключення|аварійні\s+відключення|графіки\s+стабілізаційних\s+відключень\s+не\s+діють)/i,
  );
  if (bannerMatch && !entry?.sub_type_reason?.length) {
    return {
      reason: bannerMatch[1].charAt(0).toUpperCase() + bannerMatch[1].slice(1),
      restoreAt: extractTimeHHMM(entry?.end_date),
    };
  }

  return null;
}

async function fetchDirectDtekSite(address: AddressConfig, now: Date): Promise<ScheduleSnapshot> {
  const baseUrl = getBaseUrl(address.region);
  const pageUrl = `${baseUrl}/ua/shutdowns`;

  const pageRes = await fetchWithTimeout(pageUrl, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'uk-UA,uk;q=0.9,en;q=0.5',
    },
  });

  if (!pageRes.ok) {
    throw new QueueDiscoveryRequiredError();
  }

  const html = await pageRes.text();
  const csrfMatch = html.match(/<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)["']/i);
  if (!csrfMatch) {
    throw new QueueDiscoveryRequiredError();
  }

  const csrfToken = csrfMatch[1];
  const cookies = extractCookies(pageRes);
  const factPayload = extractBalancedJson(html, 'DisconSchedule.fact') as DtekFactPayload | null;

  const form = new URLSearchParams();
  form.set('method', 'getHomeNum');

  let fieldIdx = 0;
  if (address.region === 'kyiv-region' && address.city.trim()) {
    form.set(`data[${fieldIdx}][name]`, 'city');
    form.set(`data[${fieldIdx}][value]`, address.city.trim());
    fieldIdx++;
  }
  form.set(`data[${fieldIdx}][name]`, 'street');
  form.set(`data[${fieldIdx}][value]`, address.street.trim());
  fieldIdx++;

  if (factPayload?.update) {
    form.set(`data[${fieldIdx}][name]`, 'updateFact');
    form.set(`data[${fieldIdx}][value]`, factPayload.update);
  }

  const ajaxRes = await fetchWithTimeout(`${baseUrl}/ua/ajax`, {
    method: 'POST',
    headers: {
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRF-Token': csrfToken,
      Origin: baseUrl,
      Referer: pageUrl,
      ...(cookies ? { Cookie: cookies } : {}),
    },
    body: form.toString(),
  });

  if (!ajaxRes.ok) {
    throw new Error(`Помилка запиту адреси ДТЕК (HTTP ${ajaxRes.status})`);
  }

  const ajaxJson = (await ajaxRes.json()) as DtekAjaxResponse;
  const houseEntry = findHouseEntry(ajaxJson.data, address.house);

  if (!houseEntry && ajaxJson.data && Object.keys(ajaxJson.data).length > 0) {
    throw new Error(`Будинок «${address.house}» не знайдено на вул. ${address.street}`);
  }

  const emergency = detectEmergency(houseEntry, html);
  const groupCode = houseEntry?.sub_type_reason?.[0];

  let intervals: OutageInterval[] = [];
  let possibleHours = new Set<number>();

  if (!emergency && groupCode && factPayload?.data) {
    const todayKeyTs = factPayload.today
      ? String(factPayload.today)
      : Object.keys(factPayload.data)[0];
    const dayGroups = todayKeyTs ? factPayload.data[todayKeyTs] : undefined;
    const hourMap = dayGroups?.[groupCode];

    if (hourMap) {
      const parsed = parseDayHourMap(hourMap);
      intervals = parsed.intervals;
      possibleHours = parsed.possibleHours;
    }
  }

  if (!emergency && houseEntry?.start_date && houseEntry?.end_date) {
    const startMin = parseDtekTimeToMinute(houseEntry.start_date);
    const endMin = parseDtekTimeToMinute(houseEntry.end_date);
    if (startMin !== null && endMin !== null && endMin > startMin) {
      intervals = normalizeIntervals([...intervals, { startMinute: startMin, endMinute: endMin }]);
    }
  }

  const queueLabel = groupCode ? groupCode.replace(/^GPV/i, 'Черга ') : undefined;

  return {
    dateKey: formatLocalDateKey(now),
    scheduleType: emergency ? 'emergency' : 'standard',
    hourlySlots: emergency
      ? Array.from({ length: 24 }, () => 'maybe')
      : buildHourlySlotsFromIntervals(intervals, possibleHours),
    outageIntervals: emergency ? [] : intervals,
    emergency,
    queueName: queueLabel,
    fetchedAt: now.toISOString(),
    source: 'dtek',
  };
}

export class DtekScheduleProvider implements ScheduleProvider {
  readonly id = 'dtek' as const;
  readonly name = 'ДТЕК';

  async fetchSchedule(
    address: AddressConfig,
    now: Date = new Date(),
    resolvedQueue?: string | null,
  ): Promise<ScheduleSnapshot> {
    if (address.region === 'kyiv') {
      try {
        return await fetchKyivViaYasno(address, now);
      } catch (yasnoError) {
        try {
          return await fetchDirectDtekSite(address, now);
        } catch {
          throw yasnoError;
        }
      }
    }

    // Kyiv Region: once queue is automatically resolved for this address, fetch live open mirror reliably
    if (resolvedQueue) {
      return fetchKyivRegionViaMirror(resolvedQueue, now);
    }

    return fetchDirectDtekSite(address, now);
  }
}
