import type { DtekRegion } from './types';

export interface AddressLookupResult {
  groupKey: string;
  matchedAddress: string;
  note?: string;
}

const FETCH_TIMEOUT_MS = 10_000;
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const YASNO_BASE = 'https://app.yasno.ua/api/blackout-service/public/shutdowns';
const LVIV_DIR_BASE = 'https://power-api.loe.lviv.ua/api';
const IF_SEARCH_URL = 'https://be-svitlo.oe.if.ua/schedule-by-search';

const YASNO_REGIONS: Partial<
  Record<DtekRegion, { regionId: number; dsoId: number; hasCities: boolean; label: string }>
> = {
  kyiv: { regionId: 25, dsoId: 902, hasCities: false, label: 'м. Київ' },
  'dnipro-dtek': { regionId: 3, dsoId: 301, hasCities: true, label: 'Дніпропетровська обл. (ДТЕК)' },
  'dnipro-cek': { regionId: 3, dsoId: 303, hasCities: true, label: 'Дніпропетровська обл. (ЦЕК)' },
};

export function supportsDirectAddressApi(region: DtekRegion): boolean {
  return (
    region === 'kyiv' ||
    region === 'dnipro-dtek' ||
    region === 'dnipro-cek' ||
    region === 'lviv' ||
    region === 'ivano-frankivsk'
  );
}

export function stripCityPrefixes(raw: string): string {
  return raw.replace(/^(м\.?|місто|с\.?|село|смт\.?|селище)\s+/i, '').trim();
}

export function stripStreetPrefixes(raw: string): string {
  return raw
    .replace(
      /^(вул\.?|вулиця|просп\.?|проспект|пр-т|б-р|бульвар|пров\.?|провулок|пл\.?|площа|наб\.?|набережна|шосе)\s+/i,
      '',
    )
    .trim();
}

export function normalizeHouse(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface YasnoLookupItem {
  id: number;
  value: string;
}

export async function lookupYasnoAddress(
  region: DtekRegion,
  city: string,
  street: string,
  house: string,
): Promise<AddressLookupResult> {
  const cfg = YASNO_REGIONS[region];
  if (!cfg) {
    throw new Error(`YASNO пошук не підтримується для регіону ${region}`);
  }

  let cityQueryParam = '';
  let cityPrefix = '';

  if (cfg.hasCities) {
    const strippedCity = stripCityPrefixes(city);
    const list = await fetchJson<YasnoLookupItem[]>(
      `${YASNO_BASE}/addresses/v2/cities?regionId=${cfg.regionId}&dsoId=${cfg.dsoId}&query=${encodeURIComponent(strippedCity || city.trim())}`,
    );
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`Населений пункт «${city}» не знайдено (${cfg.label})`);
    }
    const target = strippedCity.toLowerCase();
    const matchedCity =
      list.find((item) => stripCityPrefixes(item.value).toLowerCase() === target) ??
      list.find((item) => item.value.toLowerCase().includes(target)) ??
      list[0];
    cityQueryParam = `&cityId=${matchedCity.id}`;
    cityPrefix = `${matchedCity.value}, `;
  }

  const strippedStreet = stripStreetPrefixes(street);
  const words = strippedStreet.split(/\s+/).filter((w) => w.length >= 3);
  const queries = Array.from(
    new Set([strippedStreet, street.trim(), ...words.slice().reverse()].filter(Boolean)),
  );

  let matchedStreet: YasnoLookupItem | null = null;
  for (const q of queries) {
    const list = await fetchJson<YasnoLookupItem[]>(
      `${YASNO_BASE}/addresses/v2/streets?regionId=${cfg.regionId}&dsoId=${cfg.dsoId}${cityQueryParam}&query=${encodeURIComponent(q)}`,
    );
    if (Array.isArray(list) && list.length > 0) {
      const lower = strippedStreet.toLowerCase();
      matchedStreet = list.find((s) => s.value.toLowerCase().includes(lower)) ?? list[0];
      break;
    }
  }

  if (!matchedStreet) {
    throw new Error(`Вулицю «${street}» не знайдено (${cfg.label})`);
  }

  const houses = await fetchJson<YasnoLookupItem[]>(
    `${YASNO_BASE}/addresses/v2/houses?regionId=${cfg.regionId}&dsoId=${cfg.dsoId}${cityQueryParam}&streetId=${matchedStreet.id}&query=${encodeURIComponent(house.trim())}`,
  );
  const targetHouse = normalizeHouse(house);
  const matchedHouse = houses.find((h) => normalizeHouse(h.value) === targetHouse) ?? houses[0];
  if (!matchedHouse) {
    throw new Error(`Будинок «${house}» не знайдено на ${cityPrefix}${matchedStreet.value}`);
  }

  const groupData = await fetchJson<{ group?: number; subgroup?: number }>(
    `${YASNO_BASE}/addresses/v2/group?regionId=${cfg.regionId}&dsoId=${cfg.dsoId}${cityQueryParam}&streetId=${matchedStreet.id}&houseId=${matchedHouse.id}`,
  );

  if (groupData.group === undefined || groupData.subgroup === undefined) {
    throw new Error(
      `Для ${cityPrefix}${matchedStreet.value}, ${matchedHouse.value} черга не визначена`,
    );
  }

  return {
    groupKey: `${groupData.group}.${groupData.subgroup}`,
    matchedAddress: `${cityPrefix}${matchedStreet.value}, ${matchedHouse.value}`,
  };
}

