import type { Glyph } from '../SpiritBoard';
import { PARK, TEX_H, TEX_W, VIEW_H, VIEW_W, mulberry32 } from './math';

/**
 * Procedural Canvas2D art for the 3D table. Everything is drawn here, nothing
 * is fetched: walnut board top (colour plus a packed bump/roughness map), the
 * cloth, flame, glow and contact shadow sprites.
 */

export const BOARD_FONT = 'Fraunces';
const GLYPH_FILL = '#e7cf98';

function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (g === null) throw new Error('2d canvas unavailable');
  return { c, g };
}

/** Wait (bounded) for the board font so letters never draw in a fallback face. */
export async function boardFontFamily(timeoutMs = 2500): Promise<string> {
  const fallback = 'Georgia, "Times New Roman", serif';
  if (typeof document === 'undefined' || document.fonts === undefined) return fallback;
  try {
    const loaded = await Promise.race([
      document.fonts.load(`400 40px ${BOARD_FONT}`),
      new Promise<FontFace[]>((resolve) => setTimeout(() => resolve([]), timeoutMs)),
    ]);
    return loaded.length > 0 || document.fonts.check(`400 40px ${BOARD_FONT}`) ? `${BOARD_FONT}, ${fallback}` : fallback;
  } catch {
    return fallback;
  }
}

interface GrainLine {
  y: number;
  amp: number;
  freq: number;
  phase: number;
  width: number;
  alpha: number;
  light: boolean;
}

function grainLines(count: number, seed: number): GrainLine[] {
  const rnd = mulberry32(seed);
  return Array.from({ length: count }, () => ({
    y: rnd() * 1.08 - 0.04,
    amp: 0.004 + rnd() * 0.012,
    freq: 1.2 + rnd() * 2.6,
    phase: rnd() * Math.PI * 2,
    width: 0.4 + rnd() * rnd() * 3.2,
    alpha: 0.04 + rnd() * 0.16,
    light: rnd() > 0.62,
  }));
}

/** Gentle shared warp so all grain lines flow together like a real plank. */
function warp(u: number, v: number): number {
  return 0.018 * Math.sin(u * 3.1 + v * 5.0) + 0.012 * Math.sin(u * 7.3 - v * 2.2 + 1.7) + 0.03 * Math.sin(u * 1.4 + 0.6);
}

function strokeGrain(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  lines: GrainLine[],
  color: (line: GrainLine) => string,
  widthScale: number,
): void {
  const step = Math.max(6, Math.round(w / 220));
  for (const line of lines) {
    g.beginPath();
    for (let px = -step; px <= w + step; px += step) {
      const u = px / w;
      const v = line.y + warp(u, line.y) + line.amp * Math.sin(u * Math.PI * 2 * line.freq + line.phase);
      const py = v * h;
      if (px === -step) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.strokeStyle = color(line);
    g.lineWidth = line.width * widthScale;
    g.stroke();
  }
}

function brassGradient(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): CanvasGradient {
  const grad = g.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, '#f3d690');
  grad.addColorStop(0.45, '#c99a4b');
  grad.addColorStop(1, '#7d5a26');
  return grad;
}

function setSpacing(g: CanvasRenderingContext2D, px: string): void {
  // letterSpacing is Chrome/Firefox/Safari 18+; harmless where missing.
  if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = px;
}

/** Path data copied from SpiritBoard.tsx so the 3D moon matches the 2D one. */
const MOON = 'M 520 88 a 17 17 0 1 0 0 32 a 13 13 0 1 1 0 -32 z';

function drawMarks(g: CanvasRenderingContext2D, stroke: string | CanvasGradient, fill: string): void {
  g.save();
  g.strokeStyle = stroke;
  g.lineWidth = 1.6;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(92, 104, 16, 0, Math.PI * 2);
  g.stroke();
  for (let i = 0; i < 12; i += 1) {
    const a = (i * Math.PI) / 6;
    g.beginPath();
    g.moveTo(92 + Math.cos(a) * 21, 104 + Math.sin(a) * 21);
    g.lineTo(92 + Math.cos(a) * (i % 2 === 0 ? 29 : 26), 104 + Math.sin(a) * (i % 2 === 0 ? 29 : 26));
    g.stroke();
  }
  const moon = new Path2D(MOON);
  g.fillStyle = fill;
  g.fill(moon);
  g.stroke(moon);
  g.restore();
}

