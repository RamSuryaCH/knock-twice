import { normalizeText } from './codec.js';
import type { TimingOptions } from './timing.js';
import { estimateDurationMs } from './timing.js';

/**
 * Deterministic phrase compression for Morse delivery.
 *
 * Spoken sentences are long and Morse is slow: "Could you please wait for me
 * um just a minute" takes over a minute to feel at 10 WPM. Telegraph and
 * radio operators solved this a century ago with abbreviations. This module
 * resurrects that craft as plain rules:
 *
 *  - `standard`: drop spoken fillers (UM, UH, YOU KNOW, ...) and apply
 *    well-known abbreviations (PLEASE -> PLS, THANKS -> THX, YOU -> U,
 *    SEE YOU LATER -> CUL, ...).
 *  - `telegraphese`: standard plus dropping articles (A, AN, THE) and
 *    sentence punctuation, like a 1900s telegram.
 *  - `qCodes`: optionally map radio phrases to Q-codes (WHERE ARE YOU -> QTH?).
 *
 * Guarantees (property tested): the output is never longer than the input,
 * and compressing twice gives the same result as compressing once (rules are
 * applied until nothing changes).
 */

export type CompressionMode = 'standard' | 'telegraphese';

export interface CompressOptions {
  mode?: CompressionMode;
  qCodes?: boolean;
  /** Speed used for the send-time estimate (default 12 WPM). */
  timing?: TimingOptions;
}

export interface CompressResult {
  /** Compressed, normalized text ready for Morse. */
  text: string;
  /** Input after normalization only. */
  original: string;
  /** Characters saved versus the normalized input. */
  savedChars: number;
  /** Estimated send time of `text` in ms. */
  estimatedMs: number;
  /** Estimated send time of `original` in ms. */
  originalEstimatedMs: number;
  /** Names of the rules that fired, in first-fired order. */
  applied: string[];
}

export interface CompressionRule {
  /** Words to match, uppercase. */
  match: readonly string[];
  /** Replacement ('' removes the words). Always shorter than the match. */
  replace: string;
}

function rule(match: string, replace: string): CompressionRule {
  return { match: match.split(' '), replace };
}

/** Spoken fillers that carry no meaning in a typed message. */
export const FILLER_RULES: readonly CompressionRule[] = Object.freeze([
  rule('YOU KNOW', ''),
  rule('I MEAN', ''),
  rule('KIND OF', ''),
  rule('SORT OF', ''),
  rule('UM', ''),
  rule('UMM', ''),
  rule('UH', ''),
  rule('UHM', ''),
  rule('ER', ''),
  rule('ERM', ''),
  rule('HMM', ''),
  rule('BASICALLY', ''),
  rule('ACTUALLY', ''),
  rule('LITERALLY', ''),
  rule('JUST', ''),
  rule('REALLY', ''),
]);

/** Abbreviations every Morse user knows. Longest phrases first. */
export const ABBREVIATION_RULES: readonly CompressionRule[] = Object.freeze([
  rule('SEE YOU LATER', 'CUL'),
  rule('SEE YOU', 'CU'),
  rule('THANK YOU', 'TU'),
  rule('AS SOON AS POSSIBLE', 'ASAP'),
  rule('BY THE WAY', 'BTW'),
  rule('I DO NOT KNOW', 'IDK'),
  rule("I DON'T KNOW", 'IDK'),
  rule('PLEASE', 'PLS'),
  rule('THANKS', 'THX'),
  rule('OKAY', 'OK'),
  rule('YOU', 'U'),
  rule('YOUR', 'UR'),
  rule("YOU'RE", 'UR'),
  rule('ARE', 'R'),
  rule('BEFORE', 'B4'),
  rule('TOMORROW', 'TMRW'),
  rule('TONIGHT', 'TNITE'),
  rule('MESSAGE', 'MSG'),
  rule('MINUTES', 'MINS'),
  rule('MINUTE', 'MIN'),
  rule('HOURS', 'HRS'),
  rule('HOUR', 'HR'),
  rule('SECONDS', 'SECS'),
  rule('SECOND', 'SEC'),
  rule('DOCTOR', 'DR'),
  rule('APPOINTMENT', 'APPT'),
  rule('MEDICINE', 'MED'),
  rule('MEDICATION', 'MEDS'),
  rule('ABOUT', 'ABT'),
  rule('PEOPLE', 'PPL'),
  rule('BECAUSE', 'BC'),
  rule('WITHOUT', 'W/O'),
  rule('AND', '&'),
  rule('EVERYONE', 'ALL'),
  rule('PROBABLY', 'PROB'),
  rule('INFORMATION', 'INFO'),
  rule('BIRTHDAY', 'BDAY'),
  rule('LOVE', 'LUV'),
  rule('THOUGH', 'THO'),
  rule('THROUGH', 'THRU'),
  rule('NIGHT', 'NITE'),
]);

