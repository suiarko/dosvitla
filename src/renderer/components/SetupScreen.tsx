import { useId, useState, type FormEvent } from 'react';
import {
  DTEK_REGIONS,
  getRegionMeta,
  STANDARD_QUEUES,
  type AddressConfig,
  type DtekRegion,
  type ThemeMode,
  type UpdateMode,
  type UpdateState,
} from '../../shared/types';
import { BrandAppIcon, MinimizeIcon } from './BrandMark';

interface SetupScreenProps {
  initialAddress: AddressConfig | null;
  updateState: UpdateState;
  themeMode: ThemeMode;
  snapEnabled: boolean;
  platform: 'mac' | 'win';
  cornerRadius: number;
  canCancel: boolean;
  isSaving: boolean;
  onSave: (address: AddressConfig) => Promise<void>;
  onCancel?: () => void;
  onOpenQueueLookup: (region?: DtekRegion) => void;
  onMinimize: () => void;
  onSetThemeMode: (mode: ThemeMode) => void;
  onToggleSnap: () => void;
  onSetUpdateMode: (mode: UpdateMode) => void;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'system', label: 'Авто' },
  { id: 'light', label: 'Світла' },
  { id: 'dark', label: 'Темна' },
];

export function SetupScreen({
  initialAddress,
  updateState,
  themeMode,
  snapEnabled,
  platform,
  cornerRadius,
  canCancel,
  isSaving,
  onSave,
  onCancel,
  onOpenQueueLookup,
  onMinimize,
  onSetThemeMode,
  onToggleSnap,
  onSetUpdateMode,
  onCheckForUpdates,
  onInstallUpdate,
}: SetupScreenProps) {
  const [region, setRegion] = useState<DtekRegion>(initialAddress?.region ?? 'kyiv');
  const [city, setCity] = useState(initialAddress?.city ?? 'м. Київ');
  const [street, setStreet] = useState(initialAddress?.street ?? '');
  const [house, setHouse] = useState(initialAddress?.house ?? '');
  const [queue, setQueue] = useState(initialAddress?.queue ?? '1.1');
  const [errorText, setErrorText] = useState<string | null>(null);

  const regionId = useId();
  const cityId = useId();
  const streetId = useId();
  const houseId = useId();
  const queueId = useId();
  const errorId = useId();

  const regionMeta = getRegionMeta(region);
  const isQueueMode = regionMeta.inputMode === 'queue';

  const handleRegionChange = (nextRegion: DtekRegion) => {
    const prevMeta = getRegionMeta(region);
    const nextMeta = getRegionMeta(nextRegion);
    setRegion(nextRegion);
    setErrorText(null);

    const trimmedCity = city.trim();
    if (!trimmedCity || trimmedCity === prevMeta.defaultCity) {
      setCity(nextMeta.defaultCity);
    }
    if (nextMeta.inputMode === 'queue' && !queue) {
      setQueue('1.1');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedCity = city.trim();
    const trimmedStreet = street.trim();
    const trimmedHouse = house.trim();

    if (isQueueMode) {
      if (!queue) {
        setErrorText('Оберіть вашу чергу (1.1–6.2).');
        return;
      }
      setErrorText(null);
      await onSave({
        region,
        city: trimmedCity || regionMeta.defaultCity,
        street: '',
        house: '',
        queue,
      });
      return;
    }

    if (!trimmedCity || !trimmedStreet || !trimmedHouse) {
      setErrorText('Заповніть місто, вулицю та будинок.');
      return;
    }

    setErrorText(null);
    await onSave({
      region,
      city: trimmedCity,
      street: trimmedStreet,
      house: trimmedHouse,
    });
  };

  const canInstallUpdate =
    updateState.status === 'available' || updateState.status === 'downloaded';

  const updateButtonLabel =
    updateState.status === 'checking'
      ? 'Перевірка…'
      : updateState.status === 'downloading'
        ? `${updateState.downloadPercent ?? 0}%`
        : updateState.status === 'downloaded'
          ? `Оновити v${updateState.availableVersion}`
          : updateState.status === 'available'
            ? `v${updateState.availableVersion}`
            : updateState.status === 'up_to_date'
              ? 'Актуально ✓'
              : 'Перевірити';

  const isMac = platform === 'mac';

  return (
    <div
      className="widget-shell"
      data-platform={platform}
      style={{ borderRadius: `${cornerRadius}px` }}
    >
      {!isMac && <div className="ds-accent-strip shrink-0" aria-hidden="true" />}

      {/* Draggable header */}
      <header
        className={`drag-region px-4 flex items-center justify-between shrink-0 ${
          isMac ? 'h-[26px] pt-1' : 'h-[24px] border-b'
        }`}
        style={!isMac ? { borderColor: 'var(--border-color)' } : undefined}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[-0.02em]">
          <BrandAppIcon className="w-3.5 h-3.5 shrink-0" />
          <span>{canCancel ? 'ДоСвітла · Налаштування' : 'ДоСвітла'}</span>
        </div>

        <div className="no-drag flex items-center gap-1">
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              title="Назад до віджета"
              className="ds-icon-btn px-1.5 py-0.5 text-[10px] rounded-[5px] cursor-pointer"
            >
              Назад
            </button>
          )}
          <button
            type="button"
            onClick={onMinimize}
            title="Згорнути в трей"
            aria-label="Згорнути в трей"
            className="ds-icon-btn w-4 h-4 flex items-center justify-center rounded-[5px] cursor-pointer"
          >
            <MinimizeIcon className="w-3 h-3" />
          </button>
        </div>
      </header>

      {/* Compact 2-column form — supports address auto-lookup (DTEK/YASNO) & queue mode (Lviv/IF) */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex-1 px-4 py-1.5 pb-2 flex flex-col justify-between gap-1 min-h-0"
      >
        {/* Row 1: Region + City (or Queue for queue-based oblenergos) */}
        <div className={isQueueMode ? 'grid grid-cols-[1fr_92px] gap-1.5' : 'grid grid-cols-[1fr_1fr] gap-1.5'}>
          <div>
            <label htmlFor={regionId} className="sr-only">
              Регіон
            </label>
            <select
              id={regionId}
              value={region}
              onChange={(e) => handleRegionChange(e.target.value as DtekRegion)}
              className="widget-input w-full h-[24px] px-1.5 rounded-[6px] text-[10.5px]"
            >
              {DTEK_REGIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          {isQueueMode ? (
            <div>
              <label htmlFor={queueId} className="sr-only">
                Черга
              </label>
              <select
                id={queueId}
                value={queue}
                onChange={(e) => setQueue(e.target.value)}
                className="widget-input w-full h-[24px] px-1.5 rounded-[6px] text-[10.5px] tabular-nums"
              >
                {STANDARD_QUEUES.map((q) => (
                  <option key={q} value={q}>
                    Черга {q}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor={cityId} className="sr-only">
                Населений пункт
              </label>
              <input
                id={cityId}
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={regionMeta.cityPlaceholder}
                aria-invalid={errorText && !city.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[24px] px-2 rounded-[6px] text-[10.5px]"
              />
            </div>
          )}
        </div>

        {/* Row 2: Street + House (address mode) OR Label + Lookup Queue button (queue mode) */}
        {isQueueMode ? (
          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <div>
              <label htmlFor={cityId} className="sr-only">
                Назва локації
              </label>
              <input
                id={cityId}
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={regionMeta.cityPlaceholder}
                className="widget-input w-full h-[24px] px-2 rounded-[6px] text-[10.5px]"
              />
            </div>
            <button
              type="button"
              onClick={() => onOpenQueueLookup(region)}
              title="Відкрити офіційну сторінку оператора для перевірки черги"
              className="ds-subtle-pill h-[24px] px-2 rounded-[6px] text-[9.5px] font-medium border cursor-pointer shrink-0"
              style={{ borderColor: 'var(--border-color)' }}
            >
              Дізнатись чергу ↗
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_68px] gap-1.5">
            <div>
              <label htmlFor={streetId} className="sr-only">
                Вулиця
              </label>
              <input
                id={streetId}
                type="text"
                required
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="Вулиця (напр. Рейтарська)"
                aria-invalid={errorText && !street.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[24px] px-2 rounded-[6px] text-[10.5px]"
              />
            </div>

            <div>
              <label htmlFor={houseId} className="sr-only">
                Будинок
              </label>
              <input
                id={houseId}
                type="text"
                required
                value={house}
                onChange={(e) => setHouse(e.target.value)}
                placeholder="Буд."
                aria-invalid={errorText && !house.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[24px] px-1.5 rounded-[6px] text-[10.5px]"
              />
            </div>
          </div>
        )}

        {/* Row 3: Theme (System / Light / Dark) + Magnetic Snap Toggle */}
        <div
          className="flex items-center justify-between gap-2 pt-1 border-t text-[9.5px]"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-1">
            <span style={{ color: 'var(--text-muted)' }}>Тема:</span>
            <div
              className="inline-flex rounded-[6px] p-[1px]"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
              role="group"
              aria-label="Тема оформлення"
            >
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetThemeMode(opt.id)}
                  aria-pressed={themeMode === opt.id}
                  className={`px-1.5 py-[1px] rounded-[5px] text-[9px] font-medium cursor-pointer ${
                    themeMode === opt.id ? 'ds-btn-primary' : ''
                  }`}
                  style={themeMode !== opt.id ? { color: 'var(--text-muted)' } : undefined}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleSnap}
            aria-pressed={snapEnabled}
            title="Примагнічувати віджет до сітки стандартних віджетів і країв екрана"
            className={`px-1.5 py-[2px] rounded-[5px] text-[9px] font-medium cursor-pointer border ${
              snapEnabled ? 'ds-btn-primary border-transparent' : ''
            }`}
            style={
              !snapEnabled
                ? { borderColor: 'var(--border-color)', color: 'var(--text-muted)' }
                : undefined
            }
          >
            Магніт: {snapEnabled ? 'Увімк' : 'Вимк'}
          </button>
        </div>

        {/* Row 4: Update controls + Save button */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 min-w-0">
            {errorText ? (
              <p
                id={errorId}
                role="alert"
                className="text-[9.5px] truncate"
                style={{ color: 'var(--ds-status-off)' }}
              >
                {errorText}
              </p>
            ) : (
              <>
                <div
                  className="inline-flex rounded-[6px] p-[1px] shrink-0"
                  style={{ backgroundColor: 'var(--surface-subtle)' }}
                  role="group"
                  aria-label="Режим оновлення програми"
                >
                  <button
                    type="button"
                    onClick={() => onSetUpdateMode('auto')}
                    className={`px-1.5 py-[1px] rounded-[5px] text-[9px] font-medium cursor-pointer ${
                      updateState.mode === 'auto' ? 'ds-btn-primary' : ''
                    }`}
                    style={updateState.mode !== 'auto' ? { color: 'var(--text-muted)' } : undefined}
                  >
                    Авто
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetUpdateMode('manual')}
                    className={`px-1.5 py-[1px] rounded-[5px] text-[9px] font-medium cursor-pointer ${
                      updateState.mode === 'manual' ? 'ds-btn-primary' : ''
                    }`}
                    style={
                      updateState.mode !== 'manual' ? { color: 'var(--text-muted)' } : undefined
                    }
                  >
                    Вручну
                  </button>
                </div>

                <button
                  type="button"
                  onClick={canInstallUpdate ? onInstallUpdate : onCheckForUpdates}
                  disabled={
                    updateState.status === 'checking' || updateState.status === 'downloading'
                  }
                  title={updateState.message ?? `Версія v${updateState.currentVersion}`}
                  className={`px-1.5 py-[2px] rounded-[5px] text-[9px] font-medium truncate cursor-pointer disabled:opacity-60 ${
                    canInstallUpdate ? 'ds-btn-primary' : 'ds-icon-btn'
                  }`}
                >
                  {updateButtonLabel}
                </button>
              </>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="ds-btn-primary shrink-0 h-[24px] px-3.5 rounded-[6px] disabled:opacity-60 text-[10.5px] cursor-pointer"
          >
            {isSaving ? 'Пошук…' : 'Зберегти'}
          </button>
        </div>
      </form>
    </div>
  );
}
