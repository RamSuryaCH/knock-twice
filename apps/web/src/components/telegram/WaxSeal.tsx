import { useId } from 'react';

/** The Knock Twice sigil (planchette lens over two knocks), drawn for a 100 unit box. */
function SigilMarks({ dx, dy, stroke, fill, opacity = 1 }: { dx: number; dy: number; stroke: string; fill: string; opacity?: number }) {
  return (
    <g transform={`translate(${dx} ${dy})`} opacity={opacity}>
      <path
        d="M50 24 C 62 25.5 69.5 37.5 68 48 C 66.5 58.5 59 64.5 50 64.5 C 41 64.5 33.5 58.5 32 48 C 30.5 37.5 38 25.5 50 24 Z"
        fill="none"
        stroke={stroke}
        strokeWidth="2.6"
      />
      <circle cx="50" cy="43" r="8.4" fill="none" stroke={stroke} strokeWidth="2.2" />
      <circle cx="46.2" cy="43" r="2.1" fill={fill} />
      <circle cx="53.8" cy="43" r="2.1" fill={fill} />
      <circle cx="40.6" cy="56.6" r="1.5" fill={fill} />
      <circle cx="59.4" cy="56.6" r="1.5" fill={fill} />
    </g>
  );
}

/**
 * A deep red wax seal stamped with the Knock Twice sigil. Decorative only:
 * the screen always offers a real "Break the seal" button.
 */
export default function WaxSeal({ size = 112, className }: { size?: number; className?: string }) {
  const id = `wax-${useId().replace(/:/g, '')}`;
  return (
    <svg className={`wax-seal ${className ?? ''}`} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${id}-body`} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#c0182f" />
          <stop offset="58%" stopColor="#9a1226" />
          <stop offset="100%" stopColor="#7a0f1c" />
        </radialGradient>
        <radialGradient id={`${id}-well`} cx="50%" cy="46%" r="55%">
          <stop offset="0%" stopColor="#a8152a" />
          <stop offset="100%" stopColor="#7a0f1c" />
        </radialGradient>
      </defs>
      {/* Pooled wax: a slightly uneven blob with two small drips. */}
      <path
        className="wax-body"
        d="M51 4 C 63 3 71 9 79 13 C 88 18 95 28 96 40 C 97 50 98 58 93 68 C 89 77 84 85 74 91 C 66 96 57 97 48 96 C 38 95 29 93 21 86 C 13 79 7 71 5 60 C 3 49 3 39 8 30 C 13 21 20 13 30 8 C 37 5 44 4 51 4 Z"
        fill={`url(#${id}-body)`}
      />
      <path className="wax-drip" d="M83 84 C 86 88 88 93 86 96 C 84 98 81 97 81 94 C 81 91 82 88 83 84 Z" fill="#7a0f1c" />
      <path className="wax-drip" d="M16 78 C 13 81 10 84 11 87 C 12 89 15 89 16 86 C 17 84 16 81 16 78 Z" fill="#7a0f1c" />
      {/* The stamped well. */}
      <circle className="wax-well" cx="50" cy="49" r="33" fill={`url(#${id}-well)`} />
      <circle className="wax-ring" cx="50" cy="49" r="33" fill="none" stroke="#5a0912" strokeWidth="2" opacity="0.8" />
      <circle className="wax-ring-hi" cx="50" cy="49" r="35.5" fill="none" stroke="#e2475c" strokeWidth="1.2" opacity="0.45" />
      <circle className="wax-ring" cx="50" cy="49" r="29" fill="none" stroke="#5a0912" strokeWidth="0.9" strokeDasharray="1.6 2.4" opacity="0.7" />
      {/* Embossed sigil: shadow, highlight, then the face. */}
      <SigilMarks dx={0.9} dy={1.1} stroke="#4a0710" fill="#4a0710" opacity={0.9} />
      <SigilMarks dx={-0.7} dy={-0.8} stroke="#ef6a7c" fill="#ef6a7c" opacity={0.55} />
      <SigilMarks dx={0} dy={0} stroke="#b81a30" fill="#c82238" />
      {/* Candle glint. */}
      <ellipse className="wax-glint" cx="30" cy="24" rx="9" ry="4.5" transform="rotate(-28 30 24)" fill="#ff9aa6" opacity="0.32" />
    </svg>
  );
}
