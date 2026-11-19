import { describe, expect, it } from 'vitest';
import { encode } from '../../src/codec.js';
import {
  durationOfSymbols,
  estimateDurationMs,
  patternFromSymbols,
  patternFromText,
  timelineFromSymbols,
  timingModel,
  unitMsForWpm,
  vibrationChunks,
  wpmForUnitMs,
} from '../../src/timing.js';

describe('timing model', () => {
  it('uses the PARIS standard: 60 ms unit at 20 WPM', () => {
    expect(unitMsForWpm(20)).toBe(60);
    const m = timingModel({ wpm: 20 });
    expect(m).toEqual({ unitMs: 60, dot: 60, dash: 180, gap: 60, charGap: 180, wordGap: 420 });
    expect(wpmForUnitMs(60)).toBe(20);
  });

  it('makes PARIS exactly 50 units long', () => {
    // "PARIS " = 50 units: PARIS itself is 43 units plus a 7 unit word gap.
    expect(estimateDurationMs('PARIS', { wpm: 20 })).toBe(43 * 60);
    expect(estimateDurationMs('PARIS PARIS', { wpm: 20 })).toBe((43 + 7 + 43) * 60);
  });

  it('applies Farnsworth spacing (ARRL formula)', () => {
    const m = timingModel({ wpm: 18, farnsworthWpm: 5 });
    // ta = (60*18 - 37.2*5) / (5*18) s = 9.9333 s; charGap = 3ta/19, wordGap = 7ta/19
    const ta = ((60 * 18 - 37.2 * 5) / (5 * 18)) * 1000;
    expect(m.dot).toBe(67);
    expect(m.dash).toBe(200);
    expect(m.charGap).toBe(Math.round((3 * ta) / 19));
    expect(m.wordGap).toBe(Math.round((7 * ta) / 19));
    expect(m.charGap).toBe(1568);
  });

  it('ignores Farnsworth speeds at or above the character speed', () => {
    expect(timingModel({ wpm: 20, farnsworthWpm: 25 })).toEqual(timingModel({ wpm: 20 }));
  });

  it('rejects invalid speeds', () => {
    expect(() => timingModel({ wpm: 0 })).toThrow(RangeError);
    expect(() => timingModel({ wpm: Number.NaN })).toThrow(RangeError);
    expect(() => timingModel({ wpm: 20, farnsworthWpm: -1 })).toThrow(RangeError);
  });
});

describe('patterns', () => {
  it('builds a navigator.vibrate pattern for SOS at 20 WPM', () => {
    expect(patternFromText('SOS', { wpm: 20 })).toEqual([
      60, 60, 60, 60, 60, 180, 180, 60, 180, 60, 180, 180, 60, 60, 60, 60, 60,
    ]);
  });

  it('builds a timeline with absolute offsets', () => {
    const tl = timelineFromSymbols(encode('ET').symbols, { wpm: 20 });
    expect(tl).toEqual([
      { kind: 'on', ms: 60, startMs: 0, symbol: 'dot' },
      { kind: 'off', ms: 180, startMs: 60, symbol: 'charGap' },
      { kind: 'on', ms: 180, startMs: 240, symbol: 'dash' },
    ]);
  });

  it('merges stray gaps and trims leading and trailing gaps', () => {
    expect(patternFromSymbols(['wordGap', 'dot', 'gap', 'charGap', 'dash', 'gap'], { wpm: 20 })).toEqual([60, 240, 180]);
    expect(patternFromSymbols(['dot', 'dot'], { wpm: 20 })).toEqual([60, 60, 60]);
    expect(patternFromSymbols([], { wpm: 20 })).toEqual([]);
  });

  it('reports durations', () => {
    expect(durationOfSymbols(encode('E').symbols, { wpm: 10 })).toBe(120);
  });
});

describe('vibrationChunks', () => {
  it('returns a single chunk for short messages', () => {
    const symbols = encode('HI').symbols;
    const chunks = vibrationChunks(symbols, { wpm: 20 });
    expect(chunks).toEqual([{ pattern: patternFromSymbols(symbols, { wpm: 20 }), pauseAfterMs: 0 }]);
  });

  it('splits long messages on word gaps and stays within the entry limit', () => {
    const symbols = encode('THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG').symbols;
    const chunks = vibrationChunks(symbols, { wpm: 20 }, { maxEntries: 40, maxEntryMs: 10_000 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.pattern.length).toBeLessThanOrEqual(40);
      expect(c.pattern.length % 2).toBe(1);
    }
    for (const c of chunks.slice(0, -1)) expect(c.pauseAfterMs).toBe(420);
    expect(chunks[chunks.length - 1]?.pauseAfterMs).toBe(0);
  });

  it('clamps entries to the maximum entry length', () => {
    const chunks = vibrationChunks(encode('T').symbols, { wpm: 1 }, { maxEntries: 99, maxEntryMs: 1000 });
    expect(chunks).toEqual([{ pattern: [1000], pauseAfterMs: 0 }]);
  });

  it('rejects nonsense limits', () => {
    expect(() => vibrationChunks([], { wpm: 20 }, { maxEntries: 0, maxEntryMs: 10 })).toThrow(RangeError);
  });
});
