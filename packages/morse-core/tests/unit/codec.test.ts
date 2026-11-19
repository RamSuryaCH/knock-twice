import { describe, expect, it } from 'vitest';
import {
  decode,
  encode,
  normalizeText,
  normalizeTextDetailed,
  symbolsFromMorse,
  toMorseString,
} from '../../src/codec.js';

describe('normalizeText', () => {
  it('uppercases, collapses whitespace and trims', () => {
    expect(normalizeText('  hello \n\t world  ')).toBe('HELLO WORLD');
  });

  it('strips diacritics and maps typographic punctuation', () => {
    expect(normalizeText('Caf\u00e9 \u201Cna\u00efve\u201D \u2014 it\u2019s')).toBe('CAFE "NAIVE" - IT\'S');
  });

  it('drops and reports unsupported characters', () => {
    const r = normalizeTextDetailed('hi # there \u{1F47B} ok');
    expect(r.text).toBe('HI THERE OK');
    expect(r.dropped).toEqual(['#', '\u{1F47B}']);
  });

  it('does not let a dropped word create a double space', () => {
    expect(normalizeText('a \u{1F47B} b')).toBe('A B');
    expect(normalizeText('\u{1F47B} a')).toBe('A');
  });
});

describe('encode', () => {
  it('encodes SOS as three letters', () => {
    const r = encode('sos');
    expect(r.morse).toBe('... --- ...');
    expect(r.normalized).toBe('SOS');
    expect(r.symbols).toEqual([
      'dot', 'gap', 'dot', 'gap', 'dot', 'charGap',
      'dash', 'gap', 'dash', 'gap', 'dash', 'charGap',
      'dot', 'gap', 'dot', 'gap', 'dot',
    ]);
  });

  it('encodes the SOS prosign as one unbroken code', () => {
    const r = encode('<SOS>');
    expect(r.morse).toBe('...---...');
    expect(r.symbols.includes('charGap')).toBe(false);
  });

  it('encodes shortcuts and prosigns inside text', () => {
    expect(encode('<YES> ok <AR>').morse).toBe('.-.- / --- -.- / .-.-.');
  });

  it('separates words with a word gap', () => {
    const r = encode('E T');
    expect(r.symbols).toEqual(['dot', 'wordGap', 'dash']);
    expect(r.morse).toBe('. / -');
  });

  it('reports dropped characters and skips empty words', () => {
    const r = encode('hi # there');
    expect(r.normalized).toBe('HI THERE');
    expect(r.dropped).toEqual(['#']);
    expect(r.morse).toBe('.... .. / - .... . .-. .');
  });

  it('returns empty output for empty input', () => {
    expect(encode('   ')).toEqual({ symbols: [], morse: '', normalized: '', dropped: [] });
  });
});

describe('decode', () => {
  it('decodes letters and words', () => {
    expect(decode('.... . .-.. .-.. --- / .-- --- .-. .-.. -..').text).toBe('HELLO WORLD');
  });

  it('decodes the SOS prosign', () => {
    expect(decode('...---...').text).toBe('SOS');
  });

  it('decodes shortcuts unless disabled', () => {
    expect(decode('.-.- / ..--').text).toBe('YES HELP');
    const off = decode('.-.-', { shortcuts: false });
    expect(off.text).toBe('');
    expect(off.unknown).toEqual(['.-.-']);
  });

  it('drops and reports unknown codes', () => {
    const r = decode('.... ......- ..');
    expect(r.text).toBe('HI');
    expect(r.unknown).toEqual(['......-']);
  });

  it('treats eight or more dots as backspace', () => {
    const r = decode('.... .. ........ ---');
    expect(r.text).toBe('HO');
    expect(r.erasures).toBe(1);
  });

  it('erases across a word boundary', () => {
    expect(decode('.. / ........').text).toBe('');
    expect(decode('.... .. / ........ / -').text).toBe('H T');
  });

  it('tolerates extra whitespace and empty words', () => {
    expect(decode('  ...   /  /  ---  ').text).toBe('S O');
  });
});

describe('symbol conversion', () => {
  it('round-trips symbols and morse strings', () => {
    const { symbols, morse } = encode('Knock twice!');
    expect(toMorseString(symbols)).toBe(morse);
    expect(symbolsFromMorse(morse)).toEqual(symbols);
  });
});
