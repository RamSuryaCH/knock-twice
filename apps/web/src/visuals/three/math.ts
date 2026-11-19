/**
 * Pure helpers for the 3D seance table: springs, board-to-world mapping,
 * deterministic noise. No three.js imports, so these are unit-testable in node.
 */

/** The 2D spirit board's viewBox (SpiritBoard.tsx). */
export const VIEW_W = 600;
export const VIEW_H = 420;
/** Board size in world units: 1 viewBox unit = 0.01 world units. */
export const BOARD_W = 6;
export const BOARD_D = 4.2;
/** Board top texture size: the viewBox scaled by 2048 / 600. */
export const TEX_W = 2048;
export const TEX_H = 1434;
/** Where the planchette rests when no glyph is active (top center). */
export const PARK = { x: 300, y: 76 } as const;

export interface BoardPoint {
  x: number;
  y: number;
}

export interface Damped {
  value: number;
  velocity: number;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Critically damped spring toward `target` (Game Programming Gems 4, 1.10),
 * stable for any frame time. `smoothTime` is roughly the time to arrive.
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: number,
  smoothTime: number,
  dt: number,
  maxSpeed = Number.POSITIVE_INFINITY,
): Damped {
  if (dt <= 0) return { value: current, velocity };
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const maxChange = maxSpeed * st;
  const change = clamp(current - target, -maxChange, maxChange);
  const clampedTarget = current - change;
  const temp = (velocity + omega * change) * dt;
  let nextVelocity = (velocity - omega * temp) * exp;
  let value = clampedTarget + (change + temp) * exp;
  // Never overshoot the original target.
  if (target - current > 0 === value > target) {
    value = target;
    nextVelocity = dt > 0 ? (value - target) / dt : 0;
  }
  return { value, velocity: nextVelocity };
}

/** Frame-rate independent exponential approach. `lambda` is 1/seconds. */
export function expDamp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * Math.max(0, dt));
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  const t = (a + Math.PI) % (Math.PI * 2);
  return (t <= 0 ? t + Math.PI * 2 : t) - Math.PI;
}

/** Board viewBox point to world (x, z) on the board top. Board centre is the origin. */
export function boardToWorld(p: BoardPoint): { x: number; z: number } {
  return { x: (p.x / VIEW_W - 0.5) * BOARD_W, z: (p.y / VIEW_H - 0.5) * BOARD_D };
}

/** World (x, z) back to the viewBox. */
export function worldToBoard(x: number, z: number): BoardPoint {
  return { x: (x / BOARD_W + 0.5) * VIEW_W, y: (z / BOARD_D + 0.5) * VIEW_H };
}

/** Board viewBox point to pixels on the 2048 x 1434 top texture. */
export function boardToTexture(p: BoardPoint): BoardPoint {
  return { x: (p.x * TEX_W) / VIEW_W, y: (p.y * TEX_H) / VIEW_H };
}

/** Texture UV (v up, three.js flipY) for a world point on the board top. */
export function worldToUv(x: number, z: number): { u: number; v: number } {
  return { u: x / BOARD_W + 0.5, v: 0.5 - z / BOARD_D };
}

/**
 * Where the planchette should go for the label in view.current. Letters and
 * digits are case-insensitive; null or unknown labels park at the top centre.
 */
export function resolveTarget<G extends BoardPoint>(
  label: string | null,
  glyphs: ReadonlyMap<string, G>,
): { point: BoardPoint; key: string | null } {
  if (label === null) return { point: PARK, key: null };
  const key = label.toUpperCase();
  const g = glyphs.get(key);
  return g === undefined ? { point: PARK, key: null } : { point: { x: g.x, y: g.y }, key };
}

/**
 * Yaw (radians, around world Y) that leans the planchette's tip into its
 * direction of travel, clamped to +/- maxYaw. The tip points to -z at rest.
 */
export function yawForVelocity(vx: number, vz: number, maxYaw: number, fullSpeed = 6): number {
  const speed = Math.hypot(vx, vz);
  if (speed < 1e-4) return 0;
  // Sideways travel turns the tip toward it; scale by speed so slow drift barely turns.
  const lean = -vx / speed;
  return clamp(lean * maxYaw * Math.min(1, speed / fullSpeed), -maxYaw, maxYaw);
}

/** Small deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash1(i: number, seed: number): number {
  let h = Math.imul((i | 0) ^ Math.imul(seed | 0, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 1D value noise in [0, 1). */
export function noise1(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const a = hash1(i, seed);
  const b = hash1(i + 1, seed);
  return a + (b - a) * u;
}

/** Candle flicker multiplier around 1 (roughly 0.78 .. 1.12). */
export function flicker(t: number, seed: number): number {
  const slow = noise1(t * 1.3, seed);
  const fast = noise1(t * 9.5, seed + 17);
  const gust = noise1(t * 0.35, seed + 41);
  return 0.78 + 0.18 * slow + 0.1 * fast + 0.06 * gust;
}

/**
 * Vertical FOV (degrees) that keeps the horizontal coverage of `baseFov` at
 * `baseAspect` when the viewport is narrower, so the board always fits.
 */
export function fitFov(baseFov: number, baseAspect: number, aspect: number): number {
  if (aspect >= baseAspect) return baseFov;
  const halfH = Math.tan((baseFov * Math.PI) / 360) * baseAspect;
  return (Math.atan(halfH / aspect) * 360) / Math.PI;
}
