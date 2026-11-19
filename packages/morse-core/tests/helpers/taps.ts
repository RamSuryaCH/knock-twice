import { encode } from '../../src/codec.js';
import type { Tap } from '../../src/adaptive-decoder.js';

/**
 * Build a synthetic tap stream for `text` at `wpm`. `jitter` returns a factor
 * offset in [-1, 1] per interval; it is scaled by `jitterAmount` (0.2 = +-20%).
 */
export function synthesizeTaps(
  text: string,
  wpm: number,
  options: { jitterAmount?: number; jitter?: () => number; startMs?: number } = {},
): Tap[] {
  const unit = 1200 / wpm;
  const amount = options.jitterAmount ?? 0;
  const jitter = options.jitter ?? ((): number => 0);
  const scale = (units: number): number => units * unit * (1 + amount * jitter());
  const taps: Tap[] = [];
  let t = options.startMs ?? 1000;
  for (const symbol of encode(text).symbols) {
    switch (symbol) {
      case 'dot':
      case 'dash': {
        const d = scale(symbol === 'dot' ? 1 : 3);
        taps.push({ down: t, up: t + d });
        t += d;
        break;
      }
      case 'gap':
        t += scale(1);
        break;
      case 'charGap':
        t += scale(3);
        break;
      case 'wordGap':
        t += scale(7);
        break;
    }
  }
  return taps;
}

/** Deterministic pseudo-random sequence in [-1, 1] (mulberry32). */
export function seededJitter(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return r * 2 - 1;
  };
}
