import { useId } from 'react';

export function Logo({ className = 'h-9 w-9' }) {
  // Unique gradient id per instance: a duplicate id inside a hidden (display:none) copy would break the visible one.
  const gradientId = `poeage-logo-${useId().replace(/:/g, '')}`;
  const fill = `url(#${gradientId})`;
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Poeage">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="#0d1b3d" />
      <rect x="14" y="26" width="5" height="12" rx="2.5" fill={fill} />
      <rect x="23" y="18" width="5" height="28" rx="2.5" fill={fill} />
      <rect x="32" y="10" width="5" height="44" rx="2.5" fill={fill} />
      <rect x="41" y="20" width="5" height="24" rx="2.5" fill={fill} />
      <rect x="50" y="27" width="5" height="10" rx="2.5" fill={fill} />
    </svg>
  );
}

export function Brand({ compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <Logo />
      {!compact && (
        <div className="leading-tight">
          <p className="text-sm font-semibold text-white">Poeage AI</p>
          <p className="text-[11px] uppercase tracking-widest text-brand-400">Voice Agent</p>
        </div>
      )}
    </div>
  );
}
