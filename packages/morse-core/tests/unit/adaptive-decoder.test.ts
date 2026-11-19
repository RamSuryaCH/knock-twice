import { describe, expect, it } from 'vitest';
import { AdaptiveDecoder, decodeTaps } from '../../src/adaptive-decoder.js';
import type { DecoderEvent } from '../../src/adaptive-decoder.js';
import { seededJitter, synthesizeTaps } from '../helpers/taps.js';

function feed(decoder: AdaptiveDecoder, taps: ReadonlyArray<{ down: number; up: number }>): DecoderEvent[] {
  const events: DecoderEvent[] = [];
  for (const tap of taps) {
    events.push(...decoder.press(tap.down));
    events.push(...decoder.release(tap.up));
  }
  return events;
}

describe('AdaptiveDecoder', () => {
  it('learns a slow 5 WPM tapper (240 ms unit)', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 15 });
    feed(decoder, synthesizeTaps('PARIS', 5, { jitterAmount: 0.15, jitter: seededJitter(1) }));
    expect(decoder.unitMs).toBeGreaterThan(200);
    expect(decoder.unitMs).toBeLessThan(280);
    expect(decoder.wpm).toBeCloseTo(5, 0);
    const end = decoder.endMessage().find((e) => e.type === 'end');
    expect(end).toMatchObject({ type: 'end', text: 'PARIS' });
  });

  it('learns a fast 25 WPM tapper (48 ms unit)', () => {
    const taps = synthesizeTaps('KNOCK TWICE', 25, { jitterAmount: 0.15, jitter: seededJitter(2) });
    const decoder = new AdaptiveDecoder({ initialWpm: 10 });
    feed(decoder, taps);
    expect(decoder.wpm).toBeGreaterThan(22);
    expect(decoder.wpm).toBeLessThan(28);
    const end = decoder.endMessage().find((e) => e.type === 'end');
    expect(end).toMatchObject({ type: 'end', text: 'KNOCK TWICE' });
  });

  it('emits symbol, letter and word events as the tapper goes', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    const taps = synthesizeTaps('HI THERE', 20);
    const events = feed(decoder, taps);
    events.push(...decoder.endMessage());
    expect(events.filter((e) => e.type === 'symbol')).toHaveLength(taps.length);
    expect(events.filter((e) => e.type === 'letter').map((e) => (e.type === 'letter' ? e.char : ''))).toEqual([
      'H', 'I', 'T', 'H', 'E', 'R', 'E',
    ]);
    expect(events.filter((e) => e.type === 'word')).toEqual([{ type: 'word', word: 'HI' }]);
    expect(events[events.length - 1]).toMatchObject({ type: 'end', text: 'HI THERE' });
  });

  it('commits letters and words on tick once the pause is long enough', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    // E then T at 20 WPM (unit 60 ms) with a full word gap.
    decoder.press(0);
    decoder.release(60);
    expect(decoder.tick(100)).toEqual([]);
    expect(decoder.pendingCode).toBe('.');
    expect(decoder.tick(60 + 180)).toEqual([{ type: 'letter', char: 'E', code: '.' }]);
    expect(decoder.tick(60 + 420)).toEqual([{ type: 'word', word: 'E' }]);
    expect(decoder.text).toBe('E ');
  });

  it('treats eight dots as backspace', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    const events = feed(decoder, synthesizeTaps('HI', 20));
    // Add a char gap then eight dots, then a char gap and O.
    let t = (synthesizeTaps('HI', 20).at(-1)?.up ?? 0) + 180;
    for (let i = 0; i < 8; i += 1) {
      events.push(...decoder.press(t), ...decoder.release(t + 60));
      t += 120;
    }
    t += 120;
    for (let i = 0; i < 3; i += 1) {
      events.push(...decoder.press(t), ...decoder.release(t + 180));
      t += 240;
    }
    events.push(...decoder.endMessage());
    const backspace = events.find((e) => e.type === 'correction' && e.reason === 'backspace');
    expect(backspace).toEqual({ type: 'correction', reason: 'backspace', before: 'HI', after: 'H' });
    expect(events[events.length - 1]).toMatchObject({ type: 'end', text: 'HO' });
  });

  it('ends the message on a long hold and keeps the learned speed', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    const taps = synthesizeTaps('OK', 10);
    feed(decoder, taps);
    const last = taps.at(-1)?.up ?? 0;
    // Pressing after a letter-length pause commits the pending K.
    expect(decoder.press(last + 360)).toEqual([{ type: 'letter', char: 'K', code: '-.-' }]);
    expect(decoder.tick(last + 360 + 2000)).toContainEqual({ type: 'longHoldArmed' });
    const events = decoder.release(last + 360 + 2100);
    expect(events[events.length - 1]).toMatchObject({ type: 'end', text: 'OK' });
    expect(decoder.text).toBe('');
    expect(decoder.learnedUnit).toBeCloseTo(120, 0);
  });

  it('uses the learned speed to read an ambiguous next message', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    feed(decoder, synthesizeTaps('PARIS', 6));
    decoder.endMessage();
    // "TT" (dash, char gap, dash) is timing-identical to "I" at three times the speed.
    feed(decoder, synthesizeTaps('TT', 6, { startMs: 100_000 }));
    const end = decoder.endMessage().find((e) => e.type === 'end');
    expect(end).toMatchObject({ text: 'TT' });
  });

  it('uses gaps to tell an all-dash message apart', () => {
    // "MO" = -- --- : intra-letter gaps are a third of the press length.
    expect(decodeTaps(synthesizeTaps('MO', 8), { initialWpm: 25 })).toBe('MO');
  });

  it('recalibrates an early wrong guess and reports a correction', () => {
    // Starts believing 30 WPM; the slow tapper's first dots look like dashes.
    const decoder = new AdaptiveDecoder({ initialWpm: 30 });
    const events = feed(decoder, synthesizeTaps('EEE TEA', 6));
    events.push(...decoder.endMessage());
    expect(events.some((e) => e.type === 'correction' && e.reason === 'recalibration')).toBe(true);
    expect(events[events.length - 1]).toMatchObject({ type: 'end', text: 'EEE TEA' });
  });

  it('ignores contact bounce and out-of-order input', () => {
    const decoder = new AdaptiveDecoder({ initialWpm: 20 });
    expect(decoder.release(10)).toEqual([]);
    decoder.press(100);
    expect(decoder.press(102)).toEqual([]);
    expect(decoder.release(104)).toEqual([]);
    expect(decoder.isPressed).toBe(false);
    expect(decoder.pendingCode).toBe('');
    // Time never runs backwards: a stale timestamp is clamped to the latest one.
    decoder.press(50);
    expect(decoder.release(170)).toMatchObject([{ type: 'symbol', durationMs: 66 }]);
    expect(() => decoder.press(Number.NaN)).toThrow(RangeError);
  });

  it('decodes shortcut codes to whole words', () => {
    // YES = .-.-  as one letter
    const taps = [
      { down: 0, up: 60 },
      { down: 120, up: 300 },
      { down: 360, up: 420 },
      { down: 480, up: 660 },
    ];
    expect(decodeTaps(taps, { initialWpm: 20 })).toBe('YES');
    expect(decodeTaps(taps, { initialWpm: 20, shortcuts: false })).toBe('');
  });
});
