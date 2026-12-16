'use client';

interface LivePulseIndicatorProps {
  live: boolean;
  showLabel?: boolean;
  className?: string;
}

export function LivePulseIndicator({
  live,
  showLabel = true,
  className = '',
}: LivePulseIndicatorProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider ${
        live ? 'text-ok' : 'text-muted'
      } ${className}`}
      title={live ? 'Telemetry streaming live' : 'Telemetry paused'}
    >
      <span className="relative inline-flex w-2 h-2" aria-hidden="true">
        {live && (
          <span className="absolute inline-flex h-full w-full rounded-full bg-ok opacity-70 animate-ping motion-reduce:hidden" />
        )}
        <span
          className={`relative inline-flex w-2 h-2 rounded-full ${live ? 'bg-ok' : 'bg-muted'}`}
        />
      </span>
      {showLabel && <span>{live ? 'Live' : 'Paused'}</span>}
    </span>
  );
}
