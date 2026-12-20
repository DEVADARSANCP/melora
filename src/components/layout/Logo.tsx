/** Melora wordmark: a small waveform glyph + serif wordmark. */
export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" className="text-lavender-300">
          <path d="M3 10.5v3" />
          <path d="M7 7v10" />
          <path d="M11 4v16" />
          <path d="M15 8v8" />
          <path d="M19 10v4" />
        </g>
      </svg>
      <span className="font-display text-xl tracking-[0.28em] text-ivory">MELORA</span>
    </span>
  );
}
