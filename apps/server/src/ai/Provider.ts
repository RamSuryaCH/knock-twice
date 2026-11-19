import { MAX_TEXT_LENGTH } from '@knock-twice/protocol';
import { normalizeTextDetailed } from '@knock-twice/morse-core';
import type { AiProvider as ProviderName } from '@knock-twice/protocol';
import type { Logger } from '../logger.js';

/**
 * AI provider abstraction. A provider shortens a sentence for Morse delivery
 * and predicts the word being keyed. Every model call is untrusted: the
 * resilient wrapper below bounds it with a timeout, validates the output,
 * and falls back to the deterministic morse-core engine on any problem.
 */

export type CompressMode = 'standard' | 'telegraphese';

export interface CompressOptions {
  mode: CompressMode;
  qCodes: boolean;
}

export interface CompressOutput {
  /** Morse-ready text (uppercase, encodable characters only). */
  text: string;
  /** Names of the rules or models that changed the text. */
  applied: string[];
}

export interface PredictOutput {
  words: string[];
  phrases: string[];
}

export interface Provider {
  readonly name: ProviderName;
  compress(text: string, options: CompressOptions, signal: AbortSignal): Promise<CompressOutput>;
  predict(prefix: string, context: string, limit: number, signal: AbortSignal): Promise<PredictOutput>;
}

export interface Resolved<T> {
  value: T;
  provider: ProviderName;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** Longest input sent to a model; longer text is truncated at a word. */
export const MAX_AI_INPUT = MAX_TEXT_LENGTH;

export function truncateAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return space > max / 2 ? cut.slice(0, space) : cut;
}

/** Words that flip the meaning of a sentence when dropped. */
const NEGATION_WORDS: ReadonlySet<string> = new Set([
  'NOT',
  'NO',
  'NEVER',
  'NONE',
  'NOTHING',
  'NOBODY',
  'NOWHERE',
  'NOR',
  'NEITHER',
  'NEG',
  'CANNOT',
  // Contractions as people type them without the apostrophe.
  'DONT',
  'CANT',
  'WONT',
  'ISNT',
  'ARENT',
  'WASNT',
  'WERENT',
  'DIDNT',
  'DOESNT',
  'HASNT',
  'HAVENT',
  'HADNT',
  'SHOULDNT',
  'WOULDNT',
  'COULDNT',
  'MUSTNT',
  'NEEDNT',
  'AINT',
  'SHANT',
]);

