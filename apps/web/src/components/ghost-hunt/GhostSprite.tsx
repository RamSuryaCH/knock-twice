import { useId, type CSSProperties } from 'react';

export type GhostFate = 'active' | 'banished' | 'reached';

export interface GhostSpriteProps {
  letter: string;
  /** Morse to print on the sheet (Apprentice), or null to hide it (Medium). */
  code: string | null;
  /** CSS transform for the perspective pose, set directly from game state. */
  transform: string;
  opacity: number;
  fate: GhostFate;
  /** Wrong knocks so far; each new one restarts the flicker. */
  wrongs: number;
  /** Close enough to be urgent: the glow turns from green to pumpkin. */
  near?: boolean;
}

/** Ten motes of ectoplasm, each with its own direction, for the banish burst. */
const MOTES = Array.from({ length: 10 }, (_, i) => {
  const angle = (i / 10) * Math.PI * 2 + 0.3;
  const dist = 70 + (i % 3) * 26;
  return { dx: Math.round(Math.cos(angle) * dist), dy: Math.round(Math.sin(angle) * dist - 20), size: 8 + (i % 4) * 3 };
});

function MorseMarks({ code }: { code: string }) {
  const widths = [...code].map((c) => (c === '.' ? 10 : 24));
  const gap = 7;
  const total = widths.reduce((a, b) => a + b, 0) + gap * (widths.length - 1);
  let x = 100 - total / 2;
  return (
    <g className="gh-ghost-code">
      {[...code].map((c, i) => {
        const w = widths[i] as number;
        const el =
          c === '.' ? <circle key={i} cx={x + 5} cy="184" r="5" /> : <rect key={i} x={x} y="180" width={w} height="8" rx="4" />;
        x += w + gap;
        return el;
      })}
    </g>
  );
}

/**
 * A hand-drawn sheet ghost: hollow eyes, little arms, and a wavy hem that
 * ripples by sliding a repeating wave sideways under a clip (transform only).
 */
export default function GhostSprite({ letter, code, transform, opacity, fate, wrongs, near = false }: GhostSpriteProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const sheet = `gh-sheet-${uid}`;
  const halo = `gh-halo-${uid}`;
  const clip = `gh-hem-${uid}`;
  const style: CSSProperties = { transform, opacity };
  return (
    <div className={`gh-ghost is-${fate}${near ? ' is-near' : ''}`} style={style}>
      <div className="gh-ghost-fx">
        <div key={wrongs} className={`gh-ghost-shake${wrongs > 0 ? ' is-wrong' : ''}`}>
          <div className="gh-ghost-bob">
            <svg className="gh-ghost-svg" viewBox="0 0 200 250" focusable="false">
              <defs>
                <radialGradient id={sheet} cx="50%" cy="38%" r="70%">
                  <stop offset="0%" stopColor="#fbfff9" stopOpacity="0.97" />
                  <stop offset="55%" stopColor="#d9ffe6" stopOpacity="0.86" />
                  <stop offset="100%" stopColor="#9ff0bd" stopOpacity="0.5" />
                </radialGradient>
                <radialGradient id={halo}>
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.5" />
                  <stop offset="60%" stopColor="currentColor" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                </radialGradient>
                <clipPath id={clip}>
                  <rect x="30" y="150" width="140" height="100" />
                </clipPath>
              </defs>
              <ellipse className="gh-ghost-halo" cx="100" cy="125" rx="112" ry="124" fill={`url(#${halo})`} />
              <g className="gh-ghost-sheet" fill={`url(#${sheet})`}>
                <path className="gh-ghost-body" d="M30 196 L30 118 C30 54 64 16 100 16 C136 16 170 54 170 118 L170 196 Z" />
                <path className="gh-ghost-body" d="M32 128 C16 132 8 146 12 160 C20 158 28 152 32 148 Z" />
                <path className="gh-ghost-body" d="M168 128 C184 132 192 146 188 160 C180 158 172 152 168 148 Z" />
                <g clipPath={`url(#${clip})`}>
                  <path
                    className="gh-ghost-body gh-ghost-hem"
                    d="M-50 190 H330 V222 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 q-10 -16 -20 0 q-10 18 -20 0 Z"
                  />
                </g>
              </g>
              <path className="gh-ghost-shade" d="M44 120 C44 70 66 36 92 28 C70 44 58 74 60 124 L60 196 L44 196 Z" />
              <g className="gh-ghost-face">
                <ellipse cx="78" cy="94" rx="13" ry="18" />
                <ellipse cx="122" cy="94" rx="13" ry="18" />
                <ellipse cx="100" cy="121" rx="7" ry="8" />
              </g>
              <g className="gh-ghost-glint">
                <ellipse cx="82" cy="100" rx="3.5" ry="5" />
                <ellipse cx="126" cy="100" rx="3.5" ry="5" />
              </g>
              <text className="gh-ghost-letter" x="100" y="166" textAnchor="middle">
                {letter}
              </text>
              {code !== null && <MorseMarks code={code} />}
            </svg>
          </div>
        </div>
      </div>
      {fate === 'banished' && (
        <span className="gh-burst">
          {MOTES.map((m, i) => (
            <span
              key={i}
              className="gh-mote"
              style={{ '--dx': `${m.dx * 5}%`, '--dy': `${m.dy * 5}%`, '--size': `${m.size}%` } as CSSProperties}
            />
          ))}
        </span>
      )}
    </div>
  );
}
