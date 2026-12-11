import {
  deriveStatus,
  evaluateNotifications,
  formatLocalDateKey,
  isNewerVersion,
} from '../../src/shared/schedule-logic';
import type { DerivedStatus, DtekRegion, ThemeMode } from '../../src/shared/types';
import { fetchExtensionSchedule, lookupExtensionAddress } from './fetcher';
import {
  readExtensionState,
  writeExtensionState,
  type AlertLeadMinutes,
  type ExtensionConfig,
  type ExtensionLocation,
  type ExtensionStoredState,
} from './storage';

const ALARM_TICK = 'dosvitla-tick';
const ALARM_POLL = 'dosvitla-poll';
const ALARM_UPDATE = 'dosvitla-update';
const NOTIFICATION_ICON = 'icons/icon-128.png';
const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/suiarko/dosvitla/releases/latest';

function formatCompactBadge(status: DerivedStatus): string {
  if (status.state === 'emergency') return 'Авар';
  if (status.minutesRemaining === null) return 'Є';

  const mins = Math.max(0, Math.round(status.minutesRemaining));
  if (mins < 60) {
    return `${mins}м`;
  }
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

async function syncActionBadge(state: ExtensionStoredState, now: Date = new Date()): Promise<void> {
  if (!state.config || !state.snapshot) {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'ДоСвітла — натисніть для налаштування' });
    return;
  }

  const todayKey = formatLocalDateKey(now);
  if (state.snapshot.dateKey !== todayKey) {
    await chrome.action.setBadgeText({ text: '—' });
    await chrome.action.setBadgeBackgroundColor({ color: '#52525B' });
    if (chrome.action.setBadgeTextColor) {
      await chrome.action.setBadgeTextColor({ color: '#FFFFFF' });
    }
    await chrome.action.setTitle({
      title: `ДоСвітла (${state.config.label}) — Немає актуальних даних на сьогодні`,
    });
    return;
  }

  const status = deriveStatus(state.snapshot, now);
  const text = formatCompactBadge(status);

  let bgColor = '#16A34A'; // Power on
  let textColor = '#FFFFFF';
  if (state.isOffline) {
    bgColor = '#52525B';
  } else if (status.state === 'power_off') {
    bgColor = '#E11D48';
  } else if (status.state === 'emergency') {
    bgColor = '#F5C542';
    textColor = '#18181B';
  } else if (status.minutesRemaining !== null && status.minutesRemaining <= 30) {
    bgColor = '#D97706';
  }

  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: bgColor });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: textColor });
  }
  await chrome.action.setTitle({
    title: `ДоСвітла (${state.config.label}) — ${status.trayTooltip}`,
  });
}

async function processNotifications(
  state: ExtensionStoredState,
  now: Date = new Date(),
): Promise<void> {
  const todayKey = formatLocalDateKey(now);
  if (!state.notificationsEnabled || !state.snapshot || state.snapshot.dateKey !== todayKey) {
    return;
  }
  const pruned: Record<string, string> = {};
  for (const [k, dateKey] of Object.entries(state.sentNotificationKeys)) {
    if (dateKey === todayKey) {
      pruned[k] = dateKey;
    }
  }

  const alreadySent = new Set(Object.keys(pruned));
  const pending = evaluateNotifications(state.snapshot, alreadySent, now).filter((item) => {
    if (item.key.includes(':emergency:')) return state.alertEmergency;
    if (state.alertLeadMinutes === 0) return false;
    return true;
  });

  if (pending.length === 0) return;

  for (const item of pending) {
    pruned[item.key] = todayKey;
    try {
      await chrome.notifications.create(`dosvitla-${Date.now()}-${item.key}`, {
        type: 'basic',
        iconUrl: NOTIFICATION_ICON,
        title: item.title,
        message: item.body,
        priority: item.key.includes(':emergency:') ? 2 : 1,
      });
    } catch {
      // Ignore OS notification permission errors gracefully
    }
  }

  await writeExtensionState({ sentNotificationKeys: pruned });
}

