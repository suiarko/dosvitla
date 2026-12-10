import type { HourSlotStatus } from '../../shared/types';

interface TimelineBarProps {
  slots: HourSlotStatus[];
  currentHour: number;
  isEmergency: boolean;
}

const STATUS_LABEL: Record<HourSlotStatus, string> = {
  on: 'Світло є',
  off: 'Відключення',
  maybe: 'Можливе / Аварія',
};

const SLOT_COLOR: Record<HourSlotStatus, string> = {
  on: 'bg-emerald-500',
  off: 'bg-rose-500',
  maybe: 'bg-amber-500',
};

export function TimelineBar({ slots, currentHour, isEmergency }: TimelineBarProps) {
  const safeSlots: HourSlotStatus[] =
    slots.length === 24 ? slots : Array.from({ length: 24 }, () => 'on');

  return (
    <div className="w-full" aria-label="24-годинний графік на сьогодні">
      <div className="grid grid-cols-24 gap-[2px] items-end h-4">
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
                  className="w-1.5 h-1.5 rounded-full mb-[2px]"
                  style={{ backgroundColor: 'var(--dtek-yellow)' }}
                  aria-hidden="true"
                />
              )}
              <div
                className={`w-full rounded-[2px] ${SLOT_COLOR[effectiveSlot]} ${
                  isCurrent
                    ? 'h-2.5 ring-1 ring-[#ffd100] brightness-110'
                    : 'h-2 opacity-85'
                }`}
              />
            </div>
          );
        })}
      </div>

      <div
        className="flex justify-between mt-0.5 text-[9px] tabular-nums leading-none"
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
