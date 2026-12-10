interface IconProps {
  className?: string;
}

/**
 * ДоСвітла 16–24px optimized sunrise mark (3 rays, currentColor).
 * Matches brandbook/assets/logo-tray-template.svg.
 */
export function BrandTrayMark({ className = 'w-3.5 h-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="3" y1="16.5" x2="21" y2="16.5" strokeWidth="1.9" />
      <line x1="7.5" y1="19.5" x2="16.5" y2="19.5" strokeWidth="1.4" strokeOpacity="0.55" />
      <path d="M 7.5 16.5 A 4.5 4.5 0 0 1 16.5 16.5" strokeWidth="1.9" />
      <line x1="12" y1="8.5" x2="12" y2="5.5" strokeWidth="1.9" />
      <line x1="6.8" y1="10.8" x2="4.9" y2="8.9" strokeWidth="1.9" />
      <line x1="17.2" y1="10.8" x2="19.1" y2="8.9" strokeWidth="1.9" />
    </svg>
  );
}

/**
 * ДоСвітла primary squircle app icon (#18181B + dawnGlow + #F5C542).
 * Matches brandbook/assets/logo-icon-dark.svg.
 */
export function BrandAppIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="dsHeaderGlow" cx="50%" cy="62%" r="44%">
          <stop offset="0%" stopColor="#F5C542" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#18181B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#18181B" stroke="#27272A" strokeWidth="2" />
      <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#dsHeaderGlow)" />
      <g transform="translate(8, 8.5) scale(0.75)" stroke="#F5C542" strokeLinecap="round" strokeLinejoin="round">
        <line x1="10" y1="40" x2="54" y2="40" strokeWidth="3.4" />
        <line x1="20" y1="46" x2="44" y2="46" strokeWidth="2.6" strokeOpacity="0.55" />
        <path d="M 21 40 A 11 11 0 0 1 43 40" strokeWidth="3.4" />
        <line x1="32" y1="23" x2="32" y2="17" strokeWidth="3.2" />
        <line x1="20" y1="28" x2="15.7" y2="23.7" strokeWidth="3.2" />
        <line x1="44" y1="28" x2="48.3" y2="23.7" strokeWidth="3.2" />
        <line x1="15.6" y1="35.6" x2="9.8" y2="34" strokeWidth="3.2" />
        <line x1="48.4" y1="35.6" x2="54.2" y2="34" strokeWidth="3.2" />
      </g>
    </svg>
  );
}

/** Monoline 1.75px rounded-cap UI icons per Brandbook Chapter 06 */
export function RefreshIcon({ className = 'w-3 h-3' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <polyline points="21 3 21 9 15 9" />
    </svg>
  );
}

export function PinIcon({ className = 'w-3 h-3' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

export function SettingsIcon({ className = 'w-3 h-3' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function MinimizeIcon({ className = 'w-3 h-3' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="6" y1="12" x2="18" y2="12" />
    </svg>
  );
}
