import { useId, useState, type FormEvent } from 'react';
import {
  DTEK_REGIONS,
  type AddressConfig,
  type DtekRegion,
  type UpdateMode,
  type UpdateState,
} from '../../shared/types';

interface SetupScreenProps {
  initialAddress: AddressConfig | null;
  updateState: UpdateState;
  canCancel: boolean;
  isSaving: boolean;
  onSave: (address: AddressConfig) => Promise<void>;
  onCancel?: () => void;
  onMinimize: () => void;
  onSetUpdateMode: (mode: UpdateMode) => void;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
}

const REGION_QUEUES = [
  '1.1', '1.2', '2.1', '2.2', '3.1', '3.2',
  '4.1', '4.2', '5.1', '5.2', '6.1', '6.2',
];

export function SetupScreen({
  initialAddress,
  updateState,
  canCancel,
  isSaving,
  onSave,
  onCancel,
  onMinimize,
  onSetUpdateMode,
  onCheckForUpdates,
  onInstallUpdate,
}: SetupScreenProps) {
  const [region, setRegion] = useState<DtekRegion>(initialAddress?.region ?? 'kyiv');
  const [city, setCity] = useState(initialAddress?.city ?? 'м. Київ');
  const [street, setStreet] = useState(initialAddress?.street ?? '');
  const [house, setHouse] = useState(initialAddress?.house ?? '');
  const [queue, setQueue] = useState(initialAddress?.queue ?? '');
  const [errorText, setErrorText] = useState<string | null>(null);

  const regionId = useId();
  const cityId = useId();
  const streetId = useId();
  const houseId = useId();
  const queueId = useId();
  const errorId = useId();

  const handleRegionChange = (nextRegion: DtekRegion) => {
    setRegion(nextRegion);
    const meta = DTEK_REGIONS.find((r) => r.id === nextRegion);
    if (nextRegion === 'kyiv' && !city.trim()) {
      setCity(meta?.defaultCity ?? 'м. Київ');
    } else if (nextRegion === 'kyiv-region' && city.trim() === 'м. Київ') {
      setCity('');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedCity = city.trim();
    const trimmedStreet = street.trim();
    const trimmedHouse = house.trim();

    if (!trimmedCity || !trimmedStreet || !trimmedHouse) {
      setErrorText('Заповніть населений пункт, вулицю та будинок.');
      return;
    }

    setErrorText(null);
    await onSave({
      region,
      city: trimmedCity,
      street: trimmedStreet,
      house: trimmedHouse,
      ...(region === 'kyiv-region' && queue ? { queue } : {}),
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
          ? `Встановити v${updateState.availableVersion}`
          : updateState.status === 'available'
            ? `Оновити v${updateState.availableVersion}`
            : updateState.status === 'up_to_date'
              ? 'Актуально ✓'
              : 'Перевірити';

  return (
    <div className="w-[320px] h-[220px] flex flex-col">
      <div className="dtek-accent-strip shrink-0" aria-hidden="true" />

      {/* Draggable header */}
      <header
        className="drag-region h-[25px] px-3 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: 'var(--border-color)' }}
      >
        <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-tight">
          <svg
            viewBox="0 0 64 64"
            className="w-4 h-4 shrink-0 rounded-[4px]"
            fill="none"
            aria-hidden="true"
          >
            <rect width="64" height="64" rx="14" fill="#18181B" />
            <g stroke="#F5C542" strokeLinecap="round" strokeLinejoin="round">
              <line x1="10" y1="40" x2="54" y2="40" strokeWidth="3.8" />
              <line x1="20" y1="47" x2="44" y2="47" strokeWidth="3" strokeOpacity="0.6" />
              <path d="M 21 40 A 11 11 0 0 1 43 40" strokeWidth="3.8" />
              <line x1="32" y1="23" x2="32" y2="16" strokeWidth="3.5" />
              <line x1="20" y1="28" x2="15.5" y2="23.5" strokeWidth="3.5" />
              <line x1="44" y1="28" x2="48.5" y2="23.5" strokeWidth="3.5" />
              <line x1="15.6" y1="35.6" x2="9.8" y2="34" strokeWidth="3.5" />
              <line x1="48.4" y1="35.6" x2="54.2" y2="34" strokeWidth="3.5" />
            </g>
          </svg>
          <span>{canCancel ? 'ДоСвітла · Налаштування' : 'ДоСвітла'}</span>
        </div>

        <div className="no-drag flex items-center gap-1">
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              title="Назад до віджета"
              className="px-1.5 py-0.5 text-[10px] rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              Назад
            </button>
          )}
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

      {/* Setup Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex-1 px-3 py-1.5 flex flex-col justify-between gap-1"
      >
        <div className="flex flex-col gap-1">
          <div>
            <label htmlFor={regionId} className="sr-only">
              Регіон ДТЕК
            </label>
            <select
              id={regionId}
              value={region}
              onChange={(e) => handleRegionChange(e.target.value as DtekRegion)}
              className="widget-input w-full h-[26px] px-2 rounded-md text-[11px]"
            >
              {DTEK_REGIONS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>

          <div className={region === 'kyiv-region' ? 'grid grid-cols-[1fr_76px] gap-1.5' : ''}>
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
                placeholder={region === 'kyiv' ? 'м. Київ' : 'Населений пункт (напр. Ірпінь)'}
                aria-invalid={errorText && !city.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[26px] px-2 rounded-md text-[11px]"
              />
            </div>

            {region === 'kyiv-region' && (
              <div>
                <label htmlFor={queueId} className="sr-only">
                  Черга (Київська обл.)
                </label>
                <select
                  id={queueId}
                  value={queue}
                  onChange={(e) => setQueue(e.target.value)}
                  title="Черга ДТЕК (для надійного завантаження в Київській області)"
                  className="widget-input w-full h-[26px] px-1 rounded-md text-[11px]"
                >
                  <option value="">Черга</option>
                  {REGION_QUEUES.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-[1fr_72px] gap-1.5">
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
                placeholder="Вулиця (напр. Хрещатик)"
                aria-invalid={errorText && !street.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[26px] px-2 rounded-md text-[11px]"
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
                placeholder="Буд. №"
                aria-invalid={errorText && !house.trim() ? 'true' : 'false'}
                aria-describedby={errorText ? errorId : undefined}
                className="widget-input w-full h-[26px] px-2 rounded-md text-[11px]"
              />
            </div>
          </div>
        </div>

        {/* Auto / Manual Update Controls */}
        <div
          className="flex items-center justify-between gap-1 pt-1 border-t text-[10px]"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex items-center gap-1">
            <span style={{ color: 'var(--text-muted)' }}>Оновлення:</span>
            <div
              className="inline-flex rounded p-[1px]"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
              role="group"
              aria-label="Режим оновлення програми"
            >
              <button
                type="button"
                onClick={() => onSetUpdateMode('auto')}
                className={`px-1.5 py-[1px] rounded text-[9.5px] font-medium cursor-pointer ${
                  updateState.mode === 'auto' ? 'dtek-btn-primary' : ''
                }`}
                style={updateState.mode !== 'auto' ? { color: 'var(--text-muted)' } : undefined}
              >
                Авто
              </button>
              <button
                type="button"
                onClick={() => onSetUpdateMode('manual')}
                className={`px-1.5 py-[1px] rounded text-[9.5px] font-medium cursor-pointer ${
                  updateState.mode === 'manual' ? 'dtek-btn-primary' : ''
                }`}
                style={updateState.mode !== 'manual' ? { color: 'var(--text-muted)' } : undefined}
              >
                Вручну
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={canInstallUpdate ? onInstallUpdate : onCheckForUpdates}
            disabled={updateState.status === 'checking' || updateState.status === 'downloading'}
            title={updateState.message ?? `Поточна версія v${updateState.currentVersion}`}
            className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium cursor-pointer disabled:opacity-60 ${
              canInstallUpdate
                ? 'dtek-btn-primary'
                : 'hover:bg-black/10 dark:hover:bg-white/10'
            }`}
            style={!canInstallUpdate ? { color: 'var(--text-primary)' } : undefined}
          >
            {updateButtonLabel}
          </button>
        </div>

        {/* Submit Footer */}
        <div className="flex items-center justify-between gap-2">
          {errorText ? (
            <p id={errorId} role="alert" className="text-[9.5px] text-rose-500 leading-tight truncate">
              {errorText}
            </p>
          ) : updateState.status === 'error' && updateState.message ? (
            <p
              title={updateState.message}
              className="text-[9.5px] text-amber-600 dark:text-amber-400 leading-tight truncate"
            >
              {updateState.message}
            </p>
          ) : (
            <p className="text-[9.5px] leading-tight truncate" style={{ color: 'var(--text-muted)' }}>
              v{updateState.currentVersion} · графік кожні 10 хв
            </p>
          )}

          <button
            type="submit"
            disabled={isSaving}
            className="dtek-btn-primary shrink-0 h-[26px] px-3.5 rounded-md disabled:opacity-60 text-[11px] cursor-pointer"
          >
            {isSaving ? 'Збереження…' : 'Зберегти'}
          </button>
        </div>
      </form>
    </div>
  );
}
