import { useEffect, useState } from 'react';
import {
  deriveStatus,
  formatDurationHHMM,
  formatIsoToHHMM,
} from '../../shared/schedule-logic';
import type { AppState, MockScenario, ProviderMode } from '../../shared/types';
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
      {/* Signature 2.5px ДоСвітла Dawn Horizon Strip */}
      <div className="ds-accent-strip shrink-0" aria-hidden="true" />

      {/* Compact Draggable Top Bar */}
      <header
        className="drag-region h-[26px] px-3.5 flex items-center justify-between border-b shrink-0 gap-1.5"
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="inline-flex shrink-0"
            style={{ color: 'var(--ds-accent-icon)' }}
          >
            <BrandTrayMark className="w-3.5 h-3.5" />
          </span>
          <span className="text-[11px] font-semibold tracking-[-0.01em] truncate" title={addressLabel}>
            {addressLabel}
          </span>
        </div>

        <div className="no-drag flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowDevPanel((prev) => !prev)}
            title="Показати / сховати Dev-панель (Mock / ДТЕК)"
            className="px-1.5 h-[18px] rounded-[5px] text-[9px] font-semibold tracking-wide cursor-pointer border"
            style={
              state.providerMode === 'mock'
                ? {
                    backgroundColor: 'var(--ds-status-emergency-bg)',
                    borderColor: 'var(--ds-status-emergency-border)',
                    color: 'var(--ds-status-emergency)',
                  }
                : {
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-muted)',
                  }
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
            className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-[5px] cursor-pointer disabled:opacity-50"
          >
            <RefreshIcon className={state.isRefreshing ? 'w-3 h-3 animate-spin' : 'w-3 h-3'} />
          </button>

          <button
            type="button"
            onClick={onTogglePin}
            title={state.alwaysOnTop ? 'Закріплено поверх усіх вікон' : 'Закріпити поверх усіх вікон'}
            aria-label="Поверх усіх вікон"
            aria-pressed={state.alwaysOnTop}
            className={`w-5 h-5 flex items-center justify-center rounded-[5px] cursor-pointer ${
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
            className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-[5px] cursor-pointer"
          >
            <SettingsIcon className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={onMinimize}
            title="Згорнути в трей"
            aria-label="Згорнути в трей"
            className="ds-icon-btn w-5 h-5 flex items-center justify-center rounded-[5px] cursor-pointer"
          >
            <MinimizeIcon className="w-3 h-3" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-3.5 pt-1.5 pb-2 flex flex-col justify-between min-h-0">
        {/* Core Screen States */}
        <section className="flex-1 flex flex-col justify-center min-h-0">
          {!status ? (
            <div className="text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {state.isRefreshing
                ? 'Оновлення графіка…'
                : state.lastError || 'Немає збережених даних. Спробуйте оновити.'}
            </div>
          ) : status.state === 'power_on' ? (
            <div className="flex items-center justify-between gap-3">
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
                {status.minutesRemaining !== null ? (
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    Вимкнення о{' '}
                    <span
                      className="font-semibold tabular-nums"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {status.targetTimeLabel}
                    </span>
                  </div>
                ) : (
                  <div className="mt-0.5 text-[12px] font-medium leading-snug">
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
            <div className="flex items-center justify-between gap-3">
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
                  <span>Світла немає</span>
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  Орієнтовно о{' '}
                  <span
                    className="font-semibold tabular-nums"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {status.targetTimeLabel ?? '--:--'}
                  </span>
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
                  Екстрені відключення
                </span>
                {status.emergency?.restoreAt && (
                  <span className="tabular-nums text-[10px]">
                    орієнтовно до {status.emergency.restoreAt}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10.5px] leading-tight line-clamp-2">
                {status.emergency?.reason ?? 'Графіки тимчасово не діють'}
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
            isOffline={state.isOffline}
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
                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'power_on'
                    ? 'text-white'
                    : 'ds-subtle-pill'
                }`}
                style={
                  state.providerMode === 'mock' && state.mockScenario === 'power_on'
                    ? { backgroundColor: 'var(--ds-status-on-dot)' }
                    : undefined
                }
              >
                Світло є
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('outage_in_10m')}
                title="Вимкнення через 10 хв (миттєвий тест Push)"
                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'outage_in_10m'
                    ? 'ds-btn-primary'
                    : 'ds-subtle-pill'
                }`}
              >
                Через 10 хв
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('emergency')}
                title="Аварійне відключення (миттєвий тест Push)"
                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-medium cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'emergency'
                    ? 'ds-btn-primary'
                    : 'ds-subtle-pill'
                }`}
              >
                Аварія
              </button>

              <button
                type="button"
                onClick={() => onPickMockScenario('power_off')}
                title="Стан: Світла немає"
                aria-label="Стан: Світла немає"
                className={`px-1.5 py-0.5 rounded-[5px] flex items-center justify-center cursor-pointer ${
                  state.providerMode === 'mock' && state.mockScenario === 'power_off'
                    ? ''
                    : 'ds-subtle-pill'
                }`}
                style={
                  state.providerMode === 'mock' && state.mockScenario === 'power_off'
                    ? { backgroundColor: 'var(--ds-status-off-dot)' }
                    : undefined
                }
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor:
                      state.providerMode === 'mock' && state.mockScenario === 'power_off'
                        ? '#ffffff'
                        : 'var(--ds-status-off-dot)',
                  }}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onChangeMode(state.providerMode === 'mock' ? 'dtek' : 'mock')}
              title="Перемкнути джерело даних між Mock та реальним ДТЕК"
              className="px-1.5 py-0.5 rounded-[5px] text-[9px] font-semibold border cursor-pointer"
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
                title={state.lastError ?? 'Офлайн · показано збережений графік'}
                className="px-1.5 py-[1px] rounded-[4px] font-medium shrink-0"
                style={{
                  backgroundColor: 'var(--ds-status-offline-bg)',
                  color: 'var(--ds-status-offline)',
                }}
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
                className="ds-btn-primary px-1.5 py-[1px] rounded-[4px] text-[9px] cursor-pointer"
              >
                ⬆ v{state.update.availableVersion}
              </button>
            )}
            <span className="truncate">
              {state.snapshot?.queueName ?? (state.providerMode === 'mock' ? 'Mock' : 'ДоСвітла')}
            </span>
          </div>
        </footer>
      </main>
    </div>
  );
}