interface LvivCityItem {
  id: number;
  name: string;
}

interface LvivStreetItem {
  id: number;
  name: string;
}

interface LvivAccountItem {
  buildingName?: string;
  chergGpv?: string;
}

/**
 * Resolves city + street + house -> queue via official Lvivoblenergo API:
 * https://power-api.loe.lviv.ua/api/{pw_cities,pw_streets,pw_accounts}
 */
export async function lookupLvivAddress(
  city: string,
  street: string,
  house: string,
): Promise<AddressLookupResult> {
  const strippedCity = stripCityPrefixes(city) || 'Львів';
  const cities = await fetchJson<LvivCityItem[]>(
    `${LVIV_DIR_BASE}/pw_cities?pagination=false&name=${encodeURIComponent(strippedCity)}`,
  );
  if (!Array.isArray(cities) || cities.length === 0) {
    throw new Error(`Населений пункт «${city}» не знайдено у базі Львівобленерго`);
  }

  const targetCity = strippedCity.toLowerCase();
  const matchedCity =
    cities.find((c) => c.name.trim().toLowerCase() === targetCity) ??
    cities.find((c) => c.name.toLowerCase().includes(targetCity)) ??
    cities[0];

  const strippedStreet = stripStreetPrefixes(street);
  const words = strippedStreet.split(/\s+/).filter((w) => w.length >= 3);
  const streetQueries = Array.from(
    new Set([strippedStreet, street.trim(), ...words.slice().reverse()].filter(Boolean)),
  );

  let matchedStreet: LvivStreetItem | null = null;
  for (const q of streetQueries) {
    const streets = await fetchJson<LvivStreetItem[]>(
      `${LVIV_DIR_BASE}/pw_streets?pagination=false&city.id=${matchedCity.id}&name=${encodeURIComponent(q)}`,
    );
    if (Array.isArray(streets) && streets.length > 0) {
      const lower = strippedStreet.toLowerCase();
      matchedStreet =
        streets.find((s) => s.name.trim().toLowerCase() === lower) ??
        streets.find((s) => s.name.toLowerCase().includes(lower)) ??
        streets[0];
      break;
    }
  }

  if (!matchedStreet) {
    throw new Error(`Вулицю «${street}» не знайдено у м. ${matchedCity.name}`);
  }

  const houseTrimmed = house.trim();
  const targetHouse = normalizeHouse(houseTrimmed);
  let accounts = await fetchJson<LvivAccountItem[]>(
    `${LVIV_DIR_BASE}/pw_accounts?pagination=false&city.id=${matchedCity.id}&street.id=${matchedStreet.id}&buildingName=${encodeURIComponent(houseTrimmed)}`,
  );

  if (!Array.isArray(accounts) || accounts.length === 0) {
    accounts = await fetchJson<LvivAccountItem[]>(
      `${LVIV_DIR_BASE}/pw_accounts?pagination=false&city.id=${matchedCity.id}&street.id=${matchedStreet.id}`,
    );
  }

  const matchedAccounts = accounts.filter(
    (a) => a.buildingName && normalizeHouse(a.buildingName) === targetHouse,
  );
  const candidates = matchedAccounts.length > 0 ? matchedAccounts : accounts.filter((a) =>
    a.buildingName && normalizeHouse(a.buildingName).startsWith(targetHouse),
  );

  if (candidates.length === 0) {
    throw new Error(`Будинок «${houseTrimmed}» не знайдено на вул. ${matchedStreet.name}`);
  }

  const counts = new Map<string, number>();
  for (const item of candidates) {
    const m = (item.chergGpv ?? '').trim().match(/^(\d{1,2}\.[1-2])$/);
    if (m) {
      counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
    }
  }

  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) {
    throw new Error(
      `Будинок ${matchedStreet.name}, ${houseTrimmed} не входить до графіка ГПВ або черга не вказана`,
    );
  }

  const [bestQueue] = sorted[0];
  const buildingLabel = candidates[0].buildingName?.trim() || houseTrimmed;
  const note =
    sorted.length > 1
      ? `Для будинку знайдено кілька черг (${sorted.map(([q]) => q).join(', ')}), обрано основну`
      : undefined;

  return {
    groupKey: bestQueue,
    matchedAddress: `${matchedCity.name}, ${matchedStreet.name}, ${buildingLabel}`,
    ...(note ? { note } : {}),
  };
}

