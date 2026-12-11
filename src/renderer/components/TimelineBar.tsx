import { useState } from 'react';
import type { HourSlotStatus } from '../../shared/types';

interface TimelineBarProps {
  slots: HourSlotStatus[];
  currentHour: number;
  isEmergency: boolean;
  isOffline?: boolean;
}

const STATUS_LABEL: Record<HourSlotStatus, string> = {
  on: 'Світло є',
  off: 'Без світла',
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
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);
  const safeSlots: HourSlotStatus[] =
    slots.length === 24 ? slots : Array.from({ length: 24 }, () => 'on');

  const tooltipText =
    hoveredHour !== null
      ? (() => {
          const nextHour = (hoveredHour + 1) % 24;
          const range = `${String(hoveredHour).padStart(2, '0')}:00–${String(nextHour).padStart(2, '0')}:00`;
          const eff: HourSlotStatus = isEmergency ? 'maybe' : safeSlots[hoveredHour];
          return `${range} · ${STATUS_LABEL[eff]}`;
        })()
      : null;

  return (
    <div className="w-full relative" aria-label="24-годинний графік на сьогодні">
      {tooltipText && <div className="ds-timeline-tooltip">{tooltipText}</div>}

      <div className="grid grid-cols-24 gap-[2px] items-end h-[22px]">
        {safeSlots.map((slot, hour) => {
          const effectiveSlot: HourSlotStatus = isEmergency ? 'maybe' : slot;
          const isCurrent = hour === currentHour;
          const barHeightClass = isCurrent
            ? 'h-[14px]'
            : effectiveSlot === 'on'
              ? 'h-[11px]'
              : effectiveSlot === 'off'
                ? 'h-[8px]'
                : 'h-[9px]';

          return (
            <div
              key={hour}
              onMouseEnter={() => setHoveredHour(hour)}
              onMouseLeave={() => setHoveredHour(null)}
              className="flex flex-col items-center justify-end h-full cursor-pointer group"
            >
              {isCurrent && (
                <span
                  className="w-[5px] h-[5px] rounded-full mb-[2px]"
                  style={{ backgroundColor: 'var(--ds-dawn-gold)' }}
                  aria-hidden="true"
                />
              )}
              <div
                className={`w-full rounded-[3px] transition-transform duration-100 group-hover:scale-y-115 ${barHeightClass} ${
                  effectiveSlot === 'off' ? 'ds-hatch-off' : ''
                }`}
                style={{
                  backgroundColor: SLOT_COLOR_VAR[effectiveSlot],
                  opacity: isOffline ? 0.45 : isCurrent ? 1 : 0.9,
                  boxShadow: isCurrent ? '0 0 0 1.5px var(--ds-dawn-gold)' : undefined,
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
