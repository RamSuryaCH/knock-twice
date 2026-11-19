import Pumpkin from './Pumpkin';

/**
 * The horizon of Kiroween night, hand drawn in SVG: a crooked Victorian house
 * on the hill (Hydesville, 1848, where the knocking began), telegraph poles
 * whose sagging wire carries the signal, crows on the wire, dead trees, a
 * fenced graveyard, and jack-o'-lanterns on the grass.
 *
 * `keyed` is the shared telegraph key state. While it is down the wire
 * glows, the house window brightens, and the pumpkins flare, so the whole
 * scene keys Morse on the same clock as the spirit board.
 */

const W = 1600;
const H = 420;

function pole(x: number, ground: number, top: number) {
  return (
    <g key={`pole-${x}`}>
      <rect x={x - 4} y={top} width="8" height={ground - top + 6} />
      <rect x={x - 34} y={top + 12} width="68" height="6" rx="2" />
      <rect x={x - 26} y={top + 30} width="52" height="5" rx="2" />
      <circle cx={x - 28} cy={top + 10} r="3.5" />
      <circle cx={x + 28} cy={top + 10} r="3.5" />
      <circle cx={x} cy={top + 10} r="3.5" />
    </g>
  );
}

function crow(x: number, y: number, flip = false) {
  return (
    <path
      key={`crow-${x}`}
      transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}
      d="M0 0 C 2 -8 8 -12 14 -11 L 19 -13 L 16 -9 C 18 -6 17 -2 13 1 L 16 9 L 13 9 L 10 2 C 6 3 2 3 -2 2 L -14 6 L -4 -1 Z"
    />
  );
}

function grave(x: number, y: number, w: number, h: number, kind: 'round' | 'cross' | 'obelisk') {
  if (kind === 'cross') {
    return (
      <path
        key={`g-${x}`}
        d={`M${x - 4} ${y} L${x - 4} ${y - h * 0.62} L${x - w / 2} ${y - h * 0.62} L${x - w / 2} ${y - h * 0.74} L${x - 4} ${y - h * 0.74} L${x - 4} ${y - h} L${x + 4} ${y - h} L${x + 4} ${y - h * 0.74} L${x + w / 2} ${y - h * 0.74} L${x + w / 2} ${y - h * 0.62} L${x + 4} ${y - h * 0.62} L${x + 4} ${y} Z`}
        transform={`rotate(-6 ${x} ${y})`}
      />
    );
  }
  if (kind === 'obelisk') {
    return <path key={`g-${x}`} d={`M${x - w / 2} ${y} L${x - w / 3} ${y - h * 0.86} L${x} ${y - h} L${x + w / 3} ${y - h * 0.86} L${x + w / 2} ${y} Z`} />;
  }
  return (
    <path
      key={`g-${x}`}
      d={`M${x - w / 2} ${y} L${x - w / 2} ${y - h + w / 2} A ${w / 2} ${w / 2} 0 0 1 ${x + w / 2} ${y - h + w / 2} L${x + w / 2} ${y} Z`}
      transform={`rotate(${x % 2 === 0 ? 4 : -5} ${x} ${y})`}
    />
  );
}

const FENCE = Array.from({ length: 15 }, (_, i) => 36 + i * 15);