/** Optional radio Q-codes. */
export const Q_CODE_RULES: readonly CompressionRule[] = Object.freeze([
  rule('WHERE ARE YOU', 'QTH?'),
  rule('WHAT IS YOUR LOCATION', 'QTH?'),
  rule('PLEASE WAIT', 'QRX'),
  rule('STAND BY', 'QRX'),
  rule('SLOW DOWN', 'QRS'),
  rule('SEND SLOWER', 'QRS'),
  rule('SPEED UP', 'QRQ'),
  rule('SEND FASTER', 'QRQ'),
  rule('I AM BUSY', 'QRL'),
]);

/** Telegram style: articles go. */
export const TELEGRAPHESE_RULES: readonly CompressionRule[] = Object.freeze([rule('THE', ''), rule('AN', ''), rule('A', '')]);

const EDGE_PUNCTUATION = /^([.,?!;:"()]*)(.*?)([.,?!;:"()]*)$/su;

interface Token {
  lead: string;
  core: string;
  trail: string;
}

function splitToken(token: string): Token {
  const m = EDGE_PUNCTUATION.exec(token);
  if (m === null) return { lead: '', core: token, trail: '' };
  return { lead: m[1] ?? '', core: m[2] ?? '', trail: m[3] ?? '' };
}

function joinToken(t: Token): string {
  return t.lead + t.core + t.trail;
}

function ruleName(r: CompressionRule): string {
  return r.replace === '' ? `drop:${r.match.join(' ')}` : `${r.match.join(' ')}->${r.replace}`;
}

/** Apply one rule everywhere it matches. Returns null when nothing matched. */
function applyRule(tokens: Token[], r: CompressionRule): Token[] | null {
  const n = r.match.length;
  const out: Token[] = [];
  let changed = false;
  let i = 0;
  while (i < tokens.length) {
    if (matchesAt(tokens, i, r)) {
      const first = tokens[i] as Token;
      const last = tokens[i + n - 1] as Token;
      changed = true;
      if (r.replace !== '') {
        const trail = last.trail.startsWith(r.replace.slice(-1)) ? last.trail.slice(1) : last.trail;
        out.push({ lead: first.lead, core: r.replace, trail });
      } else {
        // Keep punctuation without duplicating it: a removed word's trailing
        // mark moves to the previous word (if it has none), and its leading
        // mark moves to the next word. At the very start of the text, a
        // trailing comma-like mark is simply dropped; '?' is kept.
        const prev = out[out.length - 1];
        if (last.trail !== '') {
          if (prev !== undefined) {
            if (prev.trail === '') prev.trail = last.trail;
          } else if (last.trail.includes('?')) {
            out.push({ lead: '', core: '', trail: '?' });
          }
        }
        if (first.lead !== '') {
          const next = tokens[i + n];
          if (next !== undefined) {
            tokens[i + n] = { ...next, lead: first.lead + next.lead };
          } else if (prev !== undefined && prev.trail === '') {
            prev.trail = first.lead;
          }
        }
      }
      i += n;
    } else {
      out.push({ ...(tokens[i] as Token) });
      i += 1;
    }
  }
  return changed ? out : null;
}

function matchesAt(tokens: readonly Token[], i: number, r: CompressionRule): boolean {
  const n = r.match.length;
  if (i + n > tokens.length) return false;
  for (let k = 0; k < n; k += 1) {
    const t = tokens[i + k] as Token;
    if (t.core !== r.match[k]) return false;
    if (k > 0 && t.lead !== '') return false;
    if (k < n - 1 && t.trail !== '') return false;
  }
  return true;
}

/** Remove sentence punctuation except between digits (keeps 3.5 and 1,000). */
function stripPunctuation(text: string): string {
  return text.replace(/[.,!;:]/gu, (ch, offset: number, whole: string) => {
    const before = whole[offset - 1] ?? '';
    const after = whole[offset + 1] ?? '';
    return /\d/u.test(before) && /\d/u.test(after) ? ch : '';
  });
}

function render(tokens: readonly Token[]): string {
  return normalizeText(tokens.map(joinToken).join(' '));
}

const MAX_PASSES = 32;

/** Compress text for Morse delivery. Deterministic, idempotent, never longer. */
export function compress(input: string, options: CompressOptions = {}): CompressResult {
  const mode = options.mode ?? 'standard';
  const timing = options.timing ?? { wpm: 12 };
  const original = normalizeText(input);

  const rules: CompressionRule[] = [
    ...(options.qCodes === true ? Q_CODE_RULES : []),
    ...FILLER_RULES,
    ...ABBREVIATION_RULES,
    ...(mode === 'telegraphese' ? TELEGRAPHESE_RULES : []),
  ];

  const applied: string[] = [];
  let text = original;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let tokens = text === '' ? [] : text.split(' ').map(splitToken);
    for (const r of rules) {
      const next = applyRule(tokens, r);
      if (next !== null) {
        tokens = next;
        const name = ruleName(r);
        if (!applied.includes(name)) applied.push(name);
      }
    }
    let next = render(tokens);
    if (mode === 'telegraphese') next = normalizeText(stripPunctuation(next));
    if (next === text) break;
    text = next;
  }

  return {
    text,
    original,
    savedChars: original.length - text.length,
    estimatedMs: estimateDurationMs(text, timing),
    originalEstimatedMs: estimateDurationMs(original, timing),
    applied,
  };
}
