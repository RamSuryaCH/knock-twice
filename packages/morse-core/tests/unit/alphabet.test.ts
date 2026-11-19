import { describe, expect, it } from 'vitest';
import {
  MORSE_TABLE,
  PROSIGNS,
  SHORTCUTS,
  REVERSE_TABLE,
  isErrorCode,
  lookupCode,
  SUPPORTED_CHARACTERS,
} from '../../src/alphabet.js';

describe('alphabet', () => {
  it('covers A-Z, 0-9 and the ITU punctuation set', () => {
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') expect(MORSE_TABLE[ch]).toBeDefined();
    for (const ch of `.,?'!/()&:;=+-_"$@`) expect(MORSE_TABLE[ch]).toBeDefined();
    expect(SUPPORTED_CHARACTERS).toHaveLength(36 + 18);
  });

  it('uses only dots and dashes, and every character code is unique', () => {
    const codes = Object.values(MORSE_TABLE);
    for (const code of codes) expect(code).toMatch(/^[.-]+$/);
    expect(new Set(codes).size).toBe(codes.length);
    expect(REVERSE_TABLE.size).toBe(codes.length);
  });

  it('has the well-known codes', () => {
    expect(MORSE_TABLE.S).toBe('...');
    expect(MORSE_TABLE.O).toBe('---');
    expect(MORSE_TABLE.E).toBe('.');
    expect(MORSE_TABLE.T).toBe('-');
    expect(MORSE_TABLE['?']).toBe('..--..');
    expect(PROSIGNS.SOS).toBe('...---...');
    expect(PROSIGNS.AR).toBe('.-.-.');
    expect(PROSIGNS.SK).toBe('...-.-');
  });

  it('shortcut codes never collide with characters, prosigns, each other, or the error code', () => {
    const taken = new Set([...Object.values(MORSE_TABLE), ...Object.values(PROSIGNS)]);
    const shortcutCodes = Object.values(SHORTCUTS);
    expect(new Set(shortcutCodes).size).toBe(shortcutCodes.length);
    for (const code of shortcutCodes) {
      expect(taken.has(code)).toBe(false);
      expect(isErrorCode(code)).toBe(false);
    }
    expect(Object.keys(SHORTCUTS)).toEqual(expect.arrayContaining(['YES', 'NO', 'HELP', 'WATER']));
  });

  it('resolves codes with character priority over prosigns', () => {
    expect(lookupCode('.-.-.')).toEqual({ kind: 'char', value: '+' });
    expect(lookupCode('...---...')).toEqual({ kind: 'prosign', value: 'SOS' });
    expect(lookupCode('.-.-')).toEqual({ kind: 'shortcut', value: 'YES' });
    expect(lookupCode('.-.-', { shortcuts: false })).toEqual({ kind: 'unknown', code: '.-.-' });
    expect(lookupCode('........')).toEqual({ kind: 'error' });
    expect(lookupCode('...........')).toEqual({ kind: 'error' });
    expect(lookupCode('.......')).toEqual({ kind: 'unknown', code: '.......' });
  });
});
