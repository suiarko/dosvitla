import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { supportsDirectAddressApi } from '../../src/shared/address-lookup';
import {
  deriveStatus,
  formatDurationHHMM,
  formatIsoToHHMM,
  formatLocalDateKey,
  formatMinutesAsClock,
  normalizeIntervals,
} from '../../src/shared/schedule-logic';
import {
  DTEK_REGIONS,
  getRegionMeta,
  STANDARD_QUEUES,
  type DtekRegion,
  type HourSlotStatus,
  type OutageInterval,
  type ThemeMode,
} from '../../src/shared/types';
import {
  BrandTrayMark,
  RefreshIcon,
  SettingsIcon,
} from '../../src/renderer/components/BrandMark';
import type {
  AlertLeadMinutes,
  ExtensionConfig,
  ExtensionLocation,
  ExtensionStoredState,
} from './storage';

type PopupView = 'main' | 'settings' | 'addresses' | 'addressForm';
type LookupMethod = 'street' | 'queue';

const SLOT_LABEL: Record<HourSlotStatus, string> = {
  on: 'Світло є',
  off: 'Без світла',
  maybe: 'Можливе / Аварія',
};

const LOCATION_PRESETS = ['Дім', 'Офіс', 'Батьки', 'Дача'] as const;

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

function formatShortDate(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}`;
}

function formatDurationLabel(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs} год ${mins} хв`;
  if (hrs > 0) return `${hrs} год`;
  return `${mins} хв`;
}

function formatIntervalRange(iv: OutageInterval): string {
  const start = formatMinutesAsClock(iv.startMinute);
  const end = iv.endMinute >= 1440 ? '24:00' : formatMinutesAsClock(iv.endMinute);
  return `${start}–${end}`;
}