async function ensureAlarms(): Promise<void> {
  const tick = await chrome.alarms.get(ALARM_TICK);
  if (!tick) {
    await chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  }
  const poll = await chrome.alarms.get(ALARM_POLL);
  if (!poll) {
    await chrome.alarms.create(ALARM_POLL, { periodInMinutes: 10 });
  }
  const upd = await chrome.alarms.get(ALARM_UPDATE);
  if (!upd) {
    await chrome.alarms.create(ALARM_UPDATE, { periodInMinutes: 240 });
  }
}

async function checkExtensionUpdate(): Promise<void> {
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      signal: AbortSignal.timeout(6_000),
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return;

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };

    const currentVersion = chrome.runtime.getManifest().version;
    const latestVersion = (data.tag_name ?? '').replace(/^v/i, '');
    if (!latestVersion || !isNewerVersion(latestVersion, currentVersion)) {
      await writeExtensionState({ updateAvailable: null });
      return;
    }

    const zipAsset = data.assets?.find((a) =>
      (a.name ?? '').toLowerCase().includes('extension'),
    );
    await writeExtensionState({
      updateAvailable: {
        latestVersion,
        downloadUrl: zipAsset?.browser_download_url ?? data.html_url ?? 'https://github.com/suiarko/dosvitla/releases/latest',
        checkedAt: new Date().toISOString(),
      },
    });
  } catch {
    // Ignore update check network errors silently
  }
}

async function refreshNow(): Promise<ExtensionStoredState> {
  const current = await readExtensionState();
  if (!current.config) {
    await syncActionBadge(current);
    return current;
  }

  const now = new Date();
  try {
    const snapshot = await fetchExtensionSchedule(current.config, now);
    const updated = await writeExtensionState({
      snapshot,
      isOffline: false,
      lastError: null,
    });
    await syncActionBadge(updated, now);
    await processNotifications(updated, now);
    return updated;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Не вдалося оновити графік';
    const updated = await writeExtensionState({
      isOffline: true,
      lastError: message,
    });
    await syncActionBadge(updated, now);
    return updated;
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await ensureAlarms();
  await refreshNow();
  await checkExtensionUpdate();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await refreshNow();
  await checkExtensionUpdate();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_POLL) {
    await refreshNow();
    return;
  }
  if (alarm.name === ALARM_UPDATE) {
    await checkExtensionUpdate();
    return;
  }
  if (alarm.name === ALARM_TICK) {
    const state = await readExtensionState();
    const now = new Date();
    await syncActionBadge(state, now);
    await processNotifications(state, now);
  }
});

type IncomingMessage =
  | { type: 'GET_STATE' }
  | { type: 'REFRESH' }
  | { type: 'SAVE_CONFIG'; config: ExtensionConfig; locationId?: string }
  | { type: 'SWITCH_LOCATION'; locationId: string }
  | { type: 'DELETE_LOCATION'; locationId: string }
  | { type: 'SET_THEME'; themeMode: ThemeMode }
  | { type: 'SET_MONO'; monoMode: boolean }
  | {
      type: 'SET_ALERTS';
      notificationsEnabled?: boolean;
      alertLeadMinutes?: AlertLeadMinutes;
      alertScheduleChanges?: boolean;
      alertEmergency?: boolean;
    }
  | {
      type: 'LOOKUP_ADDRESS';
      region: DtekRegion;
      city: string;
      street: string;
      house: string;
      apiBaseUrl?: string;
    };

