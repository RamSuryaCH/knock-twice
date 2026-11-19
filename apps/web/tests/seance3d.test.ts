import { describe, expect, it } from 'vitest';
import { layout } from '../src/visuals/SpiritBoard';
import {
  BOARD_D,
  BOARD_W,
  PARK,
  TEX_H,
  TEX_W,
  boardToTexture,
  boardToWorld,
  expDamp,
  fitFov,
  flicker,
  mulberry32,
  noise1,
  resolveTarget,
  smoothDamp,
  worldToBoard,
  worldToUv,
  wrapAngle,
  yawForVelocity,
} from '../src/visuals/three/math';

function settle(from: number, to: number, dt: number, seconds: number, smoothTime = 0.2): { value: number; peak: number } {
  let s = { value: from, velocity: 0 };
  let peak = from;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i += 1) {
    s = smoothDamp(s.value, to, s.velocity, smoothTime, dt);
    peak = Math.max(peak, s.value);
  }
  return { value: s.value, peak };
}

describe('smoothDamp', () => {
  it('arrives at the target without overshoot', () => {
    const { value, peak } = settle(0, 1, 1 / 60, 2);
    expect(value).toBeCloseTo(1, 4);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it('is frame-rate independent', () => {
    const at30 = settle(0, 1, 1 / 30, 0.3).value;
    const at120 = settle(0, 1, 1 / 120, 0.3).value;
    expect(Math.abs(at30 - at120)).toBeLessThan(0.01);
  });

  it('moves roughly halfway in under one smooth time', () => {
    const v = settle(0, 1, 1 / 60, 0.2, 0.2).value;
    expect(v).toBeGreaterThan(0.4);
    expect(v).toBeLessThan(0.9);
  });

  it('respects the speed cap', () => {
    const s = smoothDamp(0, 100, 0, 0.2, 1 / 60, 5);
    expect(Math.abs(s.velocity)).toBeLessThanOrEqual(5.0001);
  });

  it('does nothing for a zero time step', () => {
    expect(smoothDamp(0.3, 1, 2, 0.2, 0)).toEqual({ value: 0.3, velocity: 2 });
  });
});

describe('expDamp and wrapAngle', () => {
  it('approaches exponentially and composes across frames', () => {
    const once = expDamp(0, 1, 10, 0.1);
    const twice = expDamp(expDamp(0, 1, 10, 0.05), 1, 10, 0.05);
    expect(once).toBeCloseTo(twice, 10);
    expect(once).toBeCloseTo(1 - Math.exp(-1), 10);
  });

  it('wraps angles into (-PI, PI]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 10);
    expect(wrapAngle(-Math.PI / 2 - 2 * Math.PI)).toBeCloseTo(-Math.PI / 2, 10);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5, 10);
  });
});

describe('board mapping', () => {
  const glyphs = layout();

  it('maps the viewBox corners and centre to the board extents', () => {
    expect(boardToWorld({ x: 300, y: 210 })).toEqual({ x: 0, z: 0 });
    expect(boardToWorld({ x: 0, y: 0 })).toEqual({ x: -BOARD_W / 2, z: -BOARD_D / 2 });
    expect(boardToWorld({ x: 600, y: 420 })).toEqual({ x: BOARD_W / 2, z: BOARD_D / 2 });
  });

  it('round-trips between board and world', () => {
    for (const g of glyphs.values()) {
      const w = boardToWorld(g);
      const back = worldToBoard(w.x, w.z);
      expect(back.x).toBeCloseTo(g.x, 9);
      expect(back.y).toBeCloseTo(g.y, 9);
    }
  });

  it('puts every glyph on the board, texture and UV at the same spot', () => {
    for (const g of glyphs.values()) {
      const w = boardToWorld(g);
      expect(Math.abs(w.x)).toBeLessThan(BOARD_W / 2);
      expect(Math.abs(w.z)).toBeLessThan(BOARD_D / 2);
      const px = boardToTexture(g);
      const uv = worldToUv(w.x, w.z);
      // flipY: v = 1 is the top row of the canvas.
      expect(uv.u * TEX_W).toBeCloseTo(px.x, 6);
      expect((1 - uv.v) * TEX_H).toBeCloseTo(px.y, 6);
    }
  });

  it('keeps the 2D layout: YES top left, NO top right, M right of A', () => {
    const yes = boardToWorld(glyphs.get('YES') ?? PARK);
    const no = boardToWorld(glyphs.get('NO') ?? PARK);
    const a = boardToWorld(glyphs.get('A') ?? PARK);
    const m = boardToWorld(glyphs.get('M') ?? PARK);
    expect(yes.x).toBeLessThan(0);
    expect(no.x).toBeGreaterThan(0);
    expect(yes.z).toBeLessThan(0);
    expect(m.x).toBeGreaterThan(a.x);
  });
});

describe('resolveTarget', () => {
  const glyphs = layout();

  it('resolves letters case-insensitively, digits and words', () => {
    expect(resolveTarget('h', glyphs)).toEqual({ point: { x: glyphs.get('H')?.x, y: glyphs.get('H')?.y }, key: 'H' });
    expect(resolveTarget('0', glyphs).key).toBe('0');
    expect(resolveTarget('YES', glyphs).key).toBe('YES');
    expect(resolveTarget('no', glyphs).key).toBe('NO');
  });

  it('parks at the top centre for null and unknown labels', () => {
    expect(resolveTarget(null, glyphs)).toEqual({ point: PARK, key: null });
    expect(resolveTarget('SOS', glyphs)).toEqual({ point: PARK, key: null });
    expect(resolveTarget('?', glyphs).key).toBeNull();
    expect(boardToWorld(PARK).x).toBe(0);
  });
});

describe('yawForVelocity', () => {
  it('is zero at rest and turns the tip into sideways travel, clamped', () => {
    expect(yawForVelocity(0, 0, 0.3)).toBe(0);
    expect(yawForVelocity(10, 0, 0.3)).toBeCloseTo(-0.3, 10);
    expect(yawForVelocity(-10, 0, 0.3)).toBeCloseTo(0.3, 10);
    expect(Math.abs(yawForVelocity(1, 0, 0.3))).toBeLessThan(0.3);
    expect(yawForVelocity(0, 5, 0.3)).toBeCloseTo(0, 10);
  });
});

describe('noise and flicker', () => {
  it('is deterministic and bounded', () => {
    const r1 = mulberry32(7);
    const r2 = mulberry32(7);
    for (let i = 0; i < 50; i += 1) expect(r1()).toBe(r2());
    for (let t = 0; t < 20; t += 0.137) {
      const n = noise1(t, 3);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      const f = flicker(t, 3);
      expect(f).toBeGreaterThan(0.75);
      expect(f).toBeLessThan(1.15);
    }
  });

  it('is continuous (no jumps between nearby times)', () => {
    for (let t = 0; t < 10; t += 0.05) {
      expect(Math.abs(noise1(t + 0.001, 1) - noise1(t, 1))).toBeLessThan(0.01);
    }
  });
});

describe('fitFov', () => {
  it('keeps the base fov when wide and widens it when narrow', () => {
    expect(fitFov(30, 4 / 3, 16 / 9)).toBe(30);
    expect(fitFov(30, 4 / 3, 4 / 3)).toBe(30);
    const square = fitFov(30, 4 / 3, 1);
    expect(square).toBeGreaterThan(30);
    // Horizontal half-extent is preserved.
    const hBase = Math.tan((30 * Math.PI) / 360) * (4 / 3);
    expect(Math.tan((square * Math.PI) / 360)).toBeCloseTo(hBase, 10);
  });
});
