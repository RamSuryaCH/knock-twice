import { normalizeText } from './codec.js';
import { QUICK_PHRASES, WORD_LIST } from './wordlist.js';

/**
 * Deterministic prefix prediction. Every Morse letter costs a deafblind
 * tapper several seconds, so completing "WAT" to "WATER" after three letters
 * saves real effort. Ranking is fixed (built-in frequency order, with words
 * the user has used before boosted), so the same input always gives the same
 * suggestions and a user can learn their positions by feel.
 */

export interface PredictOptions {
  /** Maximum number of results (default 5, max 50). */
  limit?: number;
}

export interface Predictor {
  /** Words starting with `prefix`, best first. */
  predictWords(prefix: string, options?: PredictOptions): string[];
  /** Quick phrases starting with `prefix` (whole-phrase prefix match), best first. */
  predictPhrases(prefix: string, options?: PredictOptions): string[];
  /** Record that the user sent `text`, boosting its words in future results. */
  learn(text: string): void;
}

export interface PredictorOptions {
  /** Extra words, ranked after learned words but before the built-in list. */
  extraWords?: readonly string[];
  /** Replace the built-in vocabulary. */
  words?: readonly string[];
  /** Replace the built-in quick phrases. */
  phrases?: readonly string[];
}

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 50;

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.max(0, Math.min(MAX_LIMIT, Math.floor(limit)));
}

/** Normalize a prefix: uppercase Morse-safe text, no surrounding spaces. */
export function normalizePrefix(prefix: string): string {
  return normalizeText(prefix);
}

/** The last (possibly partial) word of `text`, normalized. */
export function currentWordPrefix(text: string): string {
  if (/\s$/u.test(text)) return '';
  const normalized = normalizeText(text);
  const words = normalized.split(' ');
  return words[words.length - 1] ?? '';
}

export function createPredictor(options: PredictorOptions = {}): Predictor {
  const base = dedupe((options.words ?? WORD_LIST).map(normalizeText).filter((w) => w !== '' && !w.includes(' ')));
  const extra = dedupe((options.extraWords ?? []).map(normalizeText).filter((w) => w !== '' && !w.includes(' ')));
  const phrases = dedupe((options.phrases ?? QUICK_PHRASES).map(normalizeText).filter((p) => p !== ''));
  const learned = new Map<string, { count: number; last: number }>();
  let clock = 0;

  const ranked = (): string[] => {
    const learnedWords = [...learned.entries()]
      .sort((a, b) => b[1].count - a[1].count || b[1].last - a[1].last || compare(a[0], b[0]))
      .map(([w]) => w);
    return dedupe([...learnedWords, ...extra, ...base]);
  };

  return {
    predictWords(prefix, opts) {
      const limit = clampLimit(opts?.limit);
      const p = normalizePrefix(prefix);
      if (p.includes(' ')) return [];
      const out: string[] = [];
      for (const word of ranked()) {
        if (out.length >= limit) break;
        if (word.startsWith(p) && word !== p) out.push(word);
      }
      if (out.length < limit && p !== '' && !out.includes(p) && ranked().includes(p)) {
        // An exact match is still useful (confirms the word) but ranks last.
        out.push(p);
      }
      return out;
    },
    predictPhrases(prefix, opts) {
      const limit = clampLimit(opts?.limit);
      const p = normalizePrefix(prefix);
      return phrases.filter((phrase) => phrase.startsWith(p)).slice(0, limit);
    },
    learn(text) {
      for (const word of normalizeText(text).split(' ')) {
        if (word === '') continue;
        clock += 1;
        const entry = learned.get(word);
        learned.set(word, { count: (entry?.count ?? 0) + 1, last: clock });
      }
    },
  };
}

function dedupe(words: readonly string[]): string[] {
  return [...new Set(words)];
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const DEFAULT_PREDICTOR = createPredictor();

/** Predict words from the built-in vocabulary (stateless). */
export function predictWords(prefix: string, options?: PredictOptions): string[] {
  return DEFAULT_PREDICTOR.predictWords(prefix, options);
}

/** Predict quick phrases from the built-in list (stateless). */
export function predictPhrases(prefix: string, options?: PredictOptions): string[] {
  return DEFAULT_PREDICTOR.predictPhrases(prefix, options);
}
