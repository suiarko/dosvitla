import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { supportsDirectAddressApi } from '../../src/shared/address-lookup';
import {
  deriveStatus,
  formatDurationHHMM,
  formatIsoToHHMM,
} from '../../src/shared/schedule-logic';
import {
  DTEK_REGIONS,
  getRegionMeta,
  STANDARD_QUEUES,
  type DtekRegion,
  type HourSlotStatus,
  type ThemeMode,
} from '../../src/shared/types';
import {
  BrandAppIcon,
  BrandTrayMark,
  RefreshIcon,
  SettingsIcon,
} from '../../src/renderer/components/BrandMark';
import type { ExtensionConfig, ExtensionStoredState } from './storage';

const SLOT_COLOR_VAR: Record<HourSlotStatus, string> = {
  on: 'var(--ds-status-on-dot)',
  off: 'var(--ds-status-off-dot)',
  maybe: 'var(--ds-status-emergency-dot)',
};

const SLOT_LABEL: Record<HourSlotStatus, string> = {
  on: 'Світло є',
  off: 'Відключення',
  maybe: 'Можливе / Аварія',
};

function applyThemeMeta(mode: ThemeMode): void {
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute('content', mode === 'system' ? 'light dark' : mode);
  }
}

async function sendBgMessage<T = { ok: boolean; state?: ExtensionStoredState; error?: string }>(
  payload: Record<string, unknown>,
): Promise<T> {
  return (await chrome.runtime.sendMessage(payload)) as T;
}