function words(normalized: string): string[] {
  return normalized.split(/[^A-Z0-9']+/).filter((w) => w !== '');
}

/** Number of negations: the words above plus any contraction ending in N'T. */
export function countNegations(normalized: string): number {
  let n = 0;
  for (const w of words(normalized)) {
    if (NEGATION_WORDS.has(w) || w.endsWith("N'T")) n += 1;
  }
  return n;
}

/** Digit runs in order of appearance ("ROOM 12 AT 3" gives ["12", "3"]). */
export function digitRuns(normalized: string): string[] {
  return normalized.match(/\d+/g) ?? [];
}

/**
 * True when the output has exactly the digit runs of the original, counted
 * with multiplicity: "12" can neither vanish nor turn into "1", and no
 * number can appear that the original did not contain ("TWO" becoming "3",
 * or even "2", is rejected and left to the deterministic rules).
 */
function sameNumbers(original: string, output: string): boolean {
  const counts = new Map<string, number>();
  for (const run of digitRuns(original)) counts.set(run, (counts.get(run) ?? 0) + 1);
  for (const run of digitRuns(output)) {
    const left = counts.get(run) ?? 0;
    if (left === 0) return false;
    counts.set(run, left - 1);
  }
  for (const left of counts.values()) if (left !== 0) return false;
  return true;
}

/**
 * Accept a model's compression only when it is a real improvement that is
 * safe to deliver: non-blank, fully encodable in Morse, not longer than the
 * deterministic baseline's input, and with its meaning intact. A dropped or
 * added NOT, or a changed number, is the worst failure for a reader who
 * cannot ask again, so the output must have exactly as many negations as
 * the input and exactly the same numbers. When in doubt the deterministic
 * rules answer instead.
 */
export function validateCompression(output: CompressOutput, originalNormalized: string): CompressOutput | null {
  const normalized = normalizeTextDetailed(output.text);
  if (normalized.text.trim() === '') return null;
  if (normalized.dropped.length > 0) return null;
  if (normalized.text.length > originalNormalized.length) return null;
  if (countNegations(normalized.text) !== countNegations(originalNormalized)) return null;
  if (!sameNumbers(originalNormalized, normalized.text)) return null;
  return { text: normalized.text, applied: output.applied.slice(0, 20).map((a) => a.slice(0, 100)) };
}

export function validatePrediction(output: PredictOutput, prefix: string, limit: number): PredictOutput {
  const upper = prefix.trim().toUpperCase();
  const seenWords = new Set<string>();
  const words: string[] = [];
  for (const raw of output.words) {
    const w = raw.trim().toUpperCase();
    if (!/^[A-Z0-9']{1,64}$/.test(w) || !w.startsWith(upper) || seenWords.has(w)) continue;
    seenWords.add(w);
    words.push(w);
    if (words.length >= limit) break;
  }
  const seenPhrases = new Set<string>();
  const phrases: string[] = [];
  for (const raw of output.phrases) {
    const n = normalizeTextDetailed(raw);
    const p = n.text.trim();
    if (p === '' || p.length > MAX_TEXT_LENGTH || n.dropped.length > 0 || seenPhrases.has(p)) continue;
    seenPhrases.add(p);
    phrases.push(p);
    if (phrases.length >= limit) break;
  }
  return { words, phrases };
}

export interface ResilientOptions {
  timeoutMs: number;
  /** Consecutive failures that open the circuit (skip the primary). */
  failureThreshold?: number;
  /** How long the circuit stays open before the primary is tried again. */
  cooldownMs?: number;
  /** How long an accepted model compression is reused. Default 10 minutes. */
  cacheTtlMs?: number;
  /** Most compressions kept for reuse. Default 500. */
  cacheSize?: number;
  now?: () => number;
}

/**
 * How a caller pays for a model call. `budget` is consulted only when the
 * model would really be called (a primary is configured, its circuit is
 * closed and the result is not cached); returning false answers from the
 * deterministic rules instead.
 */
export interface CompressCall {
  budget?: () => boolean;
}

export const DEFAULT_COMPRESS_CACHE_TTL_MS = 10 * 60_000;
export const DEFAULT_COMPRESS_CACHE_SIZE = 500;

/**
 * Wrap a primary provider (Bedrock) with timeouts, output validation, a
 * circuit breaker, and an always-available deterministic fallback.
 * `compress` and `predict` never reject.
 *
 * Accepted model compressions are cached by (text, mode, qCodes). The
 * Composer previews a draft through POST /api/compress with the reader's
 * settings, so the relay delivery that follows reuses the previewed output:
 * the reader feels exactly what the speaker reviewed, and the send does not
 * spend a second model call from the shared budget.
 */
export class ResilientProvider {
  private failures = 0;
  private openUntil = 0;
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly cacheTtlMs: number;
  private readonly cacheSize: number;
  private readonly now: () => number;
  private readonly cache = new Map<string, { value: CompressOutput; provider: ProviderName; expiresAt: number }>();

  constructor(
    private readonly primary: Provider | null,
    private readonly fallback: Provider,
    private readonly options: ResilientOptions,
    private readonly logger: Logger,
  ) {
    this.threshold = options.failureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_COMPRESS_CACHE_TTL_MS;
    this.cacheSize = options.cacheSize ?? DEFAULT_COMPRESS_CACHE_SIZE;
    this.now = options.now ?? Date.now;
  }

  /** The provider that will be tried first right now. */
  get active(): ProviderName {
    return this.primary !== null && this.now() >= this.openUntil ? this.primary.name : this.fallback.name;
  }

  private async attempt<T>(op: string, run: (p: Provider, signal: AbortSignal) => Promise<T | null>): Promise<Resolved<T> | null> {
    const primary = this.primary;
    if (primary === null || this.now() < this.openUntil) return null;
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve('timeout');
      }, this.options.timeoutMs);
    });
    try {
      const result = await Promise.race([run(primary, controller.signal), timeout]);
      if (result === 'timeout') throw new ProviderError(`${op} timed out after ${this.options.timeoutMs}ms`, true);
      if (result === null) throw new ProviderError(`${op} output failed validation`, false);
      this.failures = 0;
      return { value: result, provider: primary.name };
    } catch (err) {
      this.failures += 1;
      if (this.failures >= this.threshold) {
        this.openUntil = this.now() + this.cooldownMs;
        this.failures = 0;
        this.logger.warn('ai circuit opened; using fallback', { op, cooldownMs: this.cooldownMs });
      }
      this.logger.warn('ai provider failed; using fallback', {
        op,
        provider: primary.name,
        error: err instanceof Error ? err.message.slice(0, 200) : 'unknown error',
      });
      return null;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /**
   * Shorten text. A cached model result is reused for free; otherwise the
   * primary is tried only when `call.budget` (if given) allows it, and the
   * deterministic rules answer when it does not.
   */
  async compress(text: string, options: CompressOptions, call: CompressCall = {}): Promise<Resolved<CompressOutput>> {
    const input = truncateAtWord(text, MAX_AI_INPUT);
    const baseline = normalizeTextDetailed(input).text;
    const key = `${options.mode}|${options.qCodes ? 'q' : '-'}|${baseline}`;
    const t = this.now();
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      if (cached.expiresAt > t) return { value: cached.value, provider: cached.provider };
      this.cache.delete(key);
    }
    const modelReady = this.primary !== null && t >= this.openUntil;
    const tryModel = modelReady && (call.budget === undefined || call.budget());
    const ai = tryModel
      ? await this.attempt('compress', async (p, signal) =>
          validateCompression(await p.compress(input, options, signal), baseline),
        )
      : null;
    if (ai !== null) {
      this.remember(key, ai);
      return ai;
    }
    const value = await this.fallback.compress(input, options, new AbortController().signal);
    return { value, provider: this.fallback.name };
  }

  private remember(key: string, result: Resolved<CompressOutput>): void {
    const t = this.now();
    if (this.cache.size >= this.cacheSize) {
      for (const [k, v] of this.cache) if (v.expiresAt <= t) this.cache.delete(k);
      // Still full: evict the oldest entry (Map keeps insertion order).
      while (this.cache.size >= this.cacheSize) {
        const oldest = this.cache.keys().next();
        if (oldest.done === true) break;
        this.cache.delete(oldest.value);
      }
    }
    this.cache.set(key, { value: result.value, provider: result.provider, expiresAt: t + this.cacheTtlMs });
  }

  async predict(prefix: string, context: string, limit: number): Promise<Resolved<PredictOutput>> {
    const ctx = truncateAtWord(context, MAX_AI_INPUT);
    const fallback = await this.fallback.predict(prefix, ctx, limit, new AbortController().signal);
    // Only consult the model when there is context to reason about; bare
    // prefix completion is instant and just as good from the word list.
    if (ctx.trim() === '') return { value: fallback, provider: this.fallback.name };
    const ai = await this.attempt('predict', async (p, signal) => {
      const out = validatePrediction(await p.predict(prefix, ctx, limit, signal), prefix, limit);
      return out.words.length === 0 && out.phrases.length === 0 ? null : out;
    });
    if (ai === null) return { value: fallback, provider: this.fallback.name };
    // Model suggestions first, then fill from the deterministic list.
    const words = [...new Set([...ai.value.words, ...fallback.words])].slice(0, limit);
    const phrases = [...new Set([...ai.value.phrases, ...fallback.phrases])].slice(0, limit);
    return { value: { words, phrases }, provider: ai.provider };
  }
}
