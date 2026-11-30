import { useMemo } from 'react';

/** Simple accessible SVG bar chart (no chart library needed). */
export function BarChart({ data, color = '#3b82f6', height = 160, formatValue = (v) => String(v), unit = '' }) {
  const max = useMemo(() => Math.max(1, ...data.map((d) => d.value)), [data]);
  const total = data.reduce((sum, d) => sum + d.value, 0);

  return (
    <figure className="w-full">
      <div className="flex items-end gap-1.5 sm:gap-2" style={{ height }} role="img" aria-label={`Bar chart, total ${formatValue(total)}${unit}`}>
        {data.map((d) => {
          const pct = (d.value / max) * 100;
          return (
            <div key={d.label} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className="w-full rounded-t-md transition-all group-hover:opacity-80"
                style={{ height: `${Math.max(d.value > 0 ? 4 : 1, pct)}%`, background: d.value > 0 ? `linear-gradient(to top, ${color}55, ${color})` : '#1d3566' }}
              />
              <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-navy-700 px-2 py-0.5 text-[11px] text-white group-hover:block">
                {d.label}: {formatValue(d.value)}{unit}
              </span>
            </div>
          );
        })}
      </div>
      <figcaption className="mt-2 flex justify-between text-[11px] text-slate-500">
        <span>{data[0]?.short ?? data[0]?.label}</span>
        <span>{data[data.length - 1]?.short ?? data[data.length - 1]?.label}</span>
      </figcaption>
    </figure>
  );
}

/** Circular progress used for the daily voice allowance. */
export function ProgressRing({ value, max, size = 120, label, sublabel }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  const radius = (size - 14) / 2;
  const circumference = 2 * Math.PI * radius;
  const danger = ratio > 0.9;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={`${Math.round(ratio * 100)} percent used`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#14264f" strokeWidth="9" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={danger ? '#f87171' : '#3b82f6'}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          className="transition-all duration-700"
        />
      </svg>
      <div className="absolute text-center">
        <p className="text-lg font-semibold text-white">{label}</p>
        {sublabel && <p className="text-[11px] text-slate-400">{sublabel}</p>}
      </div>
    </div>
  );
}
