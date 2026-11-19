import type { ReactNode } from 'react';

/**
 * The haunted hallway: a one-point perspective corridor in SVG. Receding
 * wallpaper panels, a wainscot rail, portraits whose eyes glance about, two
 * sconces, ceiling beams, floorboards and a runner rug, all converging on a
 * door left ajar at the far end. Decorative only: the game state lives in the
 * HUD and the live region.
 *
 * Geometry: the vanishing point is (800, 380) in a 1600 by 900 view. A point
 * at world (x, y) and depth z (z = 1 at the frame edge) projects to
 * (800 + x / z, 380 + y / z). The side walls sit at x = -800 and 800, the
 * ceiling at y = -380 and the floor at y = 520.
 */

const VX = 800;
const VY = 380;
const WALL_X = 800;
const CEIL_Y = -380;
const FLOOR_Y = 520;
/** Depth of the back wall. */
const ZB = 5.6;

type Pt = readonly [number, number];

function proj(x: number, y: number, z: number): Pt {
  return [Math.round((VX + x / z) * 10) / 10, Math.round((VY + y / z) * 10) / 10];
}

function poly(points: readonly Pt[]): string {
  return points.map((p) => `${p[0]},${p[1]}`).join(' ');
}

function line(a: Pt, b: Pt): string {
  return `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`;
}

/** Affine map of a 100 by 100 box onto a patch of a side wall (good enough over a short depth). */
function wallMatrix(side: -1 | 1, z0: number, z1: number, yTop: number, yBottom: number): string {
  const p00 = proj(side * WALL_X, yTop, z0);
  const p10 = proj(side * WALL_X, yTop, z1);
  const p01 = proj(side * WALL_X, yBottom, z0);
  const a = (p10[0] - p00[0]) / 100;
  const b = (p10[1] - p00[1]) / 100;
  const c = (p01[0] - p00[0]) / 100;
  const d = (p01[1] - p00[1]) / 100;
  return `matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${p00[0]} ${p00[1]})`;
}

const BACK = {
  tl: proj(-WALL_X, CEIL_Y, ZB),
  tr: proj(WALL_X, CEIL_Y, ZB),
  br: proj(WALL_X, FLOOR_Y, ZB),
  bl: proj(-WALL_X, FLOOR_Y, ZB),
};

const LEFT_WALL = poly([[0, 0], BACK.tl, BACK.bl, [0, 900]]);
const RIGHT_WALL = poly([[1600, 0], BACK.tr, BACK.br, [1600, 900]]);
const CEILING = poly([[0, 0], [1600, 0], BACK.tr, BACK.tl]);
const FLOOR = poly([[0, 900], [1600, 900], BACK.br, BACK.bl]);
const BACK_WALL = poly([BACK.tl, BACK.tr, BACK.br, BACK.bl]);

/** Depths of the wallpaper panel seams, closer together as they recede. */
const SEAMS = [1.18, 1.5, 1.9, 2.4, 3.0, 3.7, 4.5];
const RAIL_Y = 230;
const SKIRT_Y = 470;

const PANEL_PATH = SEAMS.flatMap((z) => [
  line(proj(-WALL_X, CEIL_Y + 30, z), proj(-WALL_X, FLOOR_Y, z)),
  line(proj(WALL_X, CEIL_Y + 30, z), proj(WALL_X, FLOOR_Y, z)),
]).join('');

const RAIL_PATH = [
  line(proj(-WALL_X, RAIL_Y, 1), proj(-WALL_X, RAIL_Y, ZB)),
  line(proj(WALL_X, RAIL_Y, 1), proj(WALL_X, RAIL_Y, ZB)),
  line(proj(-WALL_X, CEIL_Y + 30, 1), proj(-WALL_X, CEIL_Y + 30, ZB)),
  line(proj(WALL_X, CEIL_Y + 30, 1), proj(WALL_X, CEIL_Y + 30, ZB)),
].join('');

const SKIRT_LEFT = poly([proj(-WALL_X, SKIRT_Y, 1), proj(-WALL_X, SKIRT_Y, ZB), BACK.bl, [0, 900]]);
const SKIRT_RIGHT = poly([proj(WALL_X, SKIRT_Y, 1), proj(WALL_X, SKIRT_Y, ZB), BACK.br, [1600, 900]]);

const BEAMS = [1.35, 1.9, 2.7, 3.8].map((z) => poly([proj(-WALL_X, CEIL_Y, z), proj(WALL_X, CEIL_Y, z), proj(WALL_X, CEIL_Y + 26, z), proj(-WALL_X, CEIL_Y + 26, z)]));

const BOARD_XS = Array.from({ length: 17 }, (_, i) => -WALL_X + i * 100);
const BOARD_PATH = BOARD_XS.map((x) => line(proj(x, FLOOR_Y, 1), proj(x, FLOOR_Y, ZB))).join('');
const BOARD_SEAMS = [1.12, 1.3, 1.55, 1.9, 2.35, 2.95, 3.7, 4.6]
  .map((z, i) => {
    // Stagger the board ends like a real floor.
    const segs: string[] = [];
    for (let b = i % 2; b < BOARD_XS.length - 1; b += 2) {
      segs.push(line(proj(BOARD_XS[b] as number, FLOOR_Y, z), proj(BOARD_XS[b + 1] as number, FLOOR_Y, z)));
    }
    return segs.join('');
  })
  .join('');

