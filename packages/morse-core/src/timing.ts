import type { MorseSymbol } from './codec.js';
import { encode, isElement } from './codec.js';

/**
 * Timing follows the PARIS standard: the word "PARIS " is exactly 50 units,
 * so one unit lasts 1200 / WPM milliseconds (60 ms at 20 WPM).
 *
 * Farnsworth timing keeps characters at `wpm` but stretches the gaps between
 * characters and words so the overall speed is `farnsworthWpm`. This is how
 * learners hear (or feel) crisp letters with time to think between them.
 * Formula from the ARRL: ta = (60c - 37.2s) / (s * c) seconds of total
 * spacing per word, split 3/19 per character gap and 7/19 per word gap.
 */
export interface TimingOptions {
  /** Character speed in words per minute. */
  wpm: number;
  /** Effective (overall) speed. Must be <= wpm to have an effect. */
  farnsworthWpm?: number;
}

/** Durations in whole milliseconds for every symbol. */
export interface TimingModel {
  /** Unit length in ms before rounding (1200 / wpm). */
  unitMs: number;
  dot: number;
  dash: number;
  gap: number;
  charGap: number;
  wordGap: number;
}

export const MIN_WPM = 1;
export const MAX_WPM = 100;

function assertWpm(name: string, value: number): void {
  if (!Number.isFinite(value) || value < MIN_WPM || value > MAX_WPM) {
    throw new RangeError(`${name} must be a number between ${MIN_WPM} and ${MAX_WPM}, got ${value}`);
  }
}

function ms(value: number): number {
  return Math.max(1, Math.round(value));
}

/** Milliseconds per unit at the given speed (PARIS standard). */
export function unitMsForWpm(wpm: number): number {
  assertWpm('wpm', wpm);
  return 1200 / wpm;
}

/** Words per minute for a given unit length. */
export function wpmForUnitMs(unitMs: number): number {
  if (!Number.isFinite(unitMs) || unitMs <= 0) {
    throw new RangeError(`unitMs must be a positive number, got ${unitMs}`);
  }
  return 1200 / unitMs;
}

/** Build the timing model for a speed, with optional Farnsworth spacing. */
export function timingModel(options: TimingOptions): TimingModel {
  const { wpm } = options;
  const unitMs = unitMsForWpm(wpm);
  let charGap = 3 * unitMs;
  let wordGap = 7 * unitMs;
  const fwpm = options.farnsworthWpm;
  if (fwpm !== undefined) {
    assertWpm('farnsworthWpm', fwpm);
    if (fwpm < wpm) {
      const taMs = ((60 * wpm - 37.2 * fwpm) / (fwpm * wpm)) * 1000;
      charGap = (3 * taMs) / 19;
      wordGap = (7 * taMs) / 19;
    }
  }
  return {
    unitMs,
    dot: ms(unitMs),
    dash: ms(3 * unitMs),
    gap: ms(unitMs),
    charGap: ms(charGap),
    wordGap: ms(wordGap),
  };
}

/** Duration of one symbol under a timing model. */
export function symbolDuration(symbol: MorseSymbol, model: TimingModel): number {
  return model[symbol];
}

export interface TimelineEntry {
  kind: 'on' | 'off';
  ms: number;
  /** Offset from the start of the message in ms. */
  startMs: number;
  symbol: MorseSymbol;
}

/**
 * Timeline form for flash and WebAudio renderers: one entry per symbol, in
 * order, with absolute start offsets.
 */
export function timelineFromSymbols(symbols: readonly MorseSymbol[], options: TimingOptions): TimelineEntry[] {
  const model = timingModel(options);
  const timeline: TimelineEntry[] = [];
  let t = 0;
  for (const symbol of trimGaps(symbols)) {
    const duration = model[symbol];
    timeline.push({ kind: isElement(symbol) ? 'on' : 'off', ms: duration, startMs: t, symbol });
    t += duration;
  }
  return timeline;
}

function trimGaps(symbols: readonly MorseSymbol[]): MorseSymbol[] {
  let start = 0;
  let end = symbols.length;
  while (start < end && !isElement(symbols[start] as MorseSymbol)) start += 1;
  while (end > start && !isElement(symbols[end - 1] as MorseSymbol)) end -= 1;
  return symbols.slice(start, end);
}

/**
 * Pattern for `navigator.vibrate`: alternating on/off durations in ms,
 * starting and ending with "on". Consecutive gaps are merged; two elements
 * with no gap between them get a one-unit gap inserted.
 */
