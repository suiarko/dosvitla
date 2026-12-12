import { useEffect, useState } from 'react';
import {
  deriveStatus,
  formatDurationHHMM,
  formatIsoToHHMM,
  formatLocalDateKey,
  formatMinutesAsClock,
  normalizeIntervals,
} from '../../shared/schedule-logic';
import {
  getRegionMeta,
  type AppState,
  type DtekRegion,
  type OutageInterval,
} from '../../shared/types';
import {
  BrandTrayMark,
  MinimizeIcon,
  PinIcon,
  RefreshIcon,
  SettingsIcon,
} from './BrandMark';
import { TimelineBar } from './TimelineBar';

interface WidgetViewProps {
  state: AppState;
  queueNotice?: string | null;
  onDismissQueueNotice?: () => void;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onOpenQueueLookup: () => void;
  onOpenOutagePage: (region: DtekRegion) => void;
  onTogglePin: () => void;
  onMinimize: () => void;
  onInstallUpdate: () => void;
}

function formatDurationBadge(minutes: number): string {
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

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--.--';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}`;
}

export function WidgetView({
  state,
  queueNotice,
  onDismissQueueNotice,
  onOpenSettings,
  onRefresh,
  onOpenQueueLookup,
  onOpenOutagePage,
  onTogglePin,
  onMinimize,
  onInstallUpdate,
}: WidgetViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [copiedSchedule, setCopiedSchedule] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!queueNotice || !onDismissQueueNotice) return;
    const id = setTimeout(() => onDismissQueueNotice(), 7_000);
    return () => clearTimeout(id);
  }, [queueNotice, onDismissQueueNotice]);

  const todayKey = formatLocalDateKey(now);
  const isStaleCache = Boolean(state.snapshot && state.snapshot.dateKey !== todayKey);
  const status = state.snapshot && !isStaleCache ? deriveStatus(state.snapshot, now) : null;

  const addressLabel = state.address
    ? state.address.street
      ? [state.address.street, state.address.house].filter(Boolean).join(', ')
      : state.address.city || state.snapshot?.queueName || 'ДоСвітла'
    : 'Адреса не вказана';

  const regionSubLabel = state.address ? getRegionMeta(state.address.region).shortLabel : '';

  const updatedLabel = state.snapshot
    ? isStaleCache
      ? `Кеш · ${formatShortDate(state.snapshot.fetchedAt)} о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
      : state.isOffline
        ? `Дані на ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
        : status?.state === 'emergency' && state.address
          ? `За даними ${getRegionMeta(state.address.region).operatorName} · о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
          : `Оновлено о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
    : 'Очікування даних…';

  const hasReadyUpdate =
    state.update.status === 'available' || state.update.status === 'downloaded';

  const isEmergencyRegime = status?.scheduleType === 'emergency';
  const isMac = state.dimensions.platform === 'mac';

  const intervals =
    state.snapshot && !isStaleCache ? normalizeIntervals(state.snapshot.outageIntervals) : [];
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const activeOrNextInterval =
    intervals.find((iv) => nowMinutes >= iv.startMinute && nowMinutes < iv.endMinute) ??
    intervals.find((iv) => iv.startMinute > nowMinutes) ??
    null;

  const handleCopySchedule = async () => {
    if (!state.snapshot) return;
    const listText =
      intervals.length > 0
        ? intervals.map(formatIntervalRange).join(', ')
        : 'відключень не заплановано';
    const text = `ДоСвітла (${addressLabel} · ${state.snapshot.queueName ?? ''}): ${listText}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSchedule(true);
      setTimeout(() => setCopiedSchedule(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className={`widget-shell ${state.monoMode ? 'mono-mode' : ''}`}
      data-platform={state.dimensions.platform}
      style={{ borderRadius: `${state.dimensions.cornerRadius}px` }}
    >
      {/* Top accent strip on Windows; macOS uses soft native glass ambient glow */}
      {!isMac && <div className="ds-accent-strip shrink-0" aria-hidden="true" />}

      {/* Compact Draggable Top Bar */}
      <header
        className={`drag-region px-4 flex items-center justify-between shrink-0 gap-1.5 ${
          isMac ? 'h-[30px] pt-1' : 'h-[26px] border-b'
        }`}
        style={!isMac ? { borderColor: 'var(--border-color)' } : undefined}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="inline-flex shrink-0"
            style={{ color: 'var(--ds-accent-icon)' }}
          >
            <BrandTrayMark className="w-3.5 h-3.5" />
          </span>
          <span
            className="text-[11px] font-semibold tracking-[-0.01em] truncate"
            title={regionSubLabel ? `${addressLabel} · ${regionSubLabel}` : addressLabel}
          >
            {addressLabel}
          </span>
        </div>

        <div className="no-drag flex items-center gap-1 shrink-0">
          {(status || isStaleCache) && (
            <span
              title={
                isStaleCache
                  ? 'Дані застарілі — немає графіка на сьогодні'
                  : state.isOffline
                    ? 'Показано збережений графік (кеш)'
                    : isEmergencyRegime
                      ? 'Аварійне відключення — тривають ремонтні роботи, планові графіки тимчасово не діють'
                      : 'Діють планові графіки відключень'
              }
              className="px-1.5 h-[18px] inline-flex items-center rounded-full text-[9px] font-semibold tracking-tight border"
              style={
                isStaleCache || state.isOffline
                  ? {
                      backgroundColor: 'var(--ds-status-offline-bg)',
                      borderColor: 'var(--border-color)',
                      color: 'var(--ds-status-offline)',
                    }
                  : isEmergencyRegime
                    ? {
                        backgroundColor: 'var(--ds-status-emergency-bg)',
                        borderColor: 'var(--ds-status-emergency-border)',
                        color: 'var(--ds-status-emergency)',
                      }
                    : {
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--ds-status-on)',
                      }
              }
            >
              {isStaleCache ? 'Застаріло' : state.isOffline ? 'Офлайн' : isEmergencyRegime ? 'Аварійне' : 'Планові'}
            </span>
          )}

          <div className="mac-hover-controls flex items-center gap-0.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={state.isRefreshing}
              title="Оновити зараз"
              aria-label="Оновити зараз"
              className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-full cursor-pointer disabled:opacity-50"
            >
              <RefreshIcon className={state.isRefreshing ? 'w-3 h-3 animate-spin' : 'w-3 h-3'} />
            </button>

            <button
              type="button"
              onClick={onTogglePin}
              title={state.alwaysOnTop ? 'Закріплено поверх усіх вікон' : 'Закріпити поверх усіх вікон'}
              aria-label="Поверх усіх вікон"
              aria-pressed={state.alwaysOnTop}
              className={`w-5 h-5 flex items-center justify-center rounded-full cursor-pointer ${
                state.alwaysOnTop ? 'ds-btn-primary' : 'ds-icon-btn'
              }`}
            >
              <PinIcon className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              title="Налаштування, тема, магніт і оновлення"
              aria-label="Налаштування, тема, магніт і оновлення"
              className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-full cursor-pointer"
            >
              <SettingsIcon className="w-3 h-3" />
            </button>

            <button
              type="button"
              onClick={onMinimize}
              title="Згорнути в трей"
              aria-label="Згорнути в трей"
              className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-full cursor-pointer"
            >
              <MinimizeIcon className="w-3 h-3" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 pt-1 pb-2 flex flex-col justify-between min-h-0">
        {queueNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-1 px-2 py-0.5 rounded-[6px] border flex items-center justify-between gap-2 text-[9.5px] font-semibold"
            style={{
              backgroundColor: 'var(--ds-status-emergency-bg)',
              borderColor: 'var(--ds-status-emergency-border)',
              color: 'var(--ds-status-emergency)',
            }}
          >
            <span className="truncate">✓ {queueNotice}</span>
            {onDismissQueueNotice && (
              <button
                type="button"
                onClick={onDismissQueueNotice}
                aria-label="Сховати повідомлення"
                className="opacity-70 hover:opacity-100 cursor-pointer leading-none"
              >
                ×
              </button>
            )}
          </div>
        )}

        {/* Core Screen States */}
        <section className="flex-1 flex flex-col justify-center min-h-0">
          {state.needsQueueDiscovery && !status && !isStaleCache ? (
            <div className="flex flex-col items-center justify-center text-center gap-1.5">
              <p className="text-[10.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                Підтвердіть адресу на сайті ДТЕК, щоб черга визначилась автоматично
              </p>
              <button
                type="button"
                onClick={onOpenQueueLookup}
                className="ds-btn-primary h-6 px-3 rounded-[6px] text-[10.5px] cursor-pointer"
              >
                Визначити чергу через ДТЕК
              </button>
            </div>
          ) : isStaleCache ? (
            <div className="flex flex-col justify-center">
              <div
                className="flex items-center gap-1.5 text-[11.5px] font-semibold"
                style={{ color: 'var(--ds-status-offline)' }}
              >
                <span
                  className="w-[7px] h-[7px] rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--ds-status-offline)' }}
                  aria-hidden="true"
                />
                <span>Немає актуальних даних</span>
              </div>
              <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                Останнє оновлення:{' '}
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {state.snapshot
                    ? `${formatShortDate(state.snapshot.fetchedAt)} о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
                    : '--:--'}
                </span>
              </div>
            </div>
          ) : !status ? (
            <div className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {state.isRefreshing
                ? 'Визначення черги та завантаження графіка…'
                : state.lastError || 'Немає збережених даних. Спробуйте оновити.'}
            </div>
          ) : status.state === 'power_on' ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="flex items-center gap-1.5 text-[11.5px] font-semibold"
                  style={{ color: 'var(--ds-status-on)' }}
                >
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--ds-status-on-dot)' }}
                    aria-hidden="true"
                  />
                  <span>Світло є</span>
                </div>
                {status.minutesRemaining !== null && activeOrNextInterval ? (
                  <div className="text-[10.5px] mt-0.5 flex items-center gap-1 flex-wrap" style={{ color: 'var(--text-muted)' }}>
                    <span>Планове</span>
                    <span
                      className="font-semibold tabular-nums"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {formatIntervalRange(activeOrNextInterval)}
                    </span>
                    <span
                      className="px-1 py-[0.5px] rounded text-[9px] font-semibold tabular-nums border"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {formatDurationBadge(activeOrNextInterval.endMinute - activeOrNextInterval.startMinute)}
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[11.5px] font-medium leading-snug">
                    До кінця доби без відключень
                  </div>
                )}
              </div>

              {status.minutesRemaining !== null && (
                <div className="text-right shrink-0">
                  <div className="text-[9.5px] leading-none" style={{ color: 'var(--text-muted)' }}>
                    через
                  </div>
                  <div className="text-[28px] font-bold leading-none tabular-nums tracking-[-0.03em] mt-0.5">
                    {formatDurationHHMM(status.minutesRemaining)}
                  </div>
                </div>
              )}
            </div>
          ) : status.state === 'power_off' ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="flex items-center gap-1.5 text-[11.5px] font-semibold"
                  style={{ color: 'var(--ds-status-off)' }}
                >
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--ds-status-off-dot)' }}
                    aria-hidden="true"
                  />
                  <span>Світла немає · Планове</span>
                </div>
                <div className="text-[10.5px] mt-0.5 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                  <span>Відновлення о</span>
                  <span
                    className="font-semibold tabular-nums"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {status.targetTimeLabel ?? '--:--'}
                  </span>
                  {activeOrNextInterval && (
                    <span
                      className="px-1 py-[0.5px] rounded text-[9px] font-semibold tabular-nums border"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        borderColor: 'var(--border-color)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {formatDurationBadge(activeOrNextInterval.endMinute - activeOrNextInterval.startMinute)}
                    </span>
                  )}
                </div>
              </div>

              {status.minutesRemaining !== null && (
                <div className="text-right shrink-0">
                  <div className="text-[9.5px] leading-none" style={{ color: 'var(--text-muted)' }}>
                    до світла
                  </div>
                  <div
                    className="text-[28px] font-bold leading-none tabular-nums tracking-[-0.03em] mt-0.5"
                    style={{ color: 'var(--ds-status-off)' }}
                  >
                    {formatDurationHHMM(status.minutesRemaining)}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              className="rounded-[10px] border px-2.5 py-1.5"
              style={{
                borderColor: 'var(--ds-status-emergency-border)',
                backgroundColor: 'var(--ds-status-emergency-bg)',
              }}
            >
              <div
                className="flex items-center justify-between gap-1 text-[10.5px] font-semibold"
                style={{ color: 'var(--ds-status-emergency)' }}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--ds-status-emergency-dot)' }}
                    aria-hidden="true"
                  />
                  Аварійне відключення
                </span>
              </div>
              <p
                className="mt-0.5 text-[10px] leading-snug line-clamp-1"
                title={status.emergency?.reason}
              >
                {status.emergency?.reason && /ремонт/i.test(status.emergency.reason)
                  ? status.emergency.reason
                  : `Тривають ремонтні роботи.${status.emergency?.reason ? ` ${status.emergency.reason}` : ''}`}
              </p>
              <div
                className="mt-0.5 text-[10px] font-semibold tabular-nums"
                style={{ color: 'var(--ds-status-emergency)' }}
              >
                {status.emergency?.restoreAt
                  ? `Орієнтовний час відновлення: ${status.emergency.restoreAt}`
                  : 'Орієнтовний час відновлення уточнюється'}
              </div>
              {state.address && (
                <button
                  type="button"
                  onClick={() => onOpenOutagePage(state.address!.region)}
                  className="no-drag mt-1 w-full h-[18px] rounded-[6px] border text-[10px] font-semibold cursor-pointer"
                  style={{
                    borderColor: 'var(--ds-status-emergency-border)',
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ds-status-emergency)',
                  }}
                >
                  Перевірити відключення за адресою ↗
                </button>
              )}
            </div>
          )}
        </section>

        {/* 24-Hour Interactive Timeline Strip */}
        <section className="mt-0.5">
          <TimelineBar
            slots={state.snapshot && !isStaleCache ? state.snapshot.hourlySlots : []}
            currentHour={now.getHours()}
            isEmergency={isEmergencyRegime}
            isOffline={state.isOffline || isStaleCache}
          />
        </section>

        {/* Compact Footer */}
        <footer
          className="mt-1 flex items-center justify-between gap-2 text-[9.5px] leading-none"
          style={{ color: 'var(--text-muted)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-[5px] h-[5px] rounded-full shrink-0"
              style={{
                backgroundColor:
                  isStaleCache || state.isOffline
                    ? 'var(--ds-status-emergency-dot)'
                    : 'var(--ds-status-on-dot)',
              }}
              aria-hidden="true"
            />
            <span className="tabular-nums truncate">{updatedLabel}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {state.needsQueueDiscovery && status && (
              <button
                type="button"
                onClick={onOpenQueueLookup}
                className="ds-btn-primary px-1.5 py-[1px] rounded-[4px] text-[9px] cursor-pointer"
              >
                Уточнити чергу
              </button>
            )}
            {hasReadyUpdate && (
              <button
                type="button"
                onClick={onInstallUpdate}
                title={
                  state.update.status === 'downloaded'
                    ? 'Натисніть, щоб перезапустити й встановити оновлення'
                    : 'Натисніть, щоб завантажити нову версію'
                }
                className="ds-btn-primary px-1.5 py-[1px] rounded-[4px] text-[9px] cursor-pointer"
              >
                ⬆ v{state.update.availableVersion}
              </button>
            )}
            {state.snapshot && !isStaleCache && (
              <button
                type="button"
                onClick={handleCopySchedule}
                title="Скопіювати графік на сьогодні"
                className="ds-subtle-pill px-1.5 py-[2px] rounded-[4px] text-[9px] font-medium cursor-pointer"
              >
                {copiedSchedule ? '✓' : '↗'}
              </button>
            )}
            <span
              className="px-1.5 py-[2px] rounded-[4px] font-semibold tabular-nums truncate"
              style={
                state.snapshot?.queueName
                  ? {
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--text-primary)',
                    }
                  : undefined
              }
              title={state.snapshot?.queueName ? `Автоматично визначена ${state.snapshot.queueName}` : undefined}
            >
              {state.snapshot?.queueName ?? 'ДоСвітла'}
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
}
