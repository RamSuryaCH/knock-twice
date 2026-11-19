/**
 * A small colony of bats crossing the sky. Each bat is one path that flaps
 * by squashing on the y axis while its wrapper flies a looping arc. CSS only,
 * decorative, and removed entirely under reduced motion.
 */

const BAT = 'M0 0 C -5 -7 -13 -9 -26 -5 C -21 -2 -19 2 -21 7 C -15 3 -11 4 -9 9 C -6 5 -3 4 0 7 C 3 4 6 5 9 9 C 11 4 15 3 21 7 C 19 2 21 -2 26 -5 C 13 -9 5 -7 0 0 Z';

const COLONY: ReadonlyArray<{ top: string; scale: number; dur: number; delay: number; flap: number }> = [
  { top: '14%', scale: 1, dur: 19, delay: -2, flap: 0.32 },
  { top: '22%', scale: 0.7, dur: 24, delay: -11, flap: 0.27 },
  { top: '9%', scale: 0.55, dur: 28, delay: -6, flap: 0.24 },
  { top: '30%', scale: 0.85, dur: 21, delay: -16, flap: 0.3 },
  { top: '18%', scale: 0.45, dur: 33, delay: -22, flap: 0.22 },
];

export default function Bats({ className }: { className?: string }) {
  return (
    <div className={`bats ${className ?? ''}`} aria-hidden="true">
      {COLONY.map((b, i) => (
        <span
          key={i}
          className="bat"
          style={{ top: b.top, animationDuration: `${b.dur}s`, animationDelay: `${b.delay}s`, ['--bat-scale' as string]: String(b.scale) }}
        >
          <svg viewBox="-28 -12 56 24" width="56" height="24" focusable="false">
            <path className="bat-body" d={BAT} style={{ animationDuration: `${b.flap}s` }} />
          </svg>
        </span>
      ))}
    </div>
  );
}
