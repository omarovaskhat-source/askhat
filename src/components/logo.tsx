/** Senim mark: a shanyrak (the crown of a yurt, a Kazakh symbol of home) inside a rounded tile. */
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#237049" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="#faf1e6" strokeWidth="2" />
      <clipPath id="senim-shanyrak">
        <circle cx="16" cy="16" r="8" />
      </clipPath>
      <g clipPath="url(#senim-shanyrak)" stroke="#dcb284" strokeWidth="1.6" fill="none" strokeLinecap="round">
        <path d="M8 13.2c5.3-1.6 10.7-1.6 16 0M8 18.8c5.3 1.6 10.7 1.6 16 0" />
        <path d="M13.2 8c-1.6 5.3-1.6 10.7 0 16M18.8 8c1.6 5.3 1.6 10.7 0 16" />
      </g>
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="text-lg font-bold tracking-tight text-brand-900">Senim</span>
    </span>
  );
}
