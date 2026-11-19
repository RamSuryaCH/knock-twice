import { describe, expect, it } from 'vitest';
import {
  ABBREVIATION_RULES,
  FILLER_RULES,
  Q_CODE_RULES,
  TELEGRAPHESE_RULES,
  compress,
} from '../../src/compress.js';
import { encode } from '../../src/codec.js';
import { estimateDurationMs } from '../../src/timing.js';

describe('compress rules', () => {
  it('every replacement is strictly shorter and Morse-encodable', () => {
    for (const r of [...FILLER_RULES, ...ABBREVIATION_RULES, ...Q_CODE_RULES, ...TELEGRAPHESE_RULES]) {
      expect(r.replace.length).toBeLessThan(r.match.join(' ').length);
      expect(encode(r.replace).dropped).toEqual([]);
    }
  });

  it('every replacement is also faster to send than what it replaces', () => {
    for (const r of [...FILLER_RULES, ...ABBREVIATION_RULES, ...Q_CODE_RULES, ...TELEGRAPHESE_RULES]) {
      const replaced = estimateDurationMs(r.replace, { wpm: 20 });
      expect(replaced).toBeLessThan(estimateDurationMs(r.match.join(' '), { wpm: 20 }));
    }
  });
});

describe('compress', () => {
  it('drops fillers and abbreviates', () => {
    const r = compress('Um, could you please wait for me, you know, just a minute?');
    expect(r.text).toBe('COULD U PLS WAIT FOR ME, A MIN?');
    expect(r.original).toBe('UM, COULD YOU PLEASE WAIT FOR ME, YOU KNOW, JUST A MINUTE?');
    expect(r.savedChars).toBe(r.original.length - r.text.length);
    expect(r.estimatedMs).toBeLessThan(r.originalEstimatedMs);
    expect(r.applied).toEqual(expect.arrayContaining(['drop:UM', 'drop:YOU KNOW', 'PLEASE->PLS', 'YOU->U']));
  });

  it('uses classic sign-offs', () => {
    expect(compress('Thank you, see you later!').text).toBe('TU, CUL!');
    expect(compress('Thanks and good night').text).toBe('THX & GOOD NITE');
  });

  it('writes telegraphese: no articles, no sentence punctuation', () => {
    const r = compress('The doctor is coming. Take the medicine at 3.5 hours, please.', { mode: 'telegraphese' });
    expect(r.text).toBe('DR IS COMING TAKE MED AT 3.5 HRS PLS');
  });

  it('maps Q-codes only when asked', () => {
    expect(compress('Where are you?').text).toBe('WHERE R U?');
    expect(compress('Where are you?', { qCodes: true }).text).toBe('QTH?');
    expect(compress('please wait', { qCodes: true }).text).toBe('QRX');
  });

  it('leaves already compact text alone', () => {
    const r = compress('SOS');
    expect(r.text).toBe('SOS');
    expect(r.savedChars).toBe(0);
    expect(r.applied).toEqual([]);
  });

  it('handles empty and filler-only input', () => {
    expect(compress('').text).toBe('');
    expect(compress('um uh er').text).toBe('');
  });

  it('keeps punctuation attached when a filler is removed', () => {
    expect(compress('Hello um, there').text).toBe('HELLO, THERE');
  });

  it('estimates send time at the requested speed', () => {
    const slow = compress('hello', { timing: { wpm: 5 } });
    const fast = compress('hello', { timing: { wpm: 20 } });
    expect(slow.estimatedMs).toBe(fast.estimatedMs * 4);
  });
});