function drawGlyphs(
  g: CanvasRenderingContext2D,
  glyphs: Iterable<Glyph>,
  family: string,
  fill: string | CanvasGradient,
  shadow: boolean,
): void {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const gl of glyphs) {
    g.save();
    g.translate(gl.x, gl.y);
    g.rotate((gl.rotate * Math.PI) / 180);
    g.font = `400 ${gl.size}px ${family}`;
    if (shadow) {
      // Engraved: a dark cut below, a faint catch-light above, gilt on top.
      g.fillStyle = 'rgba(0, 0, 0, 0.75)';
      g.fillText(gl.label, 0.5, 0.9);
      g.fillStyle = 'rgba(255, 236, 190, 0.18)';
      g.fillText(gl.label, -0.3, -0.5);
    }
    g.fillStyle = fill;
    g.fillText(gl.label, 0, 0);
    g.restore();
  }
}

function drawMotto(g: CanvasRenderingContext2D, family: string, fill: string): void {
  g.save();
  g.font = `400 12px ${family}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  setSpacing(g, '6px');
  g.fillStyle = fill;
  // letterSpacing adds trailing space; nudge right by half of it.
  g.fillText('KNOCK TWICE', 303, 389);
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

/** The board top colour map at 2048 x 1434, in the SpiritBoard viewBox space. */
export function drawBoardColor(glyphs: ReadonlyMap<string, Glyph>, family: string): HTMLCanvasElement {
  const { c, g } = canvas(TEX_W, TEX_H);
  // Base walnut tone.
  const base = g.createRadialGradient(TEX_W * 0.5, TEX_H * 0.4, 0, TEX_W * 0.5, TEX_H * 0.45, TEX_W * 0.62);
  base.addColorStop(0, '#4a321f');
  base.addColorStop(0.55, '#2c1c11');
  base.addColorStop(1, '#140c07');
  g.fillStyle = base;
  g.fillRect(0, 0, TEX_W, TEX_H);

  // Long figured grain: dark lines, a few amber highlights.
  strokeGrain(g, TEX_W, TEX_H, grainLines(700, 7), (l) => (l.light ? `rgba(160, 104, 58, ${l.alpha * 0.55})` : `rgba(8, 4, 2, ${l.alpha})`), 2.2);
  // Fine pores.
  const rnd = mulberry32(99);
  for (let i = 0; i < 9000; i += 1) {
    const x = rnd() * TEX_W;
    const y = rnd() * TEX_H;
    g.fillStyle = `rgba(0, 0, 0, ${0.08 + rnd() * 0.18})`;
    g.fillRect(x, y, 1 + rnd() * 6, 1);
  }
  // Wear: the centre is rubbed lighter by years of hands.
  const wear = g.createRadialGradient(TEX_W * 0.5, TEX_H * 0.55, 0, TEX_W * 0.5, TEX_H * 0.55, TEX_W * 0.38);
  wear.addColorStop(0, 'rgba(120, 78, 40, 0.22)');
  wear.addColorStop(1, 'rgba(120, 78, 40, 0)');
  g.fillStyle = wear;
  g.fillRect(0, 0, TEX_W, TEX_H);
  // Edge darkening.
  const edge = g.createRadialGradient(TEX_W * 0.5, TEX_H * 0.5, TEX_W * 0.3, TEX_W * 0.5, TEX_H * 0.5, TEX_W * 0.62);
  edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
  edge.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  g.fillStyle = edge;
  g.fillRect(0, 0, TEX_W, TEX_H);

  g.save();
  g.scale(TEX_W / VIEW_W, TEX_H / VIEW_H);
  const brass = brassGradient(g, 0, 0, VIEW_W, VIEW_H);
  // Brass double border with a dark bed under each line.
  g.lineJoin = 'round';
  g.strokeStyle = 'rgba(0, 0, 0, 0.6)';
  g.lineWidth = 3.6;
  roundRect(g, 22.5, 22.8, 556, 376, 24);
  g.stroke();
  g.strokeStyle = brass;
  g.lineWidth = 2.4;
  roundRect(g, 22, 22, 556, 376, 24);
  g.stroke();
  g.strokeStyle = 'rgba(0, 0, 0, 0.5)';
  g.lineWidth = 1.6;
  roundRect(g, 30.4, 30.6, 540, 360, 18);
  g.stroke();
  g.strokeStyle = brass;
  g.lineWidth = 0.9;
  roundRect(g, 30, 30, 540, 360, 18);
  g.stroke();
  // Corner pins.
  for (const [x, y] of [
    [42, 42],
    [558, 42],
    [42, 378],
    [558, 378],
  ] as const) {
    g.fillStyle = brass;
    g.beginPath();
    g.arc(x, y, 2.2, 0, Math.PI * 2);
    g.fill();
  }

  drawMarks(g, brass, 'rgba(201, 154, 75, 0.25)');
  const gilt = g.createLinearGradient(0, 120, 0, 400);
  gilt.addColorStop(0, '#f1dcaa');
  gilt.addColorStop(1, GLYPH_FILL);
  drawGlyphs(g, glyphs.values(), family, gilt, true);
  drawMotto(g, family, 'rgba(231, 207, 152, 0.8)');
  // A faint ring where the planchette parks.
  g.strokeStyle = 'rgba(201, 154, 75, 0.18)';
  g.lineWidth = 0.6;
  g.beginPath();
  g.arc(PARK.x, PARK.y, 26, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  return c;
}

/**
 * Packed surface map at half resolution: red = bump height, green = roughness.
 * Letters and brass are cut in (low bump) and polished (low roughness).
 */
export function drawBoardSurface(glyphs: ReadonlyMap<string, Glyph>, family: string): HTMLCanvasElement {
  const w = TEX_W / 2;
  const h = Math.round(TEX_H / 2);
  const { c, g } = canvas(w, h);
  g.fillStyle = 'rgb(150, 150, 0)';
  g.fillRect(0, 0, w, h);
  strokeGrain(g, w, h, grainLines(700, 7), (l) => (l.light ? `rgba(190, 120, 0, ${l.alpha})` : `rgba(70, 230, 0, ${l.alpha * 1.6})`), 1.1);
  const rnd = mulberry32(99);
  for (let i = 0; i < 9000; i += 1) {
    g.fillStyle = `rgba(40, 255, 0, ${0.2 + rnd() * 0.3})`;
    const x = rnd() * w;
    const y = rnd() * h;
    rnd();
    g.fillRect(x, y, 1 + rnd() * 3, 1);
  }
  g.save();
  g.scale(w / VIEW_W, h / VIEW_H);
  g.strokeStyle = 'rgb(235, 60, 0)';
  g.lineWidth = 2.4;
  roundRect(g, 22, 22, 556, 376, 24);
  g.stroke();
  g.lineWidth = 0.9;
  roundRect(g, 30, 30, 540, 360, 18);
  g.stroke();
  drawMarks(g, 'rgb(40, 70, 0)', 'rgba(40, 70, 0, 0.5)');
  drawGlyphs(g, glyphs.values(), family, 'rgb(30, 70, 0)', false);
  drawMotto(g, family, 'rgb(40, 80, 0)');
  g.restore();
  return c;
}

/** Deep velvet: a soft nap noise that falls off to black at the edges. */
export function drawCloth(): HTMLCanvasElement {
  const size = 512;
  const { c, g } = canvas(size, size);
  g.fillStyle = '#1e0c28';
  g.fillRect(0, 0, size, size);
  const rnd = mulberry32(5);
  for (let i = 0; i < 2600; i += 1) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = 6 + rnd() * 40;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const light = rnd() > 0.5;
    grad.addColorStop(0, light ? 'rgba(90, 40, 80, 0.05)' : 'rgba(0, 0, 0, 0.08)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const fall = g.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.5);
  fall.addColorStop(0, 'rgba(0, 0, 0, 0)');
  fall.addColorStop(0.7, 'rgba(0, 0, 0, 0.55)');
  fall.addColorStop(1, 'rgba(0, 0, 0, 1)');
  g.fillStyle = fall;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Soft round sprite (white), tinted by the material colour. */
export function drawSoftDot(size = 64, falloff = 0.5): HTMLCanvasElement {
  const { c, g } = canvas(size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(falloff, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Candle flame: a teardrop with a hot white core, blue root and orange tip. */
export function drawFlame(): HTMLCanvasElement {
  const w = 128;
  const h = 256;
  const { c, g } = canvas(w, h);
  const layers: [number, string][] = [
    [1, 'rgba(255, 120, 30, 0.35)'],
    [0.8, 'rgba(255, 160, 60, 0.6)'],
    [0.58, 'rgba(255, 214, 140, 0.9)'],
    [0.36, 'rgba(255, 248, 225, 1)'],
  ];
  g.filter = 'blur(5px)';
  for (const [s, color] of layers) {
    const cx = w / 2;
    const base = h * 0.84;
    const rw = (w * 0.36) * s;
    const top = base - h * 0.74 * s;
    g.beginPath();
    g.moveTo(cx, top);
    g.bezierCurveTo(cx + rw * 0.55, base - h * 0.42 * s, cx + rw, base - rw * 0.5, cx, base);
    g.bezierCurveTo(cx - rw, base - rw * 0.5, cx - rw * 0.55, base - h * 0.42 * s, cx, top);
    g.fillStyle = color;
    g.fill();
  }
  // Blue root.
  g.filter = 'blur(4px)';
  const root = g.createRadialGradient(w / 2, h * 0.82, 0, w / 2, h * 0.82, w * 0.16);
  root.addColorStop(0, 'rgba(110, 150, 255, 0.55)');
  root.addColorStop(1, 'rgba(110, 150, 255, 0)');
  g.fillStyle = root;
  g.fillRect(0, 0, w, h);
  g.filter = 'none';
  return c;
}

/** Blurred contact shadow (black with alpha). */
export function drawContactShadow(): HTMLCanvasElement {
  const size = 256;
  const { c, g } = canvas(size, size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  grad.addColorStop(0.45, 'rgba(0, 0, 0, 0.5)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export const GLOW_PX = 256;
/** Board units covered by the glow overlay square. */
export const GLOW_SPAN = 90;

/** Redraw the spectral glow for one glyph into a small reusable canvas. */
export function drawGlyphGlow(target: HTMLCanvasElement, glyph: Glyph | null, family: string): void {
  const g = target.getContext('2d');
  if (g === null) return;
  g.clearRect(0, 0, target.width, target.height);
  if (glyph === null) return;
  const s = target.width / GLOW_SPAN;
  g.save();
  g.translate(target.width / 2, target.height / 2);
  g.scale(s, s);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `400 ${glyph.size}px ${family}`;
  const halo = g.createRadialGradient(0, 0, 0, 0, 0, GLOW_SPAN * 0.48);
  halo.addColorStop(0, 'rgba(120, 255, 190, 0.32)');
  halo.addColorStop(1, 'rgba(120, 255, 190, 0)');
  g.fillStyle = halo;
  g.fillRect(-GLOW_SPAN / 2, -GLOW_SPAN / 2, GLOW_SPAN, GLOW_SPAN);
  g.shadowColor = 'rgba(140, 255, 200, 0.95)';
  g.shadowBlur = 9 * s;
  g.fillStyle = '#c2ffd6';
  g.fillText(glyph.label, 0, 0);
  g.shadowBlur = 3 * s;
  g.fillText(glyph.label, 0, 0);
  g.restore();
}

/** Canvas for drawGlyphGlow. */
export function glowCanvas(): HTMLCanvasElement {
  return canvas(GLOW_PX, GLOW_PX).c;
}

/** Tiny dark-room environment panels for reflections (rendered to PMREM). */
export function drawEnvPanel(color: string): HTMLCanvasElement {
  const { c, g } = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}
