import {
  extractQueueSnapshot,
  type NormalizedRegionPayload,
  type YasnoLookupResult,
} from '../../src/shared/cdn-schema';
import { lookupRegionAddress } from '../../src/shared/address-lookup';
import type { DtekRegion, ScheduleSnapshot } from '../../src/shared/types';
import { collectRegionSchedule } from '../../worker/src/collectors';
import type { ExtensionConfig } from './storage';

export const DEFAULT_WORKER_URL = 'https://api.dosvitla.app';

async function fetchFromWorkerCdn(
  baseUrl: string,
  region: DtekRegion,
  queue: string,
): Promise<ScheduleSnapshot> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const url = `${cleanBase}/v1/schedule/${encodeURIComponent(region)}.json`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7_000),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`CDN HTTP ${res.status}`);
  }
  const payload = (await res.json()) as NormalizedRegionPayload;
  const snapshot = extractQueueSnapshot(payload, queue);
  if (!snapshot) {
    throw new Error(`Чергу ${queue} не знайдено у графіку`);
  }
  return snapshot;
}

/**
 * Fetches schedule from the Cloudflare Worker CDN first (when configured/available)
 * and seamlessly falls back to direct official APIs so the extension works immediately
 * even before a custom Worker domain is deployed.
 */
export async function fetchExtensionSchedule(
  config: ExtensionConfig,
  now: Date = new Date(),
): Promise<ScheduleSnapshot> {
  const workerBase = (config.apiBaseUrl ?? '').trim() || DEFAULT_WORKER_URL;

  try {
    return await fetchFromWorkerCdn(workerBase, config.region, config.queue);
  } catch {
    // Fallback to direct official regional API / open mirror
    const payload = await collectRegionSchedule(config.region, now);
    const snapshot = extractQueueSnapshot(payload, config.queue);
    if (!snapshot) {
      throw new Error(`Чергу ${config.queue} не знайдено для обраного регіону`);
    }
    return snapshot;
  }
}

/**
 * Resolves address -> queue across all direct-API regions
 * (Kyiv, Dnipro DTEK, Dnipro CEK, Lviv, Ivano-Frankivsk).
 * Tries Worker CORS endpoint first, then direct official APIs (permitted via host_permissions).
 */
export async function lookupExtensionAddress(
  region: DtekRegion,
  city: string,
  street: string,
  house: string,
  apiBaseUrl?: string,
): Promise<YasnoLookupResult> {
  const workerBase = (apiBaseUrl ?? '').trim() || DEFAULT_WORKER_URL;
  try {
    const cleanBase = workerBase.replace(/\/+$/, '');
    const qs = new URLSearchParams({ region, city, street, house });
    const res = await fetch(`${cleanBase}/v1/lookup?${qs.toString()}`, {
      signal: AbortSignal.timeout(6_000),
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      return (await res.json()) as YasnoLookupResult;
    }
  } catch {
    // Fall back to direct official regional API
  }

  return lookupRegionAddress(region, city, street, house);
}
