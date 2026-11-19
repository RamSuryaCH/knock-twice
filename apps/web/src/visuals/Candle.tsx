import { useId } from 'react';

/** A beeswax candle whose flame breathes with CSS (static under reduced motion). */
export default function Candle({ className, height = 180 }: { className?: string; height?: number }) {
  const uid = useId().replace(/:/g, '');
  const wax = `wax-${uid}`;
  const flame = `flame-${uid}`;
  const halo = `halo-${uid}`;
  return (
    <svg className={`candle ${className ?? ''}`} viewBox="0 0 120 220" height={height} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={wax} x1="0" x2="1">
          <stop offset="0%" stopColor="#b9a27a" />
          <stop offset="40%" stopColor="#f1e3c4" />
          <stop offset="100%" stopColor="#8d7651" />
        </linearGradient>
        <radialGradient id={flame} cx="50%" cy="70%" r="60%">
          <stop offset="0%" stopColor="#fffbe8" />
          <stop offset="35%" stopColor="#ffd27a" />
          <stop offset="75%" stopColor="#ff8a3d" />
          <stop offset="100%" stopColor="#ff8a3d" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={halo}>
          <stop offset="0%" stopColor="#ffb860" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffb860" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="candle-halo" cx="60" cy="58" r="58" fill={`url(#${halo})`} />
      <rect x="38" y="96" width="44" height="112" rx="6" fill={`url(#${wax})`} />
      <path d="M38 102 q 6 10 4 26 q -2 8 3 12 l0 -40z" fill="#fff6dd" opacity="0.5" />
      <ellipse cx="60" cy="97" rx="22" ry="5" fill="#f8ecd2" />
      <path d="M58 98 q 2 -10 1 -16" stroke="#1a120b" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <g className="candle-flame">
        <path d="M60 30 C 72 50 76 66 68 78 C 64 84 56 84 52 78 C 44 66 50 50 60 30 Z" fill={`url(#${flame})`} />
        <path d="M60 58 C 64 66 64 72 61 76 C 59 78 57 76 57 72 C 57 68 58 63 60 58 Z" fill="#7fd8ff" opacity="0.55" />
      </g>
      <ellipse cx="60" cy="210" rx="34" ry="5" fill="#000" opacity="0.45" />
    </svg>
  );
}
