import { MORSE_TABLE, PROSIGNS, SHORTCUTS, isSupportedCharacter, lookupCode } from './alphabet.js';

/**
 * The five symbols of a Morse transmission. Elements are `dot` and `dash`;
 * `gap` separates elements inside one character, `charGap` separates
 * characters and `wordGap` separates words.
 */
export type MorseSymbol = 'dot' | 'dash' | 'gap' | 'charGap' | 'wordGap';

export const ELEMENT_SYMBOLS: readonly MorseSymbol[] = ['dot', 'dash'];
export const GAP_SYMBOLS: readonly MorseSymbol[] = ['gap', 'charGap', 'wordGap'];

export function isElement(symbol: MorseSymbol): symbol is 'dot' | 'dash' {
  return symbol === 'dot' || symbol === 'dash';
}

const TYPOGRAPHIC: Readonly<Record<string, string>> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2026': '.',
};

export interface NormalizeResult {
  /** Uppercase text containing only supported characters and single spaces. */
  text: string;
  /** Characters that could not be represented in Morse, in input order. */
  dropped: string[];
}

/**
 * Normalize free text for Morse delivery.
 *
 * Policy (explicit and deterministic):
 *  - letters are uppercased, diacritics are stripped (e -> E for accented e);
 *  - curly quotes and long dashes map to their ASCII equivalents;
 *  - any whitespace run becomes one space; leading and trailing spaces go;
 *  - every other unsupported character is dropped and reported in `dropped`.
 *
 * The output is never longer than the input (each input code point maps to
 * at most one output character), and normalizing twice changes nothing.
 */
export function normalizeTextDetailed(input: string): NormalizeResult {
  const out: string[] = [];
  const dropped: string[] = [];
  let pendingSpace = false;
  for (const ch of input) {
    if (/\s/u.test(ch)) {
      pendingSpace = out.length > 0;
      continue;
    }
    const mapped = mapCharacter(ch);
    if (mapped === null) {
      dropped.push(ch);
      continue;
    }
    if (pendingSpace) out.push(' ');
    pendingSpace = false;
    out.push(mapped);
  }
  return { text: out.join(''), dropped };
}

/** Normalize free text and return only the normalized string. */
export function normalizeText(input: string): string {
  return normalizeTextDetailed(input).text;
}

function mapCharacter(ch: string): string | null {
  const typographic = TYPOGRAPHIC[ch];
  if (typographic !== undefined) return typographic;
  const upper = ch.toUpperCase();
  if (upper.length === 1 && isSupportedCharacter(upper)) return upper;
  const stripped = ch.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
  if (stripped.length === 1 && isSupportedCharacter(stripped)) return stripped;
  return null;
}

export interface EncodeResult {
  /** Symbol stream: elements separated by gaps, never starting or ending with a gap. */
  symbols: MorseSymbol[];
  /** Morse string: '.' and '-', characters separated by ' ', words by ' / '. */
  morse: string;
  /** The normalized text that was actually encoded. */
  normalized: string;
  /** Characters dropped during normalization. */
  dropped: string[];
}

const TOKEN_PATTERN = /<([A-Z]+)>/y;

interface Token {
  /** Morse code for this character, prosign or shortcut. */
  code: string;
}

/**
 * Encode text to Morse. Prosigns and shortcuts can be embedded as `<AR>`,
 * `<SOS>`, `<YES>` and are sent as one unbroken code. Unknown `<...>` tokens
 * are treated as plain characters (so `<` and `>` are dropped as unsupported).
 */