export default function HauntedSkyline({ keyed = false, className }: { keyed?: boolean; className?: string }) {
  return (
    <div className={`skyline${keyed ? ' is-keyed' : ''} ${className ?? ''}`} aria-hidden="true">
      <svg className="skyline-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax meet" focusable="false">
        <defs>
          <linearGradient id="sky-hill-far" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#24143a" />
            <stop offset="100%" stopColor="#120a1e" />
          </linearGradient>
          <radialGradient id="sky-window" cx="50%" cy="50%" r="60%">
            <stop offset="0%" stopColor="#fff1b0" />
            <stop offset="60%" stopColor="#ffb648" />
            <stop offset="100%" stopColor="#ff7a1a" />
          </radialGradient>
          <radialGradient id="sky-window-halo">
            <stop offset="0%" stopColor="#ffb648" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#ffb648" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Far hills catching moonlight */}
        <path
          d="M0 292 C 160 248 330 262 520 250 C 700 238 820 270 1010 256 C 1210 241 1390 262 1600 244 L1600 420 L0 420 Z"
          fill="url(#sky-hill-far)"
        />

        {/* Telegraph wire, behind the house, sagging pole to pole */}
        <g className="skyline-wire" fill="none" strokeWidth="1.6">
          <path d="M-20 214 Q 230 250 470 206 Q 590 236 700 214" />
          <path d="M1120 206 Q 1220 240 1310 210 Q 1460 248 1620 214" />
          <path d="M-20 232 Q 230 262 470 224 Q 590 252 700 232" />
          <path d="M1120 224 Q 1220 256 1310 228 Q 1460 262 1620 232" />
        </g>

        {/* Near ground, poles, house, trees, graves: one ink silhouette */}
        <g className="skyline-ink">
          <path d="M0 356 C 170 332 330 344 480 330 C 640 314 760 302 905 298 C 1050 294 1160 318 1300 330 C 1440 342 1520 334 1600 338 L1600 420 L0 420 Z" />
          {pole(470, 332, 196)}
          {pole(700, 312, 196)}
          {pole(1120, 306, 188)}
          {pole(1310, 330, 192)}

          {/* The Hydesville house, a little crooked */}
          <g transform="translate(0 0) rotate(-1.2 930 300)">
            <rect x="862" y="196" width="148" height="106" />
            <path d="M848 204 L 936 132 L 1024 204 Z" />
            <rect x="868" y="118" width="44" height="92" />
            <path d="M860 124 L 890 62 L 920 124 Z" />
            <rect x="890" y="44" width="2" height="20" />
            <rect x="962" y="140" width="16" height="40" transform="rotate(4 970 160)" />
            <path d="M896 262 L 962 262 L 972 272 L 886 272 Z" />
            <rect x="898" y="272" width="4" height="30" />
            <rect x="956" y="272" width="4" height="30" />
          </g>

          {/* Dead trees */}
          <g fill="none" stroke="currentColor" strokeLinecap="round">
            <path d="M62 346 C 64 300 56 270 63 226" strokeWidth="11" />
            <path d="M62 286 C 40 268 24 262 0 242" strokeWidth="6" />
            <path d="M10 250 C 4 236 6 226 -2 214" strokeWidth="3" />
            <path d="M61 258 C 82 238 100 232 124 212" strokeWidth="5" />
            <path d="M110 222 C 120 206 134 202 144 190" strokeWidth="2.5" />
            <path d="M63 230 C 54 208 60 194 48 174" strokeWidth="4" />
            <path d="M63 230 C 74 212 86 204 92 186" strokeWidth="3.5" />
            <path d="M1450 342 C 1452 290 1440 250 1452 196" strokeWidth="14" />
            <path d="M1450 276 C 1420 252 1398 246 1372 222" strokeWidth="7" />
            <path d="M1384 232 C 1376 214 1380 202 1368 186" strokeWidth="3" />
            <path d="M1452 248 C 1484 222 1506 214 1540 188" strokeWidth="6" />
            <path d="M1522 200 C 1530 182 1546 176 1556 160" strokeWidth="3" />
            <path d="M1452 200 C 1444 176 1452 160 1440 136" strokeWidth="4.5" />
            <path d="M1452 200 C 1466 178 1480 170 1488 150" strokeWidth="3.5" />
          </g>

          {/* Graveyard and iron fence on the left rise */}
          {grave(92, 352, 30, 46, 'round')}
          {grave(140, 350, 26, 56, 'cross')}
          {grave(186, 348, 22, 40, 'round')}
          {grave(560, 326, 18, 50, 'obelisk')}
          {grave(610, 322, 26, 38, 'round')}
          {FENCE.map((x) => (
            <path key={`f-${x}`} d={`M${x - 1.5} 366 L${x - 1.5} 322 L${x} 314 L${x + 1.5} 322 L${x + 1.5} 366 Z`} />
          ))}
          <rect x="30" y="330" width="222" height="3" />
          <rect x="30" y="352" width="222" height="3" />

          {/* Crows on the wire */}
          {crow(330, 226)}
          {crow(372, 228, true)}
          {crow(1214, 223)}
        </g>

        {/* House windows: warm candlelight; the upstairs right one keys Morse */}
        <g transform="rotate(-1.2 930 300)">
          <circle className="skyline-window-halo" cx="978" cy="232" r="46" fill="url(#sky-window-halo)" />
          <rect className="skyline-window" x="878" y="222" width="18" height="26" rx="1" fill="url(#sky-window)" />
          <rect className="skyline-window skyline-window-key" x="968" y="220" width="20" height="28" rx="1" fill="url(#sky-window)" />
          <path className="skyline-window skyline-window-tower" d="M883 158 L 883 146 A 7 7 0 0 1 897 146 L 897 158 Z" fill="url(#sky-window)" />
          <rect className="skyline-door" x="922" y="276" width="16" height="26" fill="#ff8a2a" opacity="0.35" />
          <g fill="#0b0712">
            <rect x="886" y="222" width="2" height="26" />
            <rect x="878" y="234" width="18" height="2" />
            <rect x="977" y="220" width="2" height="28" />
            <rect x="968" y="233" width="20" height="2" />
          </g>
        </g>

        {/* Jack-o'-lanterns on the grass, keyed with the window */}
        <Pumpkin x={1012} y={262} size={58} lit={keyed} />
        <Pumpkin x={1074} y={276} size={40} lit={keyed} face="surprised" />
        <Pumpkin x={806} y={268} size={46} lit={keyed} />
        <Pumpkin x={196} y={330} size={34} lit={keyed} face="surprised" />
      </svg>
    </div>
  );
}
