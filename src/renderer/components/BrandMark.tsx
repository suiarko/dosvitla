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
      <line x1="2" y1="17" x2="22" y2="17" strokeWidth="2.1" />
      <line x1="6.5" y1="20.5" x2="17.5" y2="20.5" strokeWidth="1.6" strokeOpacity="0.6" />
      <path d="M 6.5 17 A 5.5 5.5 0 0 1 17.5 17" strokeWidth="2.1" />
      <line x1="12" y1="7.8" x2="12" y2="4" strokeWidth="2.1" />
      <line x1="5.8" y1="10.4" x2="3.2" y2="7.8" strokeWidth="2.1" />
      <line x1="18.2" y1="10.4" x2="20.8" y2="7.8" strokeWidth="2.1" />
    </svg>
  );
}

/**
 * ДоСвітла primary squircle app icon (#18181B + dawnGlow + maximized #F5C542 sun).
 * Matches build/logo.svg and brandbook/assets/logo-icon-dark.svg.
 */
export function BrandAppIcon({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 512 512" className={className} fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="dsHeaderGlow" cx="50%" cy="62%" r="54%">
          <stop offset="0%" stopColor="#F5C542" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#18181B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="8" y="8" width="496" height="496" rx="112" fill="#18181B" stroke="#27272A" strokeWidth="8" />
      <rect x="8" y="8" width="496" height="496" rx="112" fill="url(#dsHeaderGlow)" />
      <g stroke="#F5C542" strokeLinecap="round" strokeLinejoin="round">
        <line x1="60" y1="336" x2="452" y2="336" strokeWidth="36" />
        <line x1="136" y1="398" x2="376" y2="398" strokeWidth="28" strokeOpacity="0.62" />
        <path d="M 148 336 A 108 108 0 0 1 364 336" strokeWidth="36" />
        <line x1="256" y1="182" x2="256" y2="114" strokeWidth="34" />
        <line x1="147" y1="227" x2="102" y2="182" strokeWidth="34" />
        <line x1="365" y1="227" x2="410" y2="182" strokeWidth="34" />
        <line x1="113" y1="298" x2="61" y2="284" strokeWidth="34" />
        <line x1="399" y1="298" x2="451" y2="284" strokeWidth="34" />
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