function ExtensionTimeline({
  slots,
  currentHour,
  isEmergency,
  isOffline,
}: {
  slots: HourSlotStatus[];
  currentHour: number;
  isEmergency: boolean;
  isOffline: boolean;
}) {
  const safeSlots: HourSlotStatus[] =
    slots.length === 24 ? slots : Array.from({ length: 24 }, () => 'on');

  return (
    <div aria-label="24-годинний графік на сьогодні">
      <div className="timeline-grid">
        {safeSlots.map((slot, hour) => {
          const eff: HourSlotStatus = isEmergency ? 'maybe' : slot;
          const isNow = hour === currentHour;
          const nextHour = (hour + 1) % 24;
          const range = `${String(hour).padStart(2, '0')}:00–${String(nextHour).padStart(2, '0')}:00`;
          return (
            <div key={hour} className="timeline-col" title={`${range}: ${SLOT_LABEL[eff]}`}>
              {isNow && <span className="timeline-dot-now" aria-hidden="true" />}
              <div
                className={`timeline-bar ${isNow ? 'current' : ''}`}
                style={{
                  backgroundColor: SLOT_COLOR_VAR[eff],
                  opacity: isOffline ? 0.45 : isNow ? 1 : 0.86,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="timeline-hours">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
    </div>
  );
}

function PopupApp() {
  const [state, setState] = useState<ExtensionStoredState | null>(null);
  const [editing, setEditing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [queueNotice, setQueueNotice] = useState<string | null>(null);

  // Setup form state
  const [region, setRegion] = useState<DtekRegion>('kyiv');
  const [queue, setQueue] = useState('');
  const [label, setLabel] = useState('м. Київ');
  const [city, setCity] = useState('м. Київ');
  const [street, setStreet] = useState('');
  const [house, setHouse] = useState('');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resolvedPreview, setResolvedPreview] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await sendBgMessage({ type: 'GET_STATE' });
      if (!active || !res?.state) return;
      applyThemeMeta(res.state.themeMode);
      setState(res.state);
      if (res.state.config) {
        setRegion(res.state.config.region);
        setQueue(res.state.config.queue);
        setLabel(res.state.config.label);
        setCity(getRegionMeta(res.state.config.region).defaultCity);
        setApiBaseUrl(res.state.config.apiBaseUrl ?? '');
      } else {
        setEditing(true);
      }
    })();

    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!queueNotice) return;
    const id = setTimeout(() => setQueueNotice(null), 8_000);
    return () => clearTimeout(id);
  }, [queueNotice]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await sendBgMessage({ type: 'REFRESH' });
      if (res?.state) setState(res.state);
    } finally {
      setRefreshing(false);
    }
  };

  const handleTheme = async (themeMode: ThemeMode) => {
    applyThemeMeta(themeMode);
    const res = await sendBgMessage({ type: 'SET_THEME', themeMode });
    if (res?.state) setState(res.state);
  };

  const handleToggleNotifications = async () => {
    if (!state) return;
    const res = await sendBgMessage({
      type: 'SET_NOTIFICATIONS',
      enabled: !state.notificationsEnabled,
    });
    if (res?.state) setState(res.state);
  };

  const handleRegionChange = (nextRegion: DtekRegion) => {
    const prevMeta = getRegionMeta(region);
    const nextMeta = getRegionMeta(nextRegion);
    setRegion(nextRegion);
    setFormError(null);
    setResolvedPreview(null);
    if (!label.trim() || label.trim() === prevMeta.defaultCity || label.trim() === prevMeta.shortLabel) {
      setLabel(nextMeta.defaultCity || nextMeta.shortLabel);
    }
    setCity(nextMeta.defaultCity);
    if (!supportsDirectAddressApi(nextRegion) && !queue) {
      setQueue('1.1');
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const canAutoLookup = supportsDirectAddressApi(region);
    let finalQueue = queue.trim();
    let finalLabel = label.trim() || getRegionMeta(region).shortLabel;
    let noticeText: string | null = null;

    setBusy(true);
    setFormError(null);
    try {
      if (canAutoLookup) {
        if (!street.trim() || !house.trim()) {
          if (!finalQueue) {
            setFormError('Введіть вулицю та номер будинку для автоматичного визначення черги.');
            return;
          }
        } else {
          const lookup = await sendBgMessage<{
            ok: boolean;
            result?: { groupKey: string; matchedAddress: string; note?: string };
            error?: string;
          }>({
            type: 'LOOKUP_ADDRESS',
            region,
            city: city.trim() || getRegionMeta(region).defaultCity,
            street: street.trim(),
            house: house.trim(),
            apiBaseUrl: apiBaseUrl.trim() || undefined,
          });
          if (!lookup.ok || !lookup.result) {
            setFormError(lookup.error ?? 'Адресу не знайдено — перевірте написання вулиці й будинку');
            return;
          }
          finalQueue = lookup.result.groupKey;
          finalLabel = `${street.trim()}, ${house.trim()}`;
          noticeText = `Визначено автоматично: Черга ${finalQueue}${lookup.result.note ? ` (${lookup.result.note})` : ''}`;
          setResolvedPreview(noticeText);
        }
      }

      if (!finalQueue) {
        setFormError('Оберіть вашу чергу (1.1–6.2).');
        return;
      }

      const config: ExtensionConfig = {
        region,
        queue: finalQueue,
        label: finalLabel,
        ...(apiBaseUrl.trim() ? { apiBaseUrl: apiBaseUrl.trim() } : {}),
      };

      const res = await sendBgMessage({ type: 'SAVE_CONFIG', config });
      if (res?.state) {
        setState(res.state);
        setQueue(finalQueue);
        setLabel(finalLabel);
        setQueueNotice(noticeText ?? `Збережено: Черга ${finalQueue}`);
        setEditing(false);
      } else {
        setFormError(res?.error ?? 'Помилка збереження');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <div className="body" style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
        Завантаження…
      </div>
    );
  }

  const regionMeta = getRegionMeta(region);
  const canAutoLookup = supportsDirectAddressApi(region);

  if (editing || !state.config) {
    return (
      <div>
        <div className="accent-strip" aria-hidden="true" />
        <header className="header">
          <div className="header-brand">
            <BrandAppIcon className="w-4 h-4" />
            <span className="header-title">ДоСвітла · Налаштування</span>
          </div>
          {state.config && (
            <button
              type="button"
              className="btn-secondary"
              style={{ height: 24, padding: '0 8px' }}
              onClick={() => setEditing(false)}
            >
              Назад
            </button>
          )}
        </header>

        <form className="form" onSubmit={handleSave} noValidate>
          <div>
            <label className="field-label" htmlFor="ext-region">
              Регіон
            </label>
            <select
              id="ext-region"
              className="input"
              value={region}
              onChange={(e) => handleRegionChange(e.target.value as DtekRegion)}
            >
              {DTEK_REGIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {canAutoLookup ? (
            <>
              {region !== 'kyiv' && (
                <div>
                  <label className="field-label" htmlFor="ext-city">
                    Населений пункт
                  </label>
                  <input
                    id="ext-city"
                    className="input"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder={regionMeta.cityPlaceholder}
                  />
                </div>
              )}

              <div className="row-street">
                <div>
                  <label className="field-label" htmlFor="ext-street">
                    Вулиця (черга визначиться автоматично)
                  </label>
                  <input
                    id="ext-street"
                    className="input"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    placeholder={
                      region === 'lviv'
                        ? 'напр. Наукова'
                        : region === 'ivano-frankivsk'
                          ? 'напр. Незалежності'
                          : 'напр. Рейтарська'
                    }
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ext-house">
                    Буд.
                  </label>
                  <input
                    id="ext-house"
                    className="input"
                    value={house}
                    onChange={(e) => setHouse(e.target.value)}
                    placeholder="19"
                  />
                </div>
              </div>

              {(queue || resolvedPreview) && (
                <div className="queue-notice" role="status">
                  <span>✓ {resolvedPreview ?? `Поточна черга: ${queue}`}</span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="row-2" style={{ alignItems: 'end' }}>
                <div>
                  <label className="field-label" htmlFor="ext-queue">
                    Ваша черга (для {regionMeta.shortLabel})
                  </label>
                  <select
                    id="ext-queue"
                    className="input"
                    value={STANDARD_QUEUES.includes(queue) ? queue : '1.1'}
                    onChange={(e) => setQueue(e.target.value)}
                  >
                    {STANDARD_QUEUES.map((q) => (
                      <option key={q} value={q}>
                        Черга {q}
                      </option>
                    ))}
                  </select>
                </div>
                <a
                  href={regionMeta.lookupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textDecoration: 'none',
                  }}
                >
                  Дізнатись чергу ↗
                </a>
              </div>
              <div>
                <label className="field-label" htmlFor="ext-label">
                  Назва локації
                </label>
                <input
                  id="ext-label"
                  className="input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`Дім · ${regionMeta.shortLabel}`}
                />
              </div>
            </>
          )}

          <div className="divider-row">
            <span style={{ color: 'var(--text-muted)' }}>Тема</span>
            <div className="segmented" role="group" aria-label="Тема">
              {(['system', 'light', 'dark'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn ${state.themeMode === m ? 'active' : ''}`}
                  onClick={() => handleTheme(m)}
                >
                  {m === 'system' ? 'Авто' : m === 'light' ? 'Світла' : 'Темна'}
                </button>
              ))}
            </div>
          </div>

          <div className="divider-row">
            <span style={{ color: 'var(--text-muted)' }}>Сповіщення (за 30 і 10 хв)</span>
            <button
              type="button"
              className={`seg-btn ${state.notificationsEnabled ? 'active' : ''}`}
              style={!state.notificationsEnabled ? { border: '1px solid var(--border-color)' } : undefined}
              onClick={handleToggleNotifications}
            >
              {state.notificationsEnabled ? 'Увімкнено' : 'Вимкнено'}
            </button>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                fontSize: 10.5,
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              {showAdvanced ? '▾ Сховати CDN API URL' : '▸ Вказати власний CDN API URL'}
            </button>
            {showAdvanced && (
              <input
                className="input"
                style={{ marginTop: 6 }}
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                placeholder="https://api.dosvitla.app"
              />
            )}
          </div>

          {formError && <p className="error-text">{formError}</p>}

          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Визначення черги…' : 'Зберегти'}
          </button>
        </form>
      </div>
    );
  }

  const status = state.snapshot ? deriveStatus(state.snapshot, now) : null;
  const isEmergency = status?.scheduleType === 'emergency';

  return (
    <div>
      <div className="accent-strip" aria-hidden="true" />
      <header className="header">
        <div className="header-brand">
          <span style={{ color: 'var(--ds-accent-icon)', display: 'inline-flex' }}>
            <BrandTrayMark className="w-4 h-4" />
          </span>
          <span className="header-title" title={state.config.label}>
            {state.config.label}
          </span>
        </div>

        <div className="header-actions">
          {status && (
            <span
              className={`regime-pill ${isEmergency ? 'emergency' : ''}`}
              title={
                isEmergency
                  ? 'Аварійне відключення — тривають ремонтні роботи'
                  : 'Діють планові графіки відключень'
              }
            >
              {isEmergency ? 'Аварійне' : 'Планові'}
            </span>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Оновити зараз"
            aria-label="Оновити зараз"
          >
            <RefreshIcon className={refreshing ? 'w-3.5 h-3.5 spin' : 'w-3.5 h-3.5'} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setEditing(true)}
            title="Налаштування"
            aria-label="Налаштування"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="body">
        {queueNotice && (
          <div className="queue-notice" role="status" aria-live="polite">
            <span>✓ {queueNotice}</span>
            <button
              type="button"
              onClick={() => setQueueNotice(null)}
              aria-label="Сховати"
              style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', padding: 0 }}
            >
              ×
            </button>
          </div>
        )}

        {!status ? (
          <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', padding: '12px 0' }}>
            {state.lastError || 'Очікування даних…'}
          </div>
        ) : status.state === 'power_on' ? (
          <div className="status-row">
            <div>
              <div className="status-badge" style={{ color: 'var(--ds-status-on)' }}>
                <span className="status-dot" style={{ background: 'var(--ds-status-on-dot)' }} />
                <span>Світло є</span>
              </div>
              {status.minutesRemaining !== null ? (
                <div className="status-sub">
                  Планове відключення о{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>{status.targetTimeLabel}</strong>
                </div>
              ) : (
                <div className="status-sub" style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                  До кінця доби без відключень
                </div>
              )}
            </div>
            {status.minutesRemaining !== null && (
              <div className="timer-box">
                <div className="timer-label">через</div>
                <div className="timer-value">{formatDurationHHMM(status.minutesRemaining)}</div>
              </div>
            )}
          </div>
        ) : status.state === 'power_off' ? (
          <div className="status-row">
            <div>
              <div className="status-badge" style={{ color: 'var(--ds-status-off)' }}>
                <span className="status-dot" style={{ background: 'var(--ds-status-off-dot)' }} />
                <span>Світла немає · Планове відключення</span>
              </div>
              <div className="status-sub">
                Орієнтовне відновлення о{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{status.targetTimeLabel ?? '--:--'}</strong>
              </div>
            </div>
            {status.minutesRemaining !== null && (
              <div className="timer-box">
                <div className="timer-label">до світла</div>
                <div className="timer-value" style={{ color: 'var(--ds-status-off)' }}>
                  {formatDurationHHMM(status.minutesRemaining)}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="emergency-box">
            <div className="status-badge" style={{ color: 'var(--ds-status-emergency)' }}>
              <span className="status-dot" style={{ background: 'var(--ds-status-emergency-dot)' }} />
              <span>Аварійне відключення</span>
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 11.5, lineHeight: 1.35 }}>
              {status.emergency?.reason && /ремонт/i.test(status.emergency.reason)
                ? status.emergency.reason
                : `Тривають ремонтні роботи.${status.emergency?.reason ? ` ${status.emergency.reason}` : ''}`}
            </p>
            <div
              style={{
                marginTop: 5,
                fontSize: 11,
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--ds-status-emergency)',
              }}
            >
              {status.emergency?.restoreAt
                ? `Орієнтовний час відновлення: ${status.emergency.restoreAt}`
                : 'Орієнтовний час відновлення уточнюється'}
            </div>
          </div>
        )}

        <ExtensionTimeline
          slots={state.snapshot?.hourlySlots ?? []}
          currentHour={now.getHours()}
          isEmergency={isEmergency}
          isOffline={state.isOffline}
        />

        <footer className="footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>
              {state.snapshot
                ? `Оновлено о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
                : 'Очікування…'}
            </span>
            {state.isOffline && <span className="offline-chip">Офлайн</span>}
          </div>
          <span className="queue-chip">
            {state.snapshot?.queueName ?? `Черга ${state.config.queue}`}
          </span>
        </footer>
      </main>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>,
  );
}