export function encode(text: string): EncodeResult {
  const words = splitTokens(text);
  const symbols: MorseSymbol[] = [];
  const morseWords: string[] = [];
  const normalizedWords: string[] = [];
  const dropped: string[] = [];

  for (const raw of words) {
    const tokens: Token[] = [];
    let normalizedWord = '';
    let i = 0;
    while (i < raw.length) {
      TOKEN_PATTERN.lastIndex = i;
      const match = TOKEN_PATTERN.exec(raw);
      const name = match?.[1];
      const special = name === undefined ? undefined : (PROSIGNS[name] ?? SHORTCUTS[name]);
      if (match !== null && special !== undefined) {
        tokens.push({ code: special });
        normalizedWord += match[0];
        i += match[0].length;
        continue;
      }
      const ch = String.fromCodePoint(raw.codePointAt(i) ?? 0);
      i += ch.length;
      const normalized = normalizeTextDetailed(ch);
      dropped.push(...normalized.dropped);
      const mapped = normalized.text;
      if (mapped === '') continue;
      const code = MORSE_TABLE[mapped];
      if (code === undefined) {
        dropped.push(ch);
        continue;
      }
      tokens.push({ code });
      normalizedWord += mapped;
    }
    if (tokens.length === 0) continue;

    if (symbols.length > 0) symbols.push('wordGap');
    tokens.forEach((token, index) => {
      if (index > 0) symbols.push('charGap');
      appendCode(symbols, token.code);
    });
    morseWords.push(tokens.map((t) => t.code).join(' '));
    normalizedWords.push(normalizedWord);
  }

  return {
    symbols,
    morse: morseWords.join(' / '),
    normalized: normalizedWords.join(' '),
    dropped,
  };
}

function splitTokens(text: string): string[] {
  return text.split(/\s+/u).filter((w) => w.length > 0);
}

function appendCode(symbols: MorseSymbol[], code: string): void {
  for (let i = 0; i < code.length; i += 1) {
    if (i > 0) symbols.push('gap');
    symbols.push(code[i] === '-' ? 'dash' : 'dot');
  }
}

/** Convert a symbol stream back to a Morse string ('.', '-', ' ', ' / '). */
export function toMorseString(symbols: readonly MorseSymbol[]): string {
  let out = '';
  for (const symbol of symbols) {
    switch (symbol) {
      case 'dot':
        out += '.';
        break;
      case 'dash':
        out += '-';
        break;
      case 'gap':
        break;
      case 'charGap':
        out += ' ';
        break;
      case 'wordGap':
        out += ' / ';
        break;
    }
  }
  return out;
}

/** Convert a Morse string to a symbol stream. Characters other than '.', '-', ' ', '/' are ignored. */
export function symbolsFromMorse(morse: string): MorseSymbol[] {
  const symbols: MorseSymbol[] = [];
  const words = morse
    .split('/')
    .map((w) => w.trim().split(/\s+/u).filter((c) => /^[.-]+$/.test(c)))
    .filter((w) => w.length > 0);
  words.forEach((codes, wi) => {
    if (wi > 0) symbols.push('wordGap');
    codes.forEach((code, ci) => {
      if (ci > 0) symbols.push('charGap');
      appendCode(symbols, code);
    });
  });
  return symbols;
}

export interface DecodeOptions {
  /** Decode Knock Twice shortcut codes to whole words (default true). */
  shortcuts?: boolean;
}

export interface DecodeResult {
  text: string;
  /** Codes that matched nothing and were dropped, in input order. */
  unknown: string[];
  /** Number of error prosigns (eight or more dots) applied as backspace. */
  erasures: number;
}

/**
 * Decode a Morse string. Words are separated by '/', characters by
 * whitespace. Unknown codes are dropped and reported. An error prosign
 * (eight or more dots) erases the previous character.
 */
export function decode(morse: string, options: DecodeOptions = {}): DecodeResult {
  const unknown: string[] = [];
  let erasures = 0;
  const words: string[][] = [];
  for (const rawWord of morse.split('/')) {
    const codes = rawWord.trim().split(/\s+/u).filter((c) => c.length > 0);
    if (codes.length === 0) continue;
    const word: string[] = [];
    words.push(word);
    for (const code of codes) {
      if (!/^[.-]+$/.test(code)) {
        unknown.push(code);
        continue;
      }
      const meaning = lookupCode(code, options);
      switch (meaning.kind) {
        case 'char':
        case 'prosign':
        case 'shortcut':
          word.push(meaning.value);
          break;
        case 'error':
          erasures += 1;
          eraseLast(words);
          break;
        case 'unknown':
          unknown.push(meaning.code);
          break;
      }
    }
  }
  const text = words
    .map((w) => w.join(''))
    .filter((w) => w.length > 0)
    .join(' ');
  return { text, unknown, erasures };
}

function eraseLast(words: string[][]): void {
  for (let i = words.length - 1; i >= 0; i -= 1) {
    const word = words[i];
    if (word !== undefined && word.length > 0) {
      word.pop();
      return;
    }
  }
}

/** Morse code for a single supported character, or undefined. */
export function codeFor(ch: string): string | undefined {
  return MORSE_TABLE[ch.toUpperCase()];
}
