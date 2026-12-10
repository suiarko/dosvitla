import { useEffect, useState } from 'react';
import {
  deriveStatus,
  formatDurationHHMM,
  formatIsoToHHMM,
} from '../../shared/schedule-logic';
import type { AppState, MockScenario, ProviderMode } from '../../shared/types';
import { TimelineBar } from './TimelineBar';

interface WidgetViewProps {
  state: AppState;
  onOpenSettings: () => void;
  onRefresh: () => void;
  onTogglePin: () => void;
  onMinimize: () => void;
  onChangeMode: (mode: ProviderMode) => void;
  onPickMockScenario: (scenario: MockScenario) => void;
  onInstallUpdate: () => void;
}

export function WidgetView({
  state,
  onOpenSettings,
  onRefresh,
  onTogglePin,
  onMinimize,
  onChangeMode,
  onPickMockScenario,
  onInstallUpdate,
}: WidgetViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [showDevPanel, setShowDevPanel] = useState(state.providerMode === 'mock');

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  // Keep native OS widget height exact (364x170 macOS / 360x180 Windows) when Dev panel is closed
  useEffect(() => {
    void window.dtekApi.setDevExpanded(showDevPanel);
  }, [showDevPanel]);

  const status = state.snapshot ? deriveStatus(state.snapshot, now) : null;
  const addressLabel = state.address
    ? `${state.address.street}, ${state.address.house}`
    : 'Адреса не вказана';

  const statusDotClass =
    status?.state === 'power_on'
      ? 'bg-emerald-500'
      : status?.state === 'power_off'
        ? 'bg-rose-500'
        : status?.state === 'emergency'
          ? 'bg-amber-500'
          : 'bg-zinc-400';

  const updatedLabel = state.snapshot
    ? `Оновлено о ${formatIsoToHHMM(state.snapshot.fetchedAt)}`
    : 'Очікування даних…';

  const hasReadyUpdate =
    state.update.status === 'available' || state.update.status === 'downloaded';

  return (
    <div
      className="widget-shell"
      style={{ borderRadius: `${state.dimensions.cornerRadius}px` }}
    >
      {/* Signature DoSvitla / DTEK Gold Top Strip */}
      <div className="dtek-accent-strip shrink-0" aria-hidden="true" />

      {/* Compact Draggable Top Bar */}
      <header
        className="drag-region h-[25px] px-3.5 flex items-center justify-between border-b shrink-0 gap-1"
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`} aria-hidden="true" />
          <span className="text-[11px] font-semibold truncate" title={addressLabel}>
            {addressLabel}
          </span>
        </div>

        <div className="no-drag flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowDevPanel((prev) => !prev)}
            title="Показати / сховати Dev-панель (Mock / ДТЕК)"
            className="px-1.5 h-[18px] rounded text-[9px] font-bold tracking-wide cursor-pointer"
            style={
              state.providerMode === 'mock'
                ? { backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#d97706' }
                : { backgroundColor: 'var(--dtek-yellow)', color: 'var(--dtek-ink)' }
            }
          >
            {state.providerMode === 'mock' ? 'MOCK' : 'ДТЕК'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={state.isRefreshing}
            title="Оновити зараз"
            aria-label="Оновити зараз"
            className="w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 text-[12px] cursor-pointer disabled:opacity-50"
            style={{ color: 'var(--text-muted)' }}
          >
            <span className={state.isRefreshing ? 'inline-block animate-spin' : ''}>↻</span>
          </button>

          <button
            type="button"
            onClick={onTogglePin}
            title={state.alwaysOnTop ? 'Закріплено поверх усіх вікон' : 'Закріпити поверх усіх вікон'}
            aria-label="Поверх усіх вікон"
            aria-pressed={state.alwaysOnTop}
            className="w-5 h-5 flex items-center justify-center rounded cursor-pointer hover:bg-black/10 dark:hover:bg-white/10"
            style={
              state.alwaysOnTop
                ? { backgroundColor: 'var(--dtek-yellow)', color: 'var(--dtek-ink)' }
                : { color: 'var(--text-muted)' }
            }
          >
            <svg viewBox="0 0 16 16" className="w-3 h-3 fill-current" aria-hidden="true">
              <path d="M9.828 1.172a1 1 0 0 1 1.414 0l3.586 3.586a1 1 0 0 1-.707 1.707h-1.293l-2.5 2.5.414 2.485a1 1 0 0 1-1.693.864L6.8 10.064l-3.657 3.657a.75.75 0 1 1-1.06-1.06L5.74 9.004 3.49 6.755a1 1 0 0 1 .864-1.693l2.485.414 2.5-2.5V1.88a1 1 0 0 1 .489-.708z" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title="Налаштування, тема, магніт і оновлення"
            aria-label="Налаштування, тема, магніт і оновлення"
            className="w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <svg viewBox="0 0 16 16" className="w-3 h-3 fill-current" aria-hidden="true">
              <path d="M6.5 1.5h3l.4 1.7c.4.15.77.36 1.1.62l1.65-.55 1.5 2.6-1.3 1.15c.05.32.08.65.08.98s-.03.66-.08.98l1.3 1.15-1.5 2.6-1.65-.55c-.33.26-.7.47-1.1.62l-.4 1.7h-3l-.4-1.7a4.9 4.9 0 0 1-1.1-.62l-1.65.55-1.5-2.6 1.3-1.15A5.3 5.3 0 0 1 3.07 8c0-.33.03-.66.08-.98L1.85 5.87l1.5-2.6 1.65.55c.33-.26.7-.47 1.1-.62l.4-1.7zM8 10.25A2.25 2.25 0 1 0 8 5.75a2.25 2.25 0 0 0 0 4.5z" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onMinimize}
            title="Згорнути в трей"
            aria-label="Згорнути в трей"
            className="w-5 h-5 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10 text-xs cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            –
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-3.5 pt-1.5 pb-2 flex flex-col justify-between min-h-0">
        {/* 3 Core Screen States */}
        <section className="flex-1 flex flex-col justify-center min-h-0">
          {!status ? (
            <div className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {state.isRefreshing
                ? 'Завантаження графіка ДТЕК…'
                : state.lastError || 'Немає збережених даних. Спробуйте оновити.'}
            </div>
          ) : status.state === 'power_on' ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span>Світло є</span>
                </div>
                {status.minutesRemaining !== null ? (
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Вимкнення о{' '}
                    <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {status.targetTimeLabel}
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[12px] font-semibold leading-snug">
                    До кінця доби без відключень
                  </div>
                )}
              </div>

              {status.minutesRemaining !== null && (
                <div className="text-right shrink-0">
                  <div className="text-[9.5px] leading-none" style={{ color: 'var(--text-muted)' }}>
                    через
                  </div>
                  <div className="text-[28px] font-bold leading-none tabular-nums tracking-tight mt-0.5">
                    {formatDurationHHMM(status.minutesRemaining)}
                  </div>
                </div>
              )}
            </div>
          ) : status.state === 'power_off' ? (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />
                  <span>Світла немає</span>
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Ввімкнення о{' '}
                  <span className="font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                    {status.targetTimeLabel ?? '--:--'}
                  </span>
                </div>
              </div>

              {status.minutesRemaining !== null && (
                <div className="text-right shrink-0">
                  <div className="text-[9.5px] leading-none" style={{ color: 'var(--text-muted)' }}>
                    до світла
                  </div>
                  <div className="text-[28px] font-bold leading-none tabular-nums tracking-tight text-rose-600 dark:text-rose-400 mt-0.5">
                    {formatDurationHHMM(status.minutesRemaining)}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div
              className="rounded-xl border px-2.5 py-1.5"
              style={{
                borderColor: 'rgba(245, 197, 66, 0.55)',
                backgroundColor: 'rgba(245, 197, 66, 0.14)',
              }}
            >
              <div className="flex items-center justify-between gap-1 text-[10.5px] font-bold text-amber-800 dark:text-[#f5c542]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                  Аварія / Графіки не діють
                </span>
                {status.emergency?.restoreAt && (
                  <span className="tabular-nums text-[10px]">до {status.emergency.restoreAt}</span>
                )}
              </div>
              <p className="mt-0.5 text-[10.5px] leading-tight line-clamp-2">
                {status.emergency?.reason ?? 'Аварійні або екстрені відключення ДТЕК'}
              </p>
            </div>
          )}
        </section>

        {/* 24-Hour Timeline Strip */}
        <section className="mt-1">
          <TimelineBar
            slots={state.snapshot?.hourlySlots ?? []}
            currentHour={now.getHours()}
            isEmergency={status?.state === 'emergency'}
          />
        </section>

        {/* Dev / Mock Testing Bar (expands window height cleanly when toggled on) */}
        {showDevPanel && (
          <section
            className="mt-1.5 pt-1 border-t flex items-center justify-between gap-1"
            style={{ borderColor: 'var(--border-color)' }}
            aria-label="Dev-панель тестування"
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onPickMockScenario('power_on')}
                title="Стан: Світло є"
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'power_on'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                }`}
              >
                Світло є
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('outage_in_10m')}
                title="Вимкнення через 10 хв (миттєвий тест Push)"
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'outage_in_10m'
                    ? 'dtek-btn-primary'
                    : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                }`}
              >
                Через 10 хв
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('emergency')}
                title="Аварійне відключення (миттєвий тест Push)"
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'emergency'
                    ? 'bg-amber-600 text-white'
                    : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                }`}
              >
                Аварія
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('power_off')}
                title="Стан: Світла немає"
                aria-label="Стан: Світла немає"
                className={`px-1.5 py-0.5 rounded flex items-center justify-center cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'power_off'
                    ? 'bg-rose-600 text-white'
                    : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    state.providerMode === 'mock' && state.mockScenario === 'power_off'
                      ? 'bg-white'
                      : 'bg-rose-500'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onChangeMode(state.providerMode === 'mock' ? 'dtek' : 'mock')}
              title="Перемкнути джерело даних між Mock та реальним ДТЕК"
              className="px-1.5 py-0.5 rounded text-[9px] font-semibold border cursor-pointer"
              style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            >
              {state.providerMode === 'mock' ? '→ ДТЕК' : '→ Mock'}
            </button>
          </section>
        )}

        {/* Compact Footer */}
        <footer
          className="mt-1 flex items-center justify-between gap-2 text-[9.5px] leading-none"
          style={{ color: 'var(--text-muted)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="tabular-nums truncate">{updatedLabel}</span>
            {state.isOffline && (
              <span
                title={state.lastError ?? 'Немає зв’язку з ДТЕК — показано кеш'}
                className="px-1 py-[1px] rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold shrink-0"
              >
                Офлайн
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {hasReadyUpdate && (
              <button
                type="button"
                onClick={onInstallUpdate}
                title={
                  state.update.status === 'downloaded'
                    ? 'Натисніть, щоб перезапустити й встановити оновлення'
                    : 'Натисніть, щоб завантажити нову версію'
                }
                className="dtek-btn-primary px-1.5 py-[1px] rounded text-[9px] cursor-pointer"
              >
                ⬆ v{state.update.availableVersion}
              </button>
            )}
            <span className="truncate">
              {state.snapshot?.queueName ?? (state.providerMode === 'mock' ? 'Mock' : 'ДТЕК')}
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
}