function formatLocationHeaderTitle(config: ExtensionConfig): string {
  if (config.street) {
    const addr = [config.street, config.house].filter(Boolean).join(', ');
    if (config.label && config.label !== addr && !config.label.includes(config.street)) {
      return `${config.label} · ${addr}`;
    }
    return addr;
  }
  return config.label || getRegionMeta(config.region).shortLabel;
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
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const safeSlots: HourSlotStatus[] =
    slots.length === 24 ? slots : Array.from({ length: 24 }, () => 'on');

  const tooltipText =
    hoveredHour !== null
      ? (() => {
          const nextHour = (hoveredHour + 1) % 24;
          const range = `${String(hoveredHour).padStart(2, '0')}:00–${String(nextHour).padStart(2, '0')}:00`;
          const eff: HourSlotStatus = isEmergency ? 'maybe' : safeSlots[hoveredHour];
          return `${range} · ${SLOT_LABEL[eff]}`;
        })()
      : null;

  return (
    <div className="timeline-wrap" aria-label="24-годинний графік на сьогодні">
      {tooltipText && <div className="timeline-tooltip">{tooltipText}</div>}
      <div className="timeline-grid">
        {safeSlots.map((slot, hour) => {
          const eff: HourSlotStatus = isEmergency ? 'maybe' : slot;
          const isNow = hour === currentHour;
          return (
            <div
              key={hour}
              className="timeline-col"
              onMouseEnter={() => setHoveredHour(hour)}
              onMouseLeave={() => setHoveredHour(null)}
            >
              {isNow && <span className="timeline-dot-now" aria-hidden="true" />}
              <div
                className={`timeline-bar ${eff} ${isNow ? 'current' : ''}`}
                style={{ opacity: isOffline ? 0.45 : isNow ? 1 : 0.92 }}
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
  const [view, setView] = useState<PopupView>('main');
  const [showLocationsMenu, setShowLocationsMenu] = useState(false);
  const [showBellMenu, setShowBellMenu] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedSchedule, setCopiedSchedule] = useState(false);
  const [selectedDay, setSelectedDay] = useState<'today' | 'tomorrow'>('today');
  const [now, setNow] = useState(() => new Date());
  const [queueNotice, setQueueNotice] = useState<string | null>(null);

  // Address Form State
  const [editingLocId, setEditingLocId] = useState<string | undefined>(undefined);
  const [locName, setLocName] = useState('Дім');
  const [region, setRegion] = useState<DtekRegion>('kyiv');
  const [lookupMethod, setLookupMethod] = useState<LookupMethod>('street');
  const [city, setCity] = useState('м. Київ');
  const [street, setStreet] = useState('');
  const [house, setHouse] = useState('');
  const [queue, setQueue] = useState('1.1');
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await sendBgMessage({ type: 'GET_STATE' });
      if (!active || !res?.state) return;
      applyThemeMeta(res.state.themeMode);
      setState(res.state);
      if (!res.state.config) {
        setView('addressForm');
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
    const id = setTimeout(() => setQueueNotice(null), 7_000);
    return () => clearTimeout(id);
  }, [queueNotice]);

  const openAddressForm = (loc?: ExtensionLocation) => {
    setShowLocationsMenu(false);
    setFormError(null);
    if (loc) {
      setEditingLocId(loc.id);
      setLocName(loc.name || 'Дім');
      setRegion(loc.region);
      setCity(loc.city ?? getRegionMeta(loc.region).defaultCity);
      setStreet(loc.street ?? '');
      setHouse(loc.house ?? '');
      setQueue(loc.queue || '1.1');
      setLookupMethod(supportsDirectAddressApi(loc.region) || loc.street ? 'street' : 'queue');
    } else {
      setEditingLocId(`loc-${Date.now()}`);
      setLocName(state?.locations.length ? 'Офіс' : 'Дім');
      setRegion('kyiv');
      setCity('м. Київ');
      setStreet('');
      setHouse('');
      setQueue('1.1');
      setLookupMethod('street');
    }
    setApiBaseUrl(state?.config?.apiBaseUrl ?? '');
    setView('addressForm');
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await sendBgMessage({ type: 'REFRESH' });
      if (res?.state) setState(res.state);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSwitchLocation = async (locationId: string) => {
    setShowLocationsMenu(false);
    const res = await sendBgMessage({ type: 'SWITCH_LOCATION', locationId });
    if (res?.state) setState(res.state);
  };

  const handleDeleteLocation = async (locationId: string) => {
    const res = await sendBgMessage({ type: 'DELETE_LOCATION', locationId });
    if (res?.state) {
      setState(res.state);
      if (!res.state.config) {
        openAddressForm();
      }
    }
  };

  const handleTheme = async (themeMode: ThemeMode) => {
    applyThemeMeta(themeMode);
    const res = await sendBgMessage({ type: 'SET_THEME', themeMode });
    if (res?.state) setState(res.state);
  };

  const handleMono = async (monoMode: boolean) => {
    const res = await sendBgMessage({ type: 'SET_MONO', monoMode });
    if (res?.state) setState(res.state);
  };

  const handleAlerts = async (patch: {
    alertLeadMinutes?: AlertLeadMinutes;
    alertScheduleChanges?: boolean;
    alertEmergency?: boolean;
  }) => {
    const res = await sendBgMessage({ type: 'SET_ALERTS', ...patch });
    if (res?.state) setState(res.state);
  };

  const handleRegionChange = (nextRegion: DtekRegion) => {
    const prevMeta = getRegionMeta(region);
    const nextMeta = getRegionMeta(nextRegion);
    setRegion(nextRegion);
    setFormError(null);
    if (!city.trim() || city.trim() === prevMeta.defaultCity) {
      setCity(nextMeta.defaultCity);
    }
    if (!supportsDirectAddressApi(nextRegion) && !street.trim()) {
      setLookupMethod('queue');
    } else if (supportsDirectAddressApi(nextRegion)) {
      setLookupMethod('street');
    }
  };

  const handleSaveAddress = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const canAutoLookup = supportsDirectAddressApi(region);
    const trimmedCity = city.trim() || getRegionMeta(region).defaultCity;
    const trimmedStreet = street.trim();
    const trimmedHouse = house.trim();
    const cleanName = locName.trim() || (trimmedStreet ? `${trimmedStreet}, ${trimmedHouse}` : getRegionMeta(region).shortLabel);

    let finalQueue = queue.trim();
    let noticeText: string | null = null;

    setBusy(true);
    setFormError(null);
    try {
      if (lookupMethod === 'street' && canAutoLookup) {
        if (!trimmedStreet || !trimmedHouse) {
          setFormError('Введіть вулицю та номер будинку для автоматичного визначення черги.');
          return;
        }
        const lookup = await sendBgMessage<{
          ok: boolean;
          result?: { groupKey: string; matchedAddress: string; note?: string };
          error?: string;
        }>({
          type: 'LOOKUP_ADDRESS',
          region,
          city: trimmedCity,
          street: trimmedStreet,
          house: trimmedHouse,
          apiBaseUrl: apiBaseUrl.trim() || undefined,
        });
        if (!lookup.ok || !lookup.result) {
          setFormError(lookup.error ?? 'Адресу не знайдено — спробуйте вкладку «Знаю чергу»');
          return;
        }
        finalQueue = lookup.result.groupKey;
        noticeText = `Визначено автоматично: Черга ${finalQueue}`;
      }

      if (!finalQueue) {
        setFormError('Оберіть вашу чергу (1.1–6.2).');
        return;
      }

      const config: ExtensionConfig = {
        region,
        queue: finalQueue,
        label: cleanName,
        ...(trimmedCity ? { city: trimmedCity } : {}),
        ...(trimmedStreet ? { street: trimmedStreet } : {}),
        ...(trimmedHouse ? { house: trimmedHouse } : {}),
        ...(apiBaseUrl.trim() ? { apiBaseUrl: apiBaseUrl.trim() } : {}),
      };

      const res = await sendBgMessage({
        type: 'SAVE_CONFIG',
        config,
        locationId: editingLocId,
      });

      if (res?.state) {
        setState(res.state);
        setQueueNotice(noticeText ?? `Збережено: Черга ${finalQueue}`);
        setView('main');
      } else {
        setFormError(res?.error ?? 'Помилка збереження');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopySchedule = async () => {
    if (!state?.config || !state.snapshot) return;
    const intervals = normalizeIntervals(state.snapshot.outageIntervals);
    const listText =
      intervals.length > 0
        ? intervals.map(formatIntervalRange).join(', ')
        : 'відключень не заплановано';
    const title = formatLocationHeaderTitle(state.config);
    const text = `ДоСвітла (${title} · ${state.snapshot.queueName ?? `Черга ${state.config.queue}`}): ${listText}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSchedule(true);
      setTimeout(() => setCopiedSchedule(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!state) {
    return (
      <div className="popup-root">
        <div className="body" style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
          Завантаження…
        </div>
      </div>
    );
  }

  const rootClass = `popup-root ${state.monoMode ? 'mono-mode' : ''}`;

  // ---------------------------------------------------------------------------
  // VIEW: ADDRESS FORM
  // ---------------------------------------------------------------------------
  if (view === 'addressForm' || !state.config) {
    const regionMeta = getRegionMeta(region);
    const canAutoLookup = supportsDirectAddressApi(region);

    return (
      <div className={rootClass}>
        <div className="subview-header">
          <button
            type="button"
            className="back-btn"
            onClick={() => {
              if (state.config) setView(state.locations.length > 0 ? 'addresses' : 'main');
            }}
            disabled={!state.config}
          >
            {state.config && <span>←</span>}
            <span>Налаштування адреси</span>
          </button>
          <span className="queue-chip" style={{ fontSize: 10.5 }}>
            {state.locations.length} {state.locations.length === 1 ? 'адреса' : 'адрес'}
          </span>
        </div>

        <form className="subview-body" onSubmit={handleSaveAddress} noValidate>
          <div>
            <label className="field-label" htmlFor="addr-name">
              Назва локації
            </label>
            <input
              id="addr-name"
              className="input"
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder="Наприклад: Дім, Офіс, Дача"
            />
            <div className="chips-row">
              {LOCATION_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip-btn"
                  onClick={() => setLocName(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="addr-region">
              Регіон / Обленерго
            </label>
            <select
              id="addr-region"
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

          {region !== 'kyiv' && (
            <div>
              <label className="field-label" htmlFor="addr-city">
                Населений пункт
              </label>
              <input
                id="addr-city"
                className="input"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={regionMeta.cityPlaceholder}
              />
            </div>
          )}

          <div>
            <div className="method-tabs" role="tablist">
              <button
                type="button"
                className={`method-tab ${lookupMethod === 'street' ? 'active' : ''}`}
                onClick={() => setLookupMethod('street')}
              >
                За адресою
              </button>
              <button
                type="button"
                className={`method-tab ${lookupMethod === 'queue' ? 'active' : ''}`}
                onClick={() => setLookupMethod('queue')}
              >
                Знаю чергу
              </button>
            </div>

            {lookupMethod === 'street' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div className="row-street">
                  <input
                    className="input"
                    value={street}
                    onChange={(e) => setStreet(e.target.value)}
                    placeholder={
                      region === 'lviv'
                        ? 'Вулиця (напр. Наукова)'
                        : region === 'ivano-frankivsk'
                          ? 'Вулиця (напр. Незалежності)'
                          : 'Вулиця (напр. Соборна)'
                    }
                  />
                  <input
                    className="input"
                    value={house}
                    onChange={(e) => setHouse(e.target.value)}
                    placeholder="Буд."
                  />
                </div>
                {canAutoLookup ? (
                  <div className="queue-notice" style={{ fontWeight: 500 }}>
                    <span>✓ Черга визначиться автоматично при збереженні</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Оберіть чергу нижче (для {regionMeta.shortLabel}):
                    </span>
                    <a
                      href={regionMeta.lookupUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 10.5, color: 'var(--ds-accent-icon)', fontWeight: 600 }}
                    >
                      Перевірити ↗
                    </a>
                  </div>
                )}
              </div>
            ) : null}

            {(lookupMethod === 'queue' || !canAutoLookup) && (
              <div className="queue-grid" style={{ marginTop: lookupMethod === 'street' ? 6 : 0 }}>
                {STANDARD_QUEUES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className={`q-pick-btn ${queue === q ? 'active' : ''}`}
                    onClick={() => setQueue(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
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

          <div style={{ display: 'flex', gap: 8, paddingTop: 2 }}>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? 'Визначення черги…' : 'Зберегти адресу'}
            </button>
            {state.config && (
              <button
                type="button"
                className="btn-outline"
                onClick={() => setView('main')}
              >
                Скасувати
              </button>
            )}
          </div>
        </form>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: ADDRESSES LIST
  // ---------------------------------------------------------------------------
  if (view === 'addresses') {
    return (
      <div className={rootClass}>
        <div className="subview-header">
          <button type="button" className="back-btn" onClick={() => setView('settings')}>
            <span>←</span>
            <span>Мої адреси</span>
          </button>
          <span className="queue-chip" style={{ fontSize: 10.5 }}>
            {state.locations.length}
          </span>
        </div>

        <div className="subview-body">
          {state.locations.map((loc) => {
            const isActive = loc.id === state.activeLocationId;
            const subtitle = [
              getRegionMeta(loc.region).shortLabel,
              loc.street ? `${loc.street}${loc.house ? `, ${loc.house}` : ''}` : null,
              `Черга ${loc.queue}`,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={loc.id}
                className="nav-card"
                style={{
                  borderColor: isActive ? 'var(--ds-amber-ink)' : undefined,
                  padding: '8px 10px',
                }}
              >
                <button
                  type="button"
                  onClick={() => handleSwitchLocation(loc.id)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'none',
                    border: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>
                    {isActive ? '● ' : ''}
                    {loc.name}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--text-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {subtitle}
                  </div>
                </button>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Редагувати"
                    onClick={() => openAddressForm(loc)}
                  >
                    ✎
                  </button>
                  {state.locations.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn"
                      title="Видалити"
                      onClick={() => handleDeleteLocation(loc.id)}
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <button type="button" className="btn-dashed" onClick={() => openAddressForm()}>
            <span>+ Додати ще адресу</span>
          </button>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: SETTINGS
  // ---------------------------------------------------------------------------
  if (view === 'settings') {
    const activeLoc = state.locations.find((l) => l.id === state.activeLocationId);
    const activeSummary = `${state.config.label} · ${getRegionMeta(state.config.region).shortLabel} · Черга ${state.config.queue}`;

    return (
      <div className={rootClass}>
        <div className="subview-header">
          <button type="button" className="back-btn" onClick={() => setView('main')}>
            <span>←</span>
            <span>Налаштування</span>
          </button>
        </div>

        <div className="subview-body">
          <button
            type="button"
            className="nav-card"
            onClick={() => (state.locations.length > 1 ? setView('addresses') : openAddressForm(activeLoc))}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Адреса та черга</div>
              <div
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  marginTop: 2,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {activeSummary}
              </div>
            </div>
            <span style={{ color: 'var(--text-muted)' }}>›</span>
          </button>

          {state.locations.length <= 1 && (
            <button type="button" className="btn-dashed" onClick={() => openAddressForm()}>
              <span>+ Додати ще адресу (Дім / Офіс)</span>
            </button>
          )}

          <div className="setting-row">
            <div>
              <div style={{ fontWeight: 600, fontSize: 12.5 }}>Тема оформлення</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Автоматично або вручну</div>
            </div>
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

          <label className="setting-row" style={{ cursor: 'pointer' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 12.5 }}>Монохромний режим</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Мінімалістична ч/б палітра без кольорів
              </div>
            </div>
            <input
              type="checkbox"
              checked={state.monoMode}
              onChange={(e) => handleMono(e.target.checked)}
              style={{ width: 16, height: 16, cursor: 'pointer' }}
            />
          </label>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // VIEW: MAIN POPUP (Mockup-aligned)
  // ---------------------------------------------------------------------------
  const todayKey = formatLocalDateKey(now);
  const isStaleCache = Boolean(state.snapshot && state.snapshot.dateKey !== todayKey);
  const status = state.snapshot && !isStaleCache ? deriveStatus(state.snapshot, now) : null;
  const isEmergency = status?.scheduleType === 'emergency';
  const regionMeta = getRegionMeta(state.config.region);
  const headerPrimary = formatLocationHeaderTitle(state.config);
  const headerSub = state.config.street
    ? [state.config.city, regionMeta.shortLabel]
        .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
        .join(' · ')
    : regionMeta.shortLabel;

  const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const intervals =
    state.snapshot && !isStaleCache ? normalizeIntervals(state.snapshot.outageIntervals) : [];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const activeOrNextInterval =
    intervals.find((iv) => nowMinutes >= iv.startMinute && nowMinutes < iv.endMinute) ??
    intervals.find((iv) => iv.startMinute > nowMinutes) ??
    null;

  const formatLastUpdated = (iso: string): string => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--:--';
    return `${formatShortDate(d)} о ${formatIsoToHHMM(iso)}`;
  };

  return (
    <div className={rootClass}>
      {/* Header */}
      <header className="header">
        <button
          type="button"
          className="loc-trigger"
          onClick={() => {
            setShowBellMenu(false);
            setShowLocationsMenu((v) => !v);
          }}
          title="Перемкнути або змінити адресу"
        >
          <span style={{ color: 'var(--ds-accent-icon)', display: 'inline-flex', flexShrink: 0 }}>
            <BrandTrayMark className="w-4 h-4" />
          </span>
          <span className="loc-meta">
            <span className="loc-name">{headerPrimary}</span>
            <span className="loc-region">{headerSub}</span>
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: 11, flexShrink: 0 }}>▾</span>
        </button>

        <div className="header-actions">
          {(status || isStaleCache) && (
            <span
              className={`regime-pill ${isStaleCache || state.isOffline ? 'offline' : isEmergency ? 'emergency' : ''}`}
              title={
                isStaleCache
                  ? 'Дані застарілі — немає графіка на сьогодні'
                  : state.isOffline
                    ? 'Показано збережений графік (кеш)'
                    : isEmergency
                      ? 'Аварійне відключення — тривають ремонтні роботи'
                      : 'Діють планові графіки відключень'
              }
            >
              {isStaleCache ? 'Застаріло' : state.isOffline ? 'Офлайн' : isEmergency ? 'Аварійне' : 'Планові'}
            </span>
          )}

          <button
            type="button"
            className="icon-btn"
            title="Нагадування перед відключенням"
            aria-label="Сповіщення"
            onClick={() => {
              setShowLocationsMenu(false);
              setShowBellMenu((v) => !v);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {state.notificationsEnabled && state.alertLeadMinutes > 0 && (
              <span className="bell-dot" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={handleRefresh}
            disabled={refreshing}
            title="Оновити графік"
            aria-label="Оновити графік"
          >
            <RefreshIcon className={refreshing ? 'w-3.5 h-3.5 spin' : 'w-3.5 h-3.5'} />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setShowLocationsMenu(false);
              setShowBellMenu(false);
              setView('settings');
            }}
            title="Налаштування"
            aria-label="Налаштування"
          >
            <SettingsIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Location Switcher Popover */}
      {showLocationsMenu && (
        <div className="popover-card loc-dropdown">
          {state.locations.map((loc) => {
            const isActive = loc.id === state.activeLocationId;
            const locTitle = loc.street
              ? `${loc.name} · ${loc.street}${loc.house ? `, ${loc.house}` : ''}`
              : `${loc.name} · ${getRegionMeta(loc.region).shortLabel}`;
            return (
              <button
                key={loc.id}
                type="button"
                className={`loc-item ${isActive ? 'active' : ''}`}
                onClick={() => handleSwitchLocation(loc.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{locTitle}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Черга {loc.queue}</div>
                </div>
                {isActive && <span style={{ color: 'var(--ds-status-on)', fontWeight: 700 }}>✓</span>}
              </button>
            );
          })}
          <div style={{ borderTop: '1px solid var(--border-color)', marginTop: 4, paddingTop: 4 }}>
            <button
              type="button"
              className="loc-item"
              onClick={() => openAddressForm()}
              style={{ color: 'var(--ds-accent-icon)', fontWeight: 600, fontSize: 12 }}
            >
              <span>+ Додати адресу</span>
            </button>
          </div>
        </div>
      )}

      {/* Bell Quick Popover */}
      {showBellMenu && (
        <div className="popover-card bell-popover">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
            <strong>Нагадування перед відкл.</strong>
            <span style={{ color: 'var(--ds-status-on)', fontWeight: 600 }}>
              {state.alertLeadMinutes > 0 ? `За ${state.alertLeadMinutes} хв` : 'Вимк'}
            </span>
          </div>
          <div className="alert-grid">
            {([0, 10, 15, 30] as const).map((mins) => (
              <button
                key={mins}
                type="button"
                className={`alert-opt ${state.alertLeadMinutes === mins ? 'active' : ''}`}
                onClick={() => handleAlerts({ alertLeadMinutes: mins })}
              >
                {mins === 0 ? 'Вимк' : `${mins} хв`}
              </button>
            ))}
          </div>
          <label className="chk-row">
            <span>Алерт про зміну графіка</span>
            <input
              type="checkbox"
              checked={state.alertScheduleChanges}
              onChange={(e) => handleAlerts({ alertScheduleChanges: e.target.checked })}
            />
          </label>
          <label className="chk-row">
            <span>Аварійні відключення</span>
            <input
              type="checkbox"
              checked={state.alertEmergency}
              onChange={(e) => handleAlerts({ alertEmergency: e.target.checked })}
            />
          </label>
        </div>
      )}

      {/* Main Body */}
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

        {isStaleCache ? (
          <div className="hero-row">
            <div style={{ minWidth: 0 }}>
              <div className="status-badge" style={{ color: 'var(--ds-status-offline)' }}>
                <span className="status-dot" style={{ background: 'var(--ds-status-offline)' }} />
                <span>Немає актуальних даних</span>
              </div>
              <div className="next-event-row" style={{ color: 'var(--text-muted)' }}>
                <span>Останнє оновлення:</span>
                <strong className="tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {state.snapshot ? formatLastUpdated(state.snapshot.fetchedAt) : '--:--'}
                </strong>
              </div>
            </div>
          </div>
        ) : !status ? (
          <div style={{ textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', padding: '14px 0' }}>
            {state.lastError || 'Очікування даних…'}
          </div>
        ) : status.state === 'power_on' ? (
          <div className="hero-row">
            <div style={{ minWidth: 0 }}>
              <div className="status-badge" style={{ color: 'var(--ds-status-on)' }}>
                <span className="status-dot" style={{ background: 'var(--ds-status-on-dot)' }} />
                <span>Світло є</span>
              </div>
              {status.minutesRemaining !== null && activeOrNextInterval ? (
                <div className="next-event-row">
                  <span style={{ color: 'var(--text-muted)' }}>Планове відкл.</span>
                  <strong className="tabular-nums">{formatIntervalRange(activeOrNextInterval)}</strong>
                  <span className="duration-pill">
                    {formatDurationLabel(activeOrNextInterval.endMinute - activeOrNextInterval.startMinute)}
                  </span>
                </div>
              ) : (
                <div className="next-event-row" style={{ fontWeight: 500 }}>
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
          <div className="hero-row">
            <div style={{ minWidth: 0 }}>
              <div className="status-badge" style={{ color: 'var(--ds-status-off)' }}>
                <span className="status-dot" style={{ background: 'var(--ds-status-off-dot)' }} />
                <span>Світла немає</span>
              </div>
              <div className="next-event-row">
                <span style={{ color: 'var(--text-muted)' }}>Відновлення о</span>
                <strong className="tabular-nums">{status.targetTimeLabel ?? '--:--'}</strong>
                {activeOrNextInterval && (
                  <span className="duration-pill">
                    {formatDurationLabel(activeOrNextInterval.endMinute - activeOrNextInterval.startMinute)}
                  </span>
                )}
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
            <div className="status-badge" style={{ color: 'var(--ds-status-emergency)', fontSize: 14 }}>
              <span className="status-dot" style={{ background: 'var(--ds-status-emergency-dot)' }} />
              <span>Аварійне відключення</span>
            </div>
            <p style={{ margin: '5px 0 0', lineHeight: 1.35 }}>
              {status.emergency?.reason && /ремонт/i.test(status.emergency.reason)
                ? status.emergency.reason
                : `Тривають ремонтні роботи.${status.emergency?.reason ? ` ${status.emergency.reason}` : ''}`}
            </p>
            <div
              style={{
                marginTop: 5,
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--ds-status-emergency)',
              }}
            >
              {status.emergency?.restoreAt
                ? `Орієнтовний час відновлення: ${status.emergency.restoreAt}`
                : 'Орієнтовний час відновлення уточнюється'}
            </div>
            <a className="emergency-cta" href={regionMeta.lookupUrl} target="_blank" rel="noreferrer">
              Перевірити відключення за адресою ↗
            </a>
            {state.snapshot && (
              <div className="emergency-source">
                За даними {regionMeta.operatorName} · останнє оновлення о{' '}
                {formatIsoToHHMM(state.snapshot.fetchedAt)}
              </div>
            )}
          </div>
        )}

        {/* Day Switcher + 24h Interactive Timeline */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <div className="segmented" role="tablist" aria-label="День графіка">
              <button
                type="button"
                role="tab"
                aria-selected={selectedDay === 'today'}
                className={`seg-btn ${selectedDay === 'today' ? 'active' : ''}`}
                onClick={() => setSelectedDay('today')}
              >
                Сьогодні <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{formatShortDate(now)}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={selectedDay === 'tomorrow'}
                className={`seg-btn ${selectedDay === 'tomorrow' ? 'active' : ''}`}
                onClick={() => setSelectedDay('tomorrow')}
              >
                Завтра <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{formatShortDate(tomorrowDate)}</span>
              </button>
            </div>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              {selectedDay === 'today' ? 'Наведіть на годину' : ''}
            </span>
          </div>

          {selectedDay === 'tomorrow' ? (
            <div
              style={{
                padding: '16px 12px',
                borderRadius: 10,
                border: '1px dashed var(--border-color)',
                textAlign: 'center',
                fontSize: 11.5,
                color: 'var(--text-muted)',
              }}
            >
              Графік на завтра ще не опубліковано оператором
            </div>
          ) : (
            <ExtensionTimeline
              slots={state.snapshot && !isStaleCache ? state.snapshot.hourlySlots : []}
              currentHour={now.getHours()}
              isEmergency={isEmergency}
              isOffline={state.isOffline || isStaleCache}
            />
          )}
        </div>

        {/* Scannable Outage Windows Row */}
        {selectedDay === 'today' && !isEmergency && !isStaleCache && (
          <div className="outage-strip">
            <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Без світла:</span>
            {intervals.length > 0 ? (
              intervals.map((iv, idx) => (
                <span key={idx} className="outage-pill">
                  {formatIntervalRange(iv)}
                </span>
              ))
            ) : (
              <span style={{ color: 'var(--ds-status-on)', fontWeight: 500 }}>
                Відключень не заплановано
              </span>
            )}
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="footer">
        <div className="footer-left">
          {/* The emergency box already states source and update time */}
          {status?.state !== 'emergency' && (
            <>
              <span
                className="sync-dot"
                style={{
                  background: state.isOffline ? 'var(--ds-status-emergency-dot)' : 'var(--ds-status-on-dot)',
                }}
              />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {state.snapshot
                  ? state.isOffline
                    ? `Дані на ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
                    : `Оновлено о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
                  : 'Очікування…'}
              </span>
            </>
          )}
        </div>

        <div className="footer-actions">
          {state.updateAvailable && (
            <a
              href={state.updateAvailable.downloadUrl}
              target="_blank"
              rel="noreferrer"
              className="share-btn"
              style={{
                background: 'var(--ds-dawn-gold)',
                color: 'var(--ds-ink)',
                borderColor: 'transparent',
                fontWeight: 600,
                textDecoration: 'none',
              }}
              title={`Доступна нова версія v${state.updateAvailable.latestVersion}`}
            >
              ⬆ v{state.updateAvailable.latestVersion}
            </a>
          )}
          {state.snapshot && (
            <button
              type="button"
              className="share-btn"
              onClick={handleCopySchedule}
              title="Скопіювати графік на сьогодні"
            >
              <span>{copiedSchedule ? '✓ Скопійовано' : '↗ Поділитись'}</span>
            </button>
          )}
          <span className="queue-chip">
            {state.snapshot?.queueName ?? `Черга ${state.config.queue}`}
          </span>
        </div>
      </footer>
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
