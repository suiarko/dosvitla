import {
  deriveStatus,
  evaluateNotifications,
  formatLocalDateKey,
} from '../../src/shared/schedule-logic';
import type { DerivedStatus, DtekRegion, ThemeMode } from '../../src/shared/types';
import { fetchExtensionSchedule, lookupExtensionAddress } from './fetcher';
import {
  readExtensionState,
  writeExtensionState,
  type ExtensionConfig,
  type ExtensionStoredState,
} from './storage';

const ALARM_TICK = 'dosvitla-tick';
const ALARM_POLL = 'dosvitla-poll';
const NOTIFICATION_ICON = 'icons/icon-128.png';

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
  if (!state.notificationsEnabled || !state.snapshot) return;

  const todayKey = formatLocalDateKey(now);
  const pruned: Record<string, string> = {};
  for (const [k, dateKey] of Object.entries(state.sentNotificationKeys)) {
    if (dateKey === todayKey) {
      pruned[k] = dateKey;
    }
  }

  const alreadySent = new Set(Object.keys(pruned));
  const pending = evaluateNotifications(state.snapshot, alreadySent, now);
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
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureAlarms();
  await refreshNow();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_POLL) {
    await refreshNow();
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
  | { type: 'SAVE_CONFIG'; config: ExtensionConfig }
  | { type: 'SET_THEME'; themeMode: ThemeMode }
  | { type: 'SET_NOTIFICATIONS'; enabled: boolean }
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
          await writeExtensionState({
            config: message.config,
            lastError: null,
          });
          const state = await refreshNow();
          sendResponse({ ok: true, state });
          return;
        }
        case 'SET_THEME': {
          const state = await writeExtensionState({ themeMode: message.themeMode });
          sendResponse({ ok: true, state });
          return;
        }
        case 'SET_NOTIFICATIONS': {
          const state = await writeExtensionState({ notificationsEnabled: message.enabled });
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
