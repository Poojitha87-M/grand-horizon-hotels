interface BrandMarkProps {
  inverted?: boolean;
}

/** Minimal geometric monogram inspired by a coastal horizon arch — flat solid strokes. */
export function BrandMark({ inverted = false }: BrandMarkProps) {
  const stroke = inverted ? "#f6f2ea" : "#1d3629";
  const accent = "#9f7c3c";
  return (
    <span className="inline-flex items-center gap-3 select-none">
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M4 19V11.5C4 7.08172 7.58172 3.5 12 3.5C16.4183 3.5 20 7.08172 20 11.5V19"
          stroke={stroke}
          strokeWidth="1.5"
        />
        <line x1="2.5" y1="19" x2="21.5" y2="19" stroke={stroke} strokeWidth="1.5" />
        <line x1="6.5" y1="14.5" x2="17.5" y2="14.5" stroke={accent} strokeWidth="1.5" />
      </svg>
      <span className="flex flex-col gap-0.5 leading-none">
        <span
          className={`font-serif text-[18px] tracking-[-0.01em] ${
            inverted ? "text-cream-soft" : "text-ink"
          }`}
        >
          Grand Horizon
        </span>
        <span
          className={`font-sans text-[12px] tracking-[0.01em] ${
            inverted ? "text-cream/75" : "text-ink-muted"
          }`}
        >
          Hotels &amp; Resorts
        </span>
      </span>
    </span>
  );
}