chrome.runtime.onMessage.addListener((message: IncomingMessage, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message.type) {
        case 'GET_STATE': {
          await ensureAlarms();
          const state = await readExtensionState();
          await syncActionBadge(state);
          sendResponse({ ok: true, state });
          return;
        }
        case 'REFRESH': {
          const state = await refreshNow();
          sendResponse({ ok: true, state });
          return;
        }
        case 'SAVE_CONFIG': {
          const current = await readExtensionState();
          const locId = message.locationId ?? current.activeLocationId ?? `loc-${Date.now()}`;
          const nextLoc: ExtensionLocation = {
            id: locId,
            name: message.config.label || 'Дім',
            region: message.config.region,
            queue: message.config.queue,
            city: message.config.city,
            street: message.config.street,
            house: message.config.house,
          };
          const existingIdx = current.locations.findIndex((l) => l.id === locId);
          const locations =
            existingIdx >= 0
              ? current.locations.map((l) => (l.id === locId ? nextLoc : l))
              : [...current.locations, nextLoc];

          await writeExtensionState({
            config: message.config,
            locations,
            activeLocationId: locId,
            lastError: null,
          });
          const state = await refreshNow();
          sendResponse({ ok: true, state });
          return;
        }
        case 'SWITCH_LOCATION': {
          const current = await readExtensionState();
          const loc = current.locations.find((l) => l.id === message.locationId);
          if (!loc) {
            sendResponse({ ok: false, error: 'Локацію не знайдено' });
            return;
          }
          const nextConfig: ExtensionConfig = {
            region: loc.region,
            queue: loc.queue,
            label: loc.name,
            city: loc.city,
            street: loc.street,
            house: loc.house,
            apiBaseUrl: current.config?.apiBaseUrl,
          };
          await writeExtensionState({
            config: nextConfig,
            activeLocationId: loc.id,
            lastError: null,
          });
          const state = await refreshNow();
          sendResponse({ ok: true, state });
          return;
        }
        case 'DELETE_LOCATION': {
          const current = await readExtensionState();
          const remaining = current.locations.filter((l) => l.id !== message.locationId);
          const nextActive =
            current.activeLocationId === message.locationId
              ? (remaining[0] ?? null)
              : current.locations.find((l) => l.id === current.activeLocationId) ?? null;

          const nextConfig: ExtensionConfig | null = nextActive
            ? {
                region: nextActive.region,
                queue: nextActive.queue,
                label: nextActive.name,
                city: nextActive.city,
                street: nextActive.street,
                house: nextActive.house,
                apiBaseUrl: current.config?.apiBaseUrl,
              }
            : null;

          await writeExtensionState({
            locations: remaining,
            activeLocationId: nextActive?.id ?? null,
            config: nextConfig,
            snapshot: nextConfig ? current.snapshot : null,
          });
          const state = nextConfig ? await refreshNow() : await readExtensionState();
          sendResponse({ ok: true, state });
          return;
        }
        case 'SET_THEME': {
          const state = await writeExtensionState({ themeMode: message.themeMode });
          sendResponse({ ok: true, state });
          return;
        }
        case 'SET_MONO': {
          const state = await writeExtensionState({ monoMode: message.monoMode });
          sendResponse({ ok: true, state });
          return;
        }
        case 'SET_ALERTS': {
          const patch: Partial<ExtensionStoredState> = {};
          if (message.notificationsEnabled !== undefined) {
            patch.notificationsEnabled = message.notificationsEnabled;
          }
          if (message.alertLeadMinutes !== undefined) {
            patch.alertLeadMinutes = message.alertLeadMinutes;
            patch.notificationsEnabled = message.alertLeadMinutes > 0;
          }
          if (message.alertScheduleChanges !== undefined) {
            patch.alertScheduleChanges = message.alertScheduleChanges;
          }
          if (message.alertEmergency !== undefined) {
            patch.alertEmergency = message.alertEmergency;
          }
          const state = await writeExtensionState(patch);
          sendResponse({ ok: true, state });
          return;
        }
        case 'LOOKUP_ADDRESS': {
          const result = await lookupExtensionAddress(
            message.region,
            message.city,
            message.street,
            message.house,
            message.apiBaseUrl,
          );
          sendResponse({ ok: true, result });
          return;
        }
        default: {
          sendResponse({ ok: false, error: 'Unknown message type' });
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Unexpected error';
      sendResponse({ ok: false, error });
    }
  })();
  return true;
});