export function patternFromSymbols(symbols: readonly MorseSymbol[], options: TimingOptions): number[] {
  const model = timingModel(options);
  const pattern: number[] = [];
  let lastWasOn = false;
  for (const symbol of trimGaps(symbols)) {
    const duration = model[symbol];
    if (isElement(symbol)) {
      if (lastWasOn) pattern.push(model.gap);
      pattern.push(duration);
      lastWasOn = true;
    } else if (lastWasOn) {
      pattern.push(duration);
      lastWasOn = false;
    } else {
      const last = pattern.length - 1;
      pattern[last] = (pattern[last] ?? 0) + duration;
    }
  }
  return pattern;
}

/** Vibration pattern for text. */
export function patternFromText(text: string, options: TimingOptions): number[] {
  return patternFromSymbols(encode(text).symbols, options);
}

/** Total duration in ms of a symbol stream (leading and trailing gaps ignored). */
export function durationOfSymbols(symbols: readonly MorseSymbol[], options: TimingOptions): number {
  const model = timingModel(options);
  return trimGaps(symbols).reduce((sum, s) => sum + model[s], 0);
}

/** Estimated send time in ms for text at the given speed. */
export function estimateDurationMs(text: string, options: TimingOptions): number {
  return durationOfSymbols(encode(text).symbols, options);
}

/**
 * Browser-safe limits for `navigator.vibrate`. Chromium caps patterns at
 * 99 entries and each entry at 10 seconds; longer patterns are truncated or
 * rejected, so long messages must be split into chunks.
 */
export interface VibrationLimits {
  maxEntries: number;
  maxEntryMs: number;
}

export const DEFAULT_VIBRATION_LIMITS: VibrationLimits = Object.freeze({
  maxEntries: 99,
  maxEntryMs: 10_000,
});

export interface VibrationChunk {
  /** Alternating on/off pattern starting and ending with "on". */
  pattern: number[];
  /** Silence to wait after this chunk before playing the next (0 for the last). */
  pauseAfterMs: number;
}

/**
 * Split a message into vibrate-safe chunks. Entries are clamped to
 * [1, maxEntryMs]. Splits happen on gaps, preferring word gaps, then
 * character gaps, so a letter is never cut in half when avoidable.
 */
export function vibrationChunks(
  symbols: readonly MorseSymbol[],
  options: TimingOptions,
  limits: VibrationLimits = DEFAULT_VIBRATION_LIMITS,
): VibrationChunk[] {
  if (!Number.isInteger(limits.maxEntries) || limits.maxEntries < 1) {
    throw new RangeError('maxEntries must be a positive integer');
  }
  if (!Number.isFinite(limits.maxEntryMs) || limits.maxEntryMs < 1) {
    throw new RangeError('maxEntryMs must be >= 1');
  }
  // Max entries per chunk must be odd so the chunk ends with "on".
  const maxEntries = limits.maxEntries % 2 === 1 ? limits.maxEntries : limits.maxEntries - 1;
  const clamp = (v: number): number => Math.min(limits.maxEntryMs, Math.max(1, Math.round(v)));

  // Merge the timeline into on/off entries that remember the strongest gap kind.
  const entries: Array<{ kind: 'on' | 'off'; ms: number; rank: number }> = [];
  for (const entry of timelineFromSymbols(symbols, options)) {
    const rank = entry.symbol === 'wordGap' ? 3 : entry.symbol === 'charGap' ? 2 : 1;
    const last = entries[entries.length - 1];
    if (last !== undefined && last.kind === entry.kind) {
      if (entry.kind === 'on') {
        entries.push({ kind: 'off', ms: timingModel(options).gap, rank: 1 });
        entries.push({ kind: 'on', ms: entry.ms, rank: 0 });
      } else {
        last.ms += entry.ms;
        last.rank = Math.max(last.rank, rank);
      }
    } else {
      entries.push({ kind: entry.kind, ms: entry.ms, rank: entry.kind === 'on' ? 0 : rank });
    }
  }

  const chunks: VibrationChunk[] = [];
  let start = 0;
  while (start < entries.length) {
    const remaining = entries.length - start;
    if (remaining <= maxEntries) {
      chunks.push({ pattern: entries.slice(start).map((e) => clamp(e.ms)), pauseAfterMs: 0 });
      break;
    }
    // Candidate split points are "off" entries at index start + k with k odd and k <= maxEntries.
    let best = -1;
    let bestRank = -1;
    for (let k = maxEntries; k >= 1; k -= 2) {
      const entry = entries[start + k];
      if (entry === undefined || entry.kind !== 'off') continue;
      if (entry.rank > bestRank) {
        best = start + k;
        bestRank = entry.rank;
        if (bestRank === 3) break;
      }
    }
    if (best < 0) {
      // maxEntries === 1: every off entry becomes a pause.
      best = start + 1;
    }
    const pause = entries[best];
    chunks.push({
      pattern: entries.slice(start, best).map((e) => clamp(e.ms)),
      pauseAfterMs: pause === undefined ? 0 : clamp(pause.ms),
    });
    start = best + 1;
  }
  return chunks;
}