const RUG = poly([proj(-250, FLOOR_Y, 1.05), proj(250, FLOOR_Y, 1.05), proj(250, FLOOR_Y, ZB - 0.4), proj(-250, FLOOR_Y, ZB - 0.4)]);
const RUG_INNER = poly([proj(-205, FLOOR_Y, 1.1), proj(205, FLOOR_Y, 1.1), proj(205, FLOOR_Y, ZB - 0.55), proj(-205, FLOOR_Y, ZB - 0.55)]);

const DOOR = {
  x0: VX - 45,
  x1: VX + 45,
  y0: Math.round(BACK.bl[1] - 125),
  y1: BACK.bl[1],
};

const DOOR_PANELS = `M${DOOR.x0 + 14} ${DOOR.y0 + 12}h46v40h-46zM${DOOR.x0 + 14} ${DOOR.y0 + 62}h46v52h-46z`;

interface Portrait {
  side: -1 | 1;
  z0: number;
  z1: number;
  top: number;
  bottom: number;
  kind: 'lady' | 'gent' | 'cat';
}

const PORTRAITS: readonly Portrait[] = [
  { side: -1, z0: 1.55, z1: 1.85, top: -250, bottom: 110, kind: 'lady' },
  { side: 1, z0: 2.45, z1: 2.9, top: -230, bottom: 90, kind: 'gent' },
  { side: -1, z0: 3.05, z1: 3.6, top: -220, bottom: 60, kind: 'cat' },
];

function PortraitArt({ p, index }: { p: Portrait; index: number }) {
  // Content is drawn in a 100 by 100 box. On the right wall the box runs
  // from near to far, so mirror it to keep the sitter upright and facing in.
  const mirror = p.side === 1 ? 'translate(100 0) scale(-1 1)' : undefined;
  return (
    <g transform={wallMatrix(p.side, p.z0, p.z1, p.top, p.bottom)}>
      <g transform={mirror}>
        <rect className="gh-frame" x="0" y="0" width="100" height="100" rx="3" />
        <rect className="gh-frame-inner" x="9" y="7" width="82" height="86" rx="2" />
        <rect className="gh-canvas" x="14" y="12" width="72" height="76" />
        {p.kind === 'cat' ? (
          <path className="gh-sitter" d="M30 88 C30 66 36 54 42 48 L36 30 L48 40 C50 39 54 39 56 40 L66 30 L62 48 C68 56 72 68 72 88 Z" />
        ) : (
          <path
            className="gh-sitter"
            d={
              p.kind === 'lady'
                ? 'M24 88 C26 70 36 64 44 62 C38 58 36 50 36 44 C36 32 42 24 50 24 C58 24 64 32 64 44 C64 50 62 58 56 62 C64 64 74 70 76 88 Z M38 30 C40 18 60 18 62 30 C58 22 42 22 38 30 Z'
                : 'M22 88 C24 70 34 64 42 62 C38 58 37 52 37 46 C37 34 43 28 50 28 C57 28 63 34 63 46 C63 52 62 58 58 62 C66 64 76 70 78 88 Z M38 30 L40 14 L60 14 L62 30 Z'
            }
          />
        )}
        <g className="gh-eyes" style={{ animationDelay: `${index * -2.3}s` }}>
          <ellipse className="gh-eye" cx={p.kind === 'cat' ? 45 : 45} cy={p.kind === 'cat' ? 52 : p.kind === 'gent' ? 46 : 42} rx="2.6" ry="1.8" />
          <ellipse className="gh-eye" cx={p.kind === 'cat' ? 57 : 55} cy={p.kind === 'cat' ? 52 : p.kind === 'gent' ? 46 : 42} rx="2.6" ry="1.8" />
        </g>
      </g>
    </g>
  );
}

function Sconce({ side, z, y, index }: { side: -1 | 1; z: number; y: number; index: number }) {
  const [x, cy] = proj(side * WALL_X, y, z);
  const s = 1 / z;
  return (
    <g transform={`translate(${x} ${cy}) scale(${(s * 2.2).toFixed(3)})`}>
      <circle className="gh-sconce-glow" cx={side * -18} cy="-20" r="150" fill="url(#gh-sconce-halo)" style={{ animationDelay: `${index * -1.7}s` }} />
      <path className="gh-sconce-arm" d={side === -1 ? 'M0 10 C 14 12 20 4 22 -6 L 30 -6 L 30 -2 L 26 -2 C 24 10 16 20 0 20 Z' : 'M0 10 C -14 12 -20 4 -22 -6 L -30 -6 L -30 -2 L -26 -2 C -24 10 -16 20 0 20 Z'} />
      <rect className="gh-sconce-candle" x={side === -1 ? 20 : -32} y="-34" width="12" height="28" rx="2" />
      <g className="gh-sconce-flame" style={{ animationDelay: `${index * -0.9}s` }}>
        <path d={`M${side === -1 ? 26 : -26} -58 C ${side === -1 ? 34 : -18} -46 ${side === -1 ? 32 : -20} -38 ${side === -1 ? 26 : -26} -36 C ${side === -1 ? 20 : -32} -38 ${side === -1 ? 18 : -34} -46 ${side === -1 ? 26 : -26} -58 Z`} />
      </g>
    </g>
  );
}