interface IfSearchResponse {
  current?: {
    queue?: string;
    subQueue?: string;
    hasQueue?: string;
    possibleQueues?: string[];
    note?: string;
  };
}

/**
 * Resolves city + street + house -> queue via official Prykarpattiaoblenergo API:
 * POST https://be-svitlo.oe.if.ua/schedule-by-search
 */
export async function lookupIvanoFrankivskAddress(
  city: string,
  street: string,
  house: string,
): Promise<AddressLookupResult> {
  const cleanCity = stripCityPrefixes(city) || 'Івано-Франківськ';
  const cleanStreet = stripStreetPrefixes(street);
  const cleanHouse = house.trim();

  const addressVariants = Array.from(
    new Set([
      `${cleanCity},${cleanStreet},${cleanHouse}`,
      `${city.trim()},${cleanStreet},${cleanHouse}`,
    ]),
  );

  for (const addr of addressVariants) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(IF_SEARCH_URL, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: `accountNumber=&userSearchChoice=pob&address=${encodeURIComponent(addr)}`,
      });

      // API returns 200 for exact single queue, 300 when building has multiple possibleQueues
      if (res.status !== 200 && res.status !== 300) {
        continue;
      }

      const data = (await res.json()) as IfSearchResponse;
      const cur = data.current;

      if (cur?.queue && cur?.subQueue && cur.queue !== '-1' && cur.subQueue !== '-1') {
        return {
          groupKey: `${cur.queue.trim()}.${cur.subQueue.trim()}`,
          matchedAddress: `${cleanCity}, ${cleanStreet}, ${cleanHouse}`,
        };
      }

      if (Array.isArray(cur?.possibleQueues) && cur.possibleQueues.length > 0) {
        const first = cur.possibleQueues[0].trim();
        return {
          groupKey: first,
          matchedAddress: `${cleanCity}, ${cleanStreet}, ${cleanHouse}`,
          note: `Можливі черги для будинку: ${cur.possibleQueues.join(', ')}`,
        };
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(
    `Адресу «${cleanCity}, ${cleanStreet}, ${cleanHouse}» не знайдено у базі Прикарпаттяобленерго`,
  );
}

/**
 * Unified automatic address -> queue lookup across all supported official APIs:
 * Kyiv, Dnipro (DTEK), Dnipro (CEK), Lviv, Ivano-Frankivsk.
 */
export async function lookupRegionAddress(
  region: DtekRegion,
  city: string,
  street: string,
  house: string,
): Promise<AddressLookupResult> {
  if (region === 'kyiv' || region === 'dnipro-dtek' || region === 'dnipro-cek') {
    return lookupYasnoAddress(region, city, street, house);
  }
  if (region === 'lviv') {
    return lookupLvivAddress(city, street, house);
  }
  if (region === 'ivano-frankivsk') {
    return lookupIvanoFrankivskAddress(city, street, house);
  }
  throw new Error(`Автоматичний пошук через API недоступний для регіону ${region}`);
}
