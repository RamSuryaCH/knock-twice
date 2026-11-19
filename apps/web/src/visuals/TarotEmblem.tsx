/**
 * Line-engraved emblems for the four tarot cards on the landing page. One
 * stroke colour (currentColor), so they follow the theme and high contrast.
 */

export type Emblem = 'eye' | 'candle' | 'hands' | 'wire';

export default function TarotEmblem({ kind, className }: { kind: Emblem; className?: string }) {
  return (
    <svg className={`tarot-emblem ${className ?? ''}`} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="60" cy="60" r="52" strokeOpacity="0.35" />
        <circle cx="60" cy="60" r="46" strokeOpacity="0.2" strokeDasharray="2 5" />
        {kind === 'eye' && (
          <>
            {/* The all-seeing eye of the judge, over an hourglass of 60 seconds */}
            <path d="M24 54 Q 60 24 96 54 Q 60 84 24 54 Z" />
            <circle cx="60" cy="54" r="12" />
            <circle cx="60" cy="54" r="4" fill="currentColor" />
            {Array.from({ length: 9 }, (_, i) => {
              const a = Math.PI + (i * Math.PI) / 8;
              return <line key={i} x1={60 + Math.cos(a) * 30} y1={44 + Math.sin(a) * 30} x2={60 + Math.cos(a) * 38} y2={44 + Math.sin(a) * 38} />;
            })}
            <path d="M50 76 L 70 76 L 60 88 L 70 100 L 50 100 L 60 88 Z" />
          </>
        )}
        {kind === 'candle' && (
          <>
            {/* The student's candle and an open book of Morse */}
            <path d="M54 50 L 54 80 L 66 80 L 66 50 Z" />
            <path d="M60 50 L 60 44" />
            <path className="tarot-flame" d="M60 22 C 68 32 68 40 60 44 C 52 40 52 32 60 22 Z" />
            <path d="M22 88 Q 40 80 60 88 Q 80 80 98 88 L 98 98 Q 80 90 60 98 Q 40 90 22 98 Z" />
            <path d="M60 88 L 60 98" />
            <path d="M30 92 L 34 92 M 38 91 L 48 91 M 72 91 L 76 91 M 80 92 L 90 92" />
          </>
        )}
        {kind === 'hands' && (
          <>
            {/* Two hands meeting at a table, one knock between them */}
            <path d="M18 76 C 30 70 40 68 50 70 L 56 72 C 58 73 58 76 55 76 L 44 76" />
            <path d="M18 84 C 30 84 40 84 52 82" />
            <path d="M102 76 C 90 70 80 68 70 70 L 64 72 C 62 73 62 76 65 76 L 76 76" />
            <path d="M102 84 C 90 84 80 84 68 82" />
            <circle cx="60" cy="56" r="3.5" fill="currentColor" />
            <circle cx="60" cy="56" r="10" strokeOpacity="0.6" />
            <circle cx="60" cy="56" r="18" strokeOpacity="0.3" />
            <path d="M24 96 L 96 96" strokeOpacity="0.6" />
          </>
        )}
        {kind === 'wire' && (
          <>
            {/* A telegraph pole under a crescent moon, wire running out both ways */}
            <path d="M60 30 L 60 100" />
            <path d="M42 40 L 78 40 M 46 50 L 74 50" />
            <path d="M14 46 Q 30 58 42 40 M 78 40 Q 92 58 106 46" />
            <path d="M84 22 A 12 12 0 1 0 96 38 A 9 9 0 1 1 84 22 Z" />
            <path d="M36 100 L 84 100" strokeOpacity="0.6" />
          </>
        )}
      </g>
    </svg>
  );
}
