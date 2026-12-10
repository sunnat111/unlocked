export function LogoMark({ size = 32, title }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="logo-mark" style={{ overflow: 'visible' }} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <circle cx="50" cy="50" r="50" fill="#2C4271" />
      <path d="M36.5 44 C34 31 39 21.5 52 21.5 C62.5 21.5 70 25.5 70 31" fill="none" stroke="#D5A13C" strokeWidth="8.5" strokeLinecap="round" />
      <rect x="31" y="42" width="38" height="29" rx="5" fill="#D5A13C" />
      <circle cx="50" cy="53.5" r="4" fill="#2C4271" />
      <rect x="48.4" y="54" width="3.2" height="9" rx="1.2" fill="#2C4271" />
      {/* Santa hat: shown only in the New Year season (html[data-season="newyear"], see motion.css) */}
      <g className="logo-hat">
        <g transform="rotate(-16 50 14)">
          <path d="M24 14 C 30 -6, 52 -18, 76 -12 C 86 -9, 90 -2, 86 4 C 80 -2, 72 0, 70 14 Z" fill="#D6342C" />
          <path d="M52 -8 C 62 -13, 74 -13, 82 -8" fill="none" stroke="#A8231D" strokeWidth="3" strokeLinecap="round" opacity="0.6" />
          <rect x="18" y="8" width="58" height="13" rx="6.5" fill="#FFFFFF" />
          <circle cx="87" cy="5" r="7" fill="#FFFFFF" />
        </g>
      </g>
    </svg>
  );
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">
        <b>SAT</b>
        <span>Unlocked</span>
      </span>
    </span>
  );
}
