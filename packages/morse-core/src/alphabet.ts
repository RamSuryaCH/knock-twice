/**
 * Morse alphabets.
 *
 * Codes are written with '.' for a dot (dit) and '-' for a dash (dah).
 *
 * Three tables live here:
 *  - MORSE_TABLE: the ITU-R M.1677-1 characters (letters, digits, punctuation).
 *  - PROSIGNS: procedural signals sent as one run of elements without
 *    inter-character gaps. In text they are written as `<AR>`, `<SK>`, ...
 *  - SHORTCUTS: a Knock Twice extension. Short codes that ITU leaves unused
 *    are mapped to whole words a deafblind user needs constantly (YES, NO,
 *    HELP, WATER, ...). One knock pattern, one word. In text they are written
 *    as `<YES>`, `<NO>`, ...
 */

export const MORSE_TABLE: Readonly<Record<string, string>> = Object.freeze({
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
  '.': '.-.-.-',
  ',': '--..--',
  '?': '..--..',
  "'": '.----.',
  '!': '-.-.--',
  '/': '-..-.',
  '(': '-.--.',
  ')': '-.--.-',
  '&': '.-...',
  ':': '---...',
  ';': '-.-.-.',
  '=': '-...-',
  '+': '.-.-.',
  '-': '-....-',
  _: '..--.-',
  '"': '.-..-.',
  $: '...-..-',
  '@': '.--.-.',
});

/**
 * Prosigns. Note that AR shares its code with '+' and BT with '=': when
 * decoding, the character table wins, so '.-.-.' decodes to '+'.
 * SOS has no character equivalent and decodes to the word "SOS".
 */
export const PROSIGNS: Readonly<Record<string, string>> = Object.freeze({
  AR: '.-.-.',
  SK: '...-.-',
  BT: '-...-',
  SOS: '...---...',
});

/**
 * Knock Twice shortcut extension table. Every code here is unused by the ITU
 * table and by the prosigns above (enforced by a unit test), so a shortcut can
 * never be confused with a letter.
 */
export const SHORTCUTS: Readonly<Record<string, string>> = Object.freeze({
  YES: '.-.-',
  NO: '---.',
  HELP: '..--',
  WATER: '----',
  LOVE: '.-..-',
  PAIN: '--..-',
  REPEAT: '..--.',
});

/**
 * The error prosign: eight dots. Any run of eight or more dots erases the
 * previous character.
 */
export const ERROR_MIN_DOTS = 8;

/** Characters the codec can encode (letters, digits, punctuation). */
export const SUPPORTED_CHARACTERS: readonly string[] = Object.freeze(Object.keys(MORSE_TABLE));

const SUPPORTED_SET: ReadonlySet<string> = new Set(SUPPORTED_CHARACTERS);

export function isSupportedCharacter(ch: string): boolean {
  return SUPPORTED_SET.has(ch);
}

/** Reverse lookup: Morse code to character. */
export const REVERSE_TABLE: ReadonlyMap<string, string> = new Map(
  Object.entries(MORSE_TABLE).map(([ch, code]) => [code, ch] as const),
);

/** Reverse lookup for codes that only exist as prosigns (currently SOS). */
export const REVERSE_PROSIGNS: ReadonlyMap<string, string> = new Map(
  Object.entries(PROSIGNS)
    .filter(([, code]) => !REVERSE_TABLE.has(code))
    .map(([name, code]) => [code, name] as const),
);

/** Reverse lookup for shortcut codes. */
export const REVERSE_SHORTCUTS: ReadonlyMap<string, string> = new Map(
  Object.entries(SHORTCUTS).map(([word, code]) => [code, word] as const),
);

/** True when `code` is the error prosign (eight or more dots, nothing else). */
export function isErrorCode(code: string): boolean {
  return code.length >= ERROR_MIN_DOTS && /^\.+$/.test(code);
}

export type CodeMeaning =
  | { kind: 'char'; value: string }
  | { kind: 'prosign'; value: string }
  | { kind: 'shortcut'; value: string }
  | { kind: 'error' }
  | { kind: 'unknown'; code: string };

/**
 * Resolve a single Morse code (no spaces) to its meaning. Priority:
 * character, then prosign-only code, then shortcut, then error prosign.
 */
export function lookupCode(code: string, options: { shortcuts?: boolean } = {}): CodeMeaning {
  const ch = REVERSE_TABLE.get(code);
  if (ch !== undefined) return { kind: 'char', value: ch };
  const prosign = REVERSE_PROSIGNS.get(code);
  if (prosign !== undefined) return { kind: 'prosign', value: prosign };
  if (options.shortcuts !== false) {
    const word = REVERSE_SHORTCUTS.get(code);
    if (word !== undefined) return { kind: 'shortcut', value: word };
  }
  if (isErrorCode(code)) return { kind: 'error' };
  return { kind: 'unknown', code };
}
