import { describe, expect, it } from 'vitest';
import { createPredictor, currentWordPrefix, predictPhrases, predictWords } from '../../src/predict.js';
import { QUICK_PHRASES, WORD_LIST } from '../../src/wordlist.js';
import { encode } from '../../src/codec.js';

describe('word list', () => {
  it('has 500 to 1000 unique, Morse-encodable words', () => {
    expect(WORD_LIST.length).toBeGreaterThanOrEqual(500);
    expect(WORD_LIST.length).toBeLessThanOrEqual(1000);
    expect(new Set(WORD_LIST).size).toBe(WORD_LIST.length);
    for (const w of WORD_LIST) expect(encode(w).dropped).toEqual([]);
  });

  it('ranks the most needed words first', () => {
    expect(WORD_LIST.slice(0, 16)).toEqual(expect.arrayContaining(['YES', 'NO', 'HELP', 'WATER']));
  });

  it('ships quick phrases that are all encodable', () => {
    expect(QUICK_PHRASES.length).toBeGreaterThanOrEqual(20);
    for (const p of QUICK_PHRASES) expect(encode(p).dropped).toEqual([]);
  });
});

describe('predictWords', () => {
  it('completes by frequency order', () => {
    expect(predictWords('wa', { limit: 3 })).toEqual(['WATER', 'WANT', 'WAIT']);
    expect(predictWords('he', { limit: 2 })).toEqual(['HELP', 'HERE']);
  });

  it('offers an exact match last as confirmation', () => {
    const r = predictWords('water', { limit: 5 });
    expect(r[r.length - 1]).toBe('WATER');
  });

  it('returns the top words for an empty prefix and nothing for unknown prefixes', () => {
    expect(predictWords('', { limit: 3 })).toEqual(['I', 'YOU', 'THE']);
    expect(predictWords('zzzq')).toEqual([]);
  });

  it('respects limits', () => {
    expect(predictWords('s', { limit: 0 })).toEqual([]);
    expect(predictWords('s', { limit: 500 }).length).toBeLessThanOrEqual(50);
    expect(predictWords('s')).toHaveLength(5);
  });

  it('is deterministic', () => {
    expect(predictWords('t', { limit: 10 })).toEqual(predictWords('t', { limit: 10 }));
  });
});

describe('createPredictor', () => {
  it('boosts learned words above the built-in ranking', () => {
    const p = createPredictor();
    expect(p.predictWords('wa', { limit: 1 })).toEqual(['WATER']);
    p.learn('walk walk wardrobe');
    expect(p.predictWords('wa', { limit: 3 })).toEqual(['WALK', 'WARDROBE', 'WATER']);
  });

  it('accepts extra vocabulary such as names', () => {
    const p = createPredictor({ extraWords: ['Priya', 'Ravi'] });
    expect(p.predictWords('pr', { limit: 1 })).toEqual(['PRIYA']);
  });
});

describe('phrases and helpers', () => {
  it('predicts quick phrases by prefix', () => {
    expect(predictPhrases('i need')).toEqual(['I NEED HELP', 'I NEED WATER', 'I NEED THE TOILET']);
  });

  it('extracts the word being typed', () => {
    expect(currentWordPrefix('i need wa')).toBe('WA');
    expect(currentWordPrefix('i need ')).toBe('');
    expect(currentWordPrefix('')).toBe('');
  });
});
