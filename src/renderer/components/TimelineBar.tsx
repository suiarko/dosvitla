import type { HourSlotStatus } from '../../shared/types';

interface TimelineBarProps {
  slots: HourSlotStatus[];
  currentHour: number;
  isEmergency: boolean;
  isOffline?: boolean;
}

const STATUS_LABEL: Record<HourSlotStatus, string> = {
  on: 'Світло є',
  off: 'Відключення',
  maybe: 'Можливе / Аварія',
};

const SLOT_COLOR_VAR: Record<HourSlotStatus, string> = {
  on: 'var(--ds-status-on-dot)',
  off: 'var(--ds-status-off-dot)',
  maybe: 'var(--ds-status-emergency-dot)',
};

export function TimelineBar({
  slots,
  currentHour,
  isEmergency,
  isOffline = false,
}: TimelineBarProps) {
  const safeSlots: HourSlotStatus[] =
    slots.length === 24 ? slots : Array.from({ length: 24 }, () => 'on');

  return (
    <div className="w-full" aria-label="24-годинний графік на сьогодні">
      <div className="grid grid-cols-24 gap-[2px] items-end h-[18px]">
        {safeSlots.map((slot, hour) => {
          const effectiveSlot: HourSlotStatus = isEmergency ? 'maybe' : slot;
          const isCurrent = hour === currentHour;
          const nextHour = (hour + 1) % 24;
          const rangeLabel = `${String(hour).padStart(2, '0')}:00–${String(nextHour).padStart(2, '0')}:00`;

          return (
            <div
              key={hour}
              title={`${rangeLabel}: ${STATUS_LABEL[effectiveSlot]}`}
              className="flex flex-col items-center justify-end h-full"
            >
              {isCurrent && (
                <span
                  className="w-[5px] h-[5px] rounded-full mb-[2px]"
                  style={{ backgroundColor: 'var(--ds-dawn-gold)' }}
                  aria-hidden="true"
                />
              )}
              <div
                className={`w-full rounded-[2px] ${isCurrent ? 'h-[11px]' : 'h-[8px]'}`}
                style={{
                  backgroundColor: SLOT_COLOR_VAR[effectiveSlot],
                  opacity: isOffline ? 0.45 : isCurrent ? 1 : 0.86,
                  boxShadow: isCurrent ? '0 0 0 1px var(--ds-dawn-gold)' : undefined,
                }}
              />
            </div>
          );
        })}
      </div>

      <div
        className="flex justify-between mt-[3px] text-[9px] tabular-nums leading-none"
        style={{ color: 'var(--text-muted)' }}
      >
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
    </div>
  );
}