export default function Hallway({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div className={`gh-stage${className !== undefined ? ` ${className}` : ''}`} aria-hidden="true">
      <svg className="gh-hall" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <linearGradient id="gh-wall-l" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="#2a1c40" />
            <stop offset="100%" stopColor="#0f0919" />
          </linearGradient>
          <linearGradient id="gh-wall-r" x1="1" x2="0" y1="0" y2="0">
            <stop offset="0%" stopColor="#2a1c40" />
            <stop offset="100%" stopColor="#0f0919" />
          </linearGradient>
          <linearGradient id="gh-floor" x1="0" x2="0" y1="1" y2="0">
            <stop offset="0%" stopColor="#2b1a14" />
            <stop offset="100%" stopColor="#0c0710" />
          </linearGradient>
          <linearGradient id="gh-ceiling" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#120c1c" />
            <stop offset="100%" stopColor="#08060d" />
          </linearGradient>
          <radialGradient id="gh-back-light" cx="50%" cy="72%" r="70%">
            <stop offset="0%" stopColor="#3b5a4a" />
            <stop offset="55%" stopColor="#1a1428" />
            <stop offset="100%" stopColor="#0d0915" />
          </radialGradient>
          <linearGradient id="gh-door-glow" x1="0" x2="1">
            <stop offset="0%" stopColor="#c2ffd6" stopOpacity="0" />
            <stop offset="50%" stopColor="#c2ffd6" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#c2ffd6" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="gh-sconce-halo">
            <stop offset="0%" stopColor="#ffb45e" stopOpacity="0.45" />
            <stop offset="45%" stopColor="#ff8f3a" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#ff8f3a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="gh-spill" cx="50%" cy="0%" r="100%">
            <stop offset="0%" stopColor="#c2ffd6" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#c2ffd6" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g className="gh-layer-far">
          <polygon className="gh-back" points={BACK_WALL} fill="url(#gh-back-light)" />
          <rect className="gh-door" x={DOOR.x0} y={DOOR.y0} width={DOOR.x1 - DOOR.x0} height={DOOR.y1 - DOOR.y0} rx="4" />
          <rect className="gh-door-crack" x={DOOR.x1 - 4} y={DOOR.y0 + 2} width="10" height={DOOR.y1 - DOOR.y0 - 2} fill="url(#gh-door-glow)" />
          <path className="gh-door-panel" d={DOOR_PANELS} />
          <circle className="gh-knob" cx={DOOR.x1 - 12} cy={DOOR.y0 + 70} r="3.5" />
        </g>

        <g className="gh-layer-walls">
          <polygon points={CEILING} fill="url(#gh-ceiling)" />
          {BEAMS.map((b) => (
            <polygon key={b} className="gh-beam" points={b} />
          ))}
          <polygon className="gh-wall" points={LEFT_WALL} fill="url(#gh-wall-l)" />
          <polygon className="gh-wall" points={RIGHT_WALL} fill="url(#gh-wall-r)" />
          <path className="gh-panels" d={PANEL_PATH} />
          <polygon className="gh-skirt" points={SKIRT_LEFT} />
          <polygon className="gh-skirt" points={SKIRT_RIGHT} />
          <path className="gh-rail" d={RAIL_PATH} />
          <polygon points={FLOOR} fill="url(#gh-floor)" />
          <path className="gh-boards" d={BOARD_PATH} />
          <path className="gh-board-seams" d={BOARD_SEAMS} />
          <polygon className="gh-rug" points={RUG} />
          <polygon className="gh-rug-inner" points={RUG_INNER} />
          <ellipse className="gh-spill" cx={VX} cy={BACK.bl[1] + 30} rx="260" ry="70" fill="url(#gh-spill)" />
        </g>

        <g className="gh-layer-props">
          {PORTRAITS.map((p, i) => (
            <PortraitArt key={i} p={p} index={i} />
          ))}
          <Sconce side={1} z={1.7} y={-60} index={0} />
          <Sconce side={-1} z={2.6} y={-50} index={1} />
          <path className="gh-web" d="M0 0 L190 0 M0 0 L0 170 M0 0 L150 120 M0 0 L80 160 M0 0 L170 60 M60 0 Q 50 30 0 50 M120 0 Q 100 60 0 100 M170 30 Q 120 100 30 150" />
          <path className="gh-web" d="M1600 0 L1450 0 M1600 0 L1600 130 M1600 0 L1480 100 M1600 0 L1540 120 M1520 0 Q 1540 30 1600 40 M1470 0 Q 1500 70 1600 80" />
        </g>
      </svg>
      <div className="gh-fog gh-fog-far" />
      <div className="gh-ghosts">{children}</div>
      <div className="gh-fog gh-fog-near" />
      <div className="gh-vignette" />
    </div>
  );
}
