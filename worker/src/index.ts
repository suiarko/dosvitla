import type { DtekRegion } from '../../src/shared/types';
import {
  collectRegionSchedule,
  lookupRegionAddress,
  SUPPORTED_REGIONS,
} from './collectors';

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface Env {
  SCHEDULES_KV?: KVNamespaceLike;
  ALLOW_ORIGIN?: string;
}

interface ScheduledEventLike {
  cron: string;
  scheduledTime: number;
}

interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

const KV_TTL_SECONDS = 60 * 60; // 1 hour safety TTL (refreshed every 5 min by cron)
const EDGE_CACHE_SECONDS = 120; // 2 min CDN cache + 5 min SWR

function corsHeaders(env: Env): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': env.ALLOW_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(
  body: unknown,
  env: Env,
  status = 200,
  cacheControl = 'no-store',
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...corsHeaders(env),
    },
  });
}

function isSupportedRegion(value: string): value is DtekRegion {
  return (SUPPORTED_REGIONS as readonly string[]).includes(value);
}

function kvKey(region: DtekRegion): string {
  return `v1:schedule:${region}`;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContextLike,
  ): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    if (request.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed' }, env, 405);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // 1. Health & supported regions
    if (path === '/' || path === '/v1/health') {
      return jsonResponse(
        {
          service: 'dosvitla-api',
          version: 1,
          ok: true,
          regions: SUPPORTED_REGIONS,
          timestamp: new Date().toISOString(),
        },
        env,
        200,
        'public, max-age=60',
      );
    }

    // 2. Normalized regional schedule JSON: GET /v1/schedule/:region.json
    const scheduleMatch = path.match(/^\/v1\/schedule\/([a-z-]+)\.json$/);
    if (scheduleMatch) {
      const regionParam = scheduleMatch[1];
      if (!isSupportedRegion(regionParam)) {
        return jsonResponse({ error: `Unknown region: ${regionParam}` }, env, 404);
      }

      const cache =
        typeof caches !== 'undefined'
          ? (caches as unknown as { default?: Cache }).default
          : undefined;
      const cacheKey = new Request(url.toString(), { method: 'GET' });

      if (cache) {
        const cachedEdge = await cache.match(cacheKey);
        if (cachedEdge) return cachedEdge;
      }

      // Read pre-warmed JSON from KV when configured
      if (env.SCHEDULES_KV) {
        const stored = await env.SCHEDULES_KV.get(kvKey(regionParam));
        if (stored) {
          const response = new Response(stored, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': `public, max-age=${EDGE_CACHE_SECONDS}, stale-while-revalidate=300`,
              'X-DoSvitla-Cache': 'KV',
              ...corsHeaders(env),
            },
          });
          if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
          return response;
        }
      }

      // Cold-start / local dev fallback: collect live on-demand and populate caches
      try {
        const payload = await collectRegionSchedule(regionParam, new Date());
        const serialized = JSON.stringify(payload);

        if (env.SCHEDULES_KV) {
          ctx.waitUntil(
            env.SCHEDULES_KV.put(kvKey(regionParam), serialized, {
              expirationTtl: KV_TTL_SECONDS,
            }),
          );
        }

        const response = new Response(serialized, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${EDGE_CACHE_SECONDS}, stale-while-revalidate=300`,
            'X-DoSvitla-Cache': 'LIVE',
            ...corsHeaders(env),
          },
        });
        if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
        return response;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Upstream fetch failed';
        return jsonResponse({ error: message }, env, 502);
      }
    }

    // 3. One-time automatic address -> queue lookup (Kyiv, Dnipro DTEK/CEK, Lviv, Ivano-Frankivsk)
    if (path === '/v1/lookup' || path === '/v1/lookup/yasno') {
      const regionParam = url.searchParams.get('region') ?? '';
      const city = url.searchParams.get('city') ?? '';
      const street = url.searchParams.get('street') ?? '';
      const house = url.searchParams.get('house') ?? '';

      if (!isSupportedRegion(regionParam)) {
        return jsonResponse({ error: 'Invalid region' }, env, 400);
      }
      if (!street.trim() || !house.trim()) {
        return jsonResponse({ error: 'street and house are required' }, env, 400);
      }

      try {
        const result = await lookupRegionAddress(regionParam, city, street, house);
        return jsonResponse(result, env, 200, 'private, max-age=300');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Lookup failed';
        return jsonResponse({ error: message }, env, 404);
      }
    }

    return jsonResponse({ error: 'Not found' }, env, 404);
  },

  async scheduled(
    _event: ScheduledEventLike,
    env: Env,
    ctx: ExecutionContextLike,
  ): Promise<void> {
    const now = new Date();
    const job = Promise.allSettled(
      SUPPORTED_REGIONS.map(async (region) => {
        const payload = await collectRegionSchedule(region, now);
        if (env.SCHEDULES_KV) {
          await env.SCHEDULES_KV.put(kvKey(region), JSON.stringify(payload), {
            expirationTtl: KV_TTL_SECONDS,
          });
        }
      }),
    );
    ctx.waitUntil(job);
  },
};
