import { useId } from 'react';

/**
 * A carved jack-o'-lantern. `lit` brightens the candle inside, which the hero
 * drives from the telegraph key so the pumpkins glow with each Morse element.
 * The face is cut as two triangle eyes, a nose and a jagged grin.
 */
export default function Pumpkin({
  lit = false,
  size = 64,
  className,
  face = 'grin',
  x,
  y,
}: {
  /** Position when nested inside another SVG. */
  x?: number;
  y?: number;
  lit?: boolean;
  size?: number;
  className?: string;
  face?: 'grin' | 'surprised';
}) {
  const uid = useId().replace(/:/g, '');
  const skin = `pk-skin-${uid}`;
  const fire = `pk-fire-${uid}`;
  return (
    <svg
      className={`pumpkin${lit ? ' is-lit' : ''} ${className ?? ''}`}
      x={x}
      y={y}
      width={size}
      height={size * 0.86}
      viewBox="0 0 120 104"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id={skin} cx="45%" cy="40%" r="70%">
          <stop offset="0%" stopColor="#ff9a3c" />
          <stop offset="55%" stopColor="#e2620f" />
          <stop offset="100%" stopColor="#7a2a05" />
        </radialGradient>
        <radialGradient id={fire} cx="50%" cy="60%" r="60%">
          <stop offset="0%" stopColor="#fff6c8" />
          <stop offset="45%" stopColor="#ffc24a" />
          <stop offset="100%" stopColor="#ff7a00" />
        </radialGradient>
      </defs>
      <ellipse className="pumpkin-halo" cx="60" cy="62" rx="58" ry="40" fill="#ff8a1e" />
      <path d="M58 22 C 56 12 60 6 68 2 L 71 6 C 65 10 63 15 65 22 Z" fill="#3c4a1c" />
      <g fill={`url(#${skin})`} stroke="#5a1f04" strokeWidth="1.5">
        <ellipse cx="34" cy="62" rx="26" ry="36" />
        <ellipse cx="86" cy="62" rx="26" ry="36" />
        <ellipse cx="60" cy="61" rx="30" ry="39" />
      </g>
      <g className="pumpkin-face" fill={`url(#${fire})`}>
        <path d="M34 50 L 48 50 L 41 36 Z" />
        <path d="M72 50 L 86 50 L 79 36 Z" />
        <path d="M56 62 L 64 62 L 60 54 Z" />
        {face === 'grin' ? (
          <path d="M30 70 Q 60 96 90 70 L 82 72 L 78 80 L 72 74 L 66 84 L 60 76 L 54 84 L 48 74 L 42 80 L 38 72 Z" />
        ) : (
          <ellipse cx="60" cy="78" rx="9" ry="11" />
        )}
      </g>
    </svg>
  );
}
