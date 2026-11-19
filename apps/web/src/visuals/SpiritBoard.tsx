import { useId, useMemo } from 'react';

/**
 * A brass-and-bone spirit board drawn in SVG. The planchette glides to each
 * letter as it decodes. Purely decorative: the same text is always available
 * as real text elsewhere, so the whole board is aria-hidden.
 */

export interface Glyph {
  label: string;
  x: number;
  y: number;
  rotate: number;
  size: number;
}

const ROW_1 = 'ABCDEFGHIJKLM'.split('');
const ROW_2 = 'NOPQRSTUVWXYZ'.split('');
const DIGITS = '1234567890'.split('');
const CX = 300;
const CY = 476;

function arc(letters: string[], radius: number, from: number, to: number, size: number): Glyph[] {
  return letters.map((label, i) => {
    const t = letters.length === 1 ? 0.5 : i / (letters.length - 1);
    const deg = from + (to - from) * t;
    const rad = (deg * Math.PI) / 180;
    return { label, x: CX + radius * Math.cos(rad), y: CY + radius * Math.sin(rad), rotate: deg + 90, size };
  });
}

export function layout(): Map<string, Glyph> {
  const glyphs = [
    ...arc(ROW_1, 320, 219, 321, 38),
    ...arc(ROW_2, 222, 225, 315, 33),
    ...DIGITS.map((label, i) => ({ label, x: 138 + i * 36, y: 352, rotate: 0, size: 20 })),
    { label: 'YES', x: 92, y: 62, rotate: 0, size: 30 },
    { label: 'NO', x: 508, y: 62, rotate: 0, size: 30 },
    
  ];
  return new Map(glyphs.map((g) => [g.label, g]));
}

export interface SpiritBoardProps {
  /** Letter the planchette should rest on; null parks it in the middle. */
  target: string | null;
  className?: string;
}

export default function SpiritBoard({ target, className }: SpiritBoardProps) {
  const glyphs = useMemo(layout, []);
  const uid = useId().replace(/:/g, '');
  const key = target === null ? null : target.toUpperCase();
  const spot = (key !== null ? glyphs.get(key) : undefined) ?? { x: 300, y: 76 };
  const ids = { wood: `wood-${uid}`, brass: `brass-${uid}`, glass: `glass-${uid}`, glow: `glow-${uid}`, grain: `grain-${uid}` };

  return (
    <svg className={`spirit-board ${className ?? ''}`} viewBox="0 0 600 420" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={ids.wood} cx="50%" cy="38%" r="75%">
          <stop offset="0%" stopColor="#3b2a1c" />
          <stop offset="60%" stopColor="#24180f" />
          <stop offset="100%" stopColor="#120b07" />
        </radialGradient>
        <linearGradient id={ids.brass} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f3d690" />
          <stop offset="45%" stopColor="#c99a4b" />
          <stop offset="100%" stopColor="#7d5a26" />
        </linearGradient>
        <radialGradient id={ids.glass} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#e9fff6" stopOpacity="0.85" />
          <stop offset="55%" stopColor="#7fe3c4" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#0d2a22" stopOpacity="0.6" />
        </radialGradient>
        <filter id={ids.glow} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={ids.grain}>
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.18" numOctaves="3" seed="7" />
          <feColorMatrix values="0 0 0 0 0.12  0 0 0 0 0.07  0 0 0 0 0.03  0 0 0 0.55 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
      </defs>

      <rect x="8" y="8" width="584" height="404" rx="34" fill={`url(#${ids.wood})`} />
      <rect x="8" y="8" width="584" height="404" rx="34" fill="#000" filter={`url(#${ids.grain})`} opacity="0.9" />
      <rect x="22" y="22" width="556" height="376" rx="24" fill="none" stroke={`url(#${ids.brass})`} strokeWidth="2" opacity="0.8" />
      <rect x="30" y="30" width="540" height="360" rx="18" fill="none" stroke="#c99a4b" strokeWidth="0.75" opacity="0.4" />

      {/* Sun and moon marks in the top corners */}
      <g opacity="0.75" stroke="#c99a4b" fill="none" strokeWidth="1.5">
        <circle cx="92" cy="104" r="16" />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * Math.PI) / 6;
          return <line key={i} x1={92 + Math.cos(a) * 21} y1={104 + Math.sin(a) * 21} x2={92 + Math.cos(a) * 28} y2={104 + Math.sin(a) * 28} />;
        })}
        <path d="M 520 88 a 17 17 0 1 0 0 32 a 13 13 0 1 1 0 -32 z" fill="#c99a4b" fillOpacity="0.2" />
      </g>

      {[...glyphs.values()].map((g) =>
        (
          <text
            key={g.label}
            x={g.x}
            y={g.y}
            transform={`rotate(${g.rotate} ${g.x} ${g.y})`}
            className={`board-glyph${key === g.label ? ' is-active' : ''}`}
            fontSize={g.size}
            textAnchor="middle"
            dominantBaseline="central"
            filter={key === g.label ? `url(#${ids.glow})` : undefined}
          >
            {g.label}
          </text>
        ),
      )}

      <text x="300" y="389" className="board-motto" textAnchor="middle" fontSize="12">
        KNOCK TWICE
      </text>

      <g className="planchette" style={{ transform: `translate(${spot.x}px, ${spot.y}px)` }}>
        <g className="planchette-body">
          <path
            d="M 0 -64 C 34 -60 58 -18 54 18 C 50 46 26 58 0 58 C -26 58 -50 46 -54 18 C -58 -18 -34 -60 0 -64 Z"
            transform="translate(0 6)"
            fill="#1a120b"
            fillOpacity="0.72"
            stroke={`url(#${ids.brass})`}
            strokeWidth="3"
          />
          <circle r="22" fill={`url(#${ids.glass})`} stroke={`url(#${ids.brass})`} strokeWidth="3" />
          <circle r="22" fill="none" stroke="#a8ffe0" strokeOpacity="0.35" strokeWidth="1" className="planchette-lens" />
          <circle cx="-34" cy="38" r="3" fill="#c99a4b" />
          <circle cx="34" cy="38" r="3" fill="#c99a4b" />
          <circle cx="0" cy="-48" r="3" fill="#c99a4b" />
        </g>
      </g>
      {key !== null && glyphs.get(key) !== undefined && (
        <text
          key={`lens-${key}`}
          x={spot.x}
          y={spot.y}
          className="board-lens-glyph"
          fontSize={key.length > 1 ? 15 : 26}
          textAnchor="middle"
          dominantBaseline="central"
        >
          {key}
        </text>
      )}
    </svg>
  );
}
