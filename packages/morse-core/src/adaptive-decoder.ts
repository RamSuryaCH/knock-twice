import { lookupCode } from './alphabet.js';
import { unitMsForWpm, wpmForUnitMs } from './timing.js';

/**
 * Streaming Morse decoder for human taps.
 *
 * Feed it press and release timestamps (ms, e.g. from `performance.now()`).
 * It learns the tapper's speed on the fly, so a 5 WPM beginner and a 25 WPM
 * veteran are both understood without any settings screen.
 *
 * How it adapts:
 *  1. Press durations of the current message are clustered in one dimension.
 *     Dots and dashes differ by a factor of three, so the widest jump between
 *     sorted durations separates the two clusters. With +-20% human jitter a
 *     jump inside one cluster is at most 1.5x, a jump between clusters at
 *     least 2x, so the split is unambiguous.
 *  2. The unit length is the mean of dots and dashes / 3.
 *  3. If every press so far looks alike, gaps break the tie: a gap much
 *     shorter than the presses means the presses are dashes. Otherwise the
 *     unit learned from earlier messages decides.
 *  4. Gaps are classified against the unit with geometric-mean thresholds:
 *     below sqrt(3) units is inside a letter, below sqrt(21) is between
 *     letters, anything longer is between words.
 *
 * The whole message is re-interpreted after every input, so an early guess
 * made before the speed was known is fixed later and reported as a
 * `correction` event with reason `recalibration`.
 *
 * Gestures:
 *  - eight or more dots in one letter (the error prosign) erase the previous
 *    character and emit a `correction` with reason `backspace`;
 *  - a long hold (default: at least 1200 ms and at least 7 units) ends the
 *    message and emits `end`.
 */

export interface AdaptiveDecoderOptions {
  /** Speed assumed before anything is learned. Default 15 WPM. */
  initialWpm?: number;
  /** Minimum duration of the end-of-message hold in ms. Default 1200. */
  minLongHoldMs?: number;
  /** End-of-message hold must also be at least this many units. Default 7. */
  longHoldUnits?: number;
  /** Presses shorter than this are treated as contact bounce. Default 8 ms. */
  minPressMs?: number;
  /** Decode shortcut codes (YES, NO, ...) to words. Default true. */
  shortcuts?: boolean;
}

export type DecoderEvent =
  | { type: 'symbol'; symbol: 'dot' | 'dash'; durationMs: number }
  | { type: 'letter'; char: string; code: string }
  | { type: 'unknown'; code: string }
  | { type: 'word'; word: string }
  | { type: 'correction'; reason: 'backspace' | 'recalibration'; before: string; after: string }
  | { type: 'longHoldArmed' }
  | { type: 'end'; text: string; unitMs: number; wpm: number };

type Interval = { kind: 'press'; ms: number } | { kind: 'gap'; ms: number };

type TapeItem =
  | { kind: 'char'; value: string; code: string }
  | { kind: 'unknown'; code: string }
  | { kind: 'space' }
  | { kind: 'erase' };

interface Analysis {
  unitMs: number;
  confident: boolean;
  /** Classification of each press, in order. */
  presses: Array<'dot' | 'dash'>;
  tape: TapeItem[];
  pendingCode: string;
}

const SPLIT_RATIO = 1.75;
const DASH_GAP_EVIDENCE = 0.58;
const INTRA_CHAR_THRESHOLD = Math.sqrt(3);
const CHAR_WORD_THRESHOLD = Math.sqrt(21);
const DOT_DASH_PRIOR_THRESHOLD = Math.sqrt(3);
const UNCONFIDENT_LEARNING_RATE = 0.3;

export class AdaptiveDecoder {
  private readonly minLongHoldMs: number;
  private readonly longHoldUnits: number;
  private readonly minPressMs: number;
  private readonly shortcuts: boolean;

  private learnedUnitMs: number;
  private intervals: Interval[] = [];
  private pressStart: number | null = null;
  private lastRelease: number | null = null;
  private lastTime = Number.NEGATIVE_INFINITY;
  private emitted: TapeItem[] = [];
  private armed = false;

  constructor(options: AdaptiveDecoderOptions = {}) {
    this.learnedUnitMs = unitMsForWpm(options.initialWpm ?? 15);
    this.minLongHoldMs = options.minLongHoldMs ?? 1200;
    this.longHoldUnits = options.longHoldUnits ?? 7;
    this.minPressMs = options.minPressMs ?? 8;
    this.shortcuts = options.shortcuts ?? true;
  }

  /** Current unit estimate in ms. */
  get unitMs(): number {
    return this.analyze(false, null).unitMs;
  }

  /** Current speed estimate in words per minute. */
  get wpm(): number {
    return wpmForUnitMs(this.unitMs);
  }

  /** Unit carried over from previous messages. */
  get learnedUnit(): number {
    return this.learnedUnitMs;
  }

  /** Text committed so far in the current message. */
  get text(): string {
    return renderTape(this.emitted);
  }

  /** Dots and dashes of the letter being keyed right now. */
  get pendingCode(): string {
    return this.analyze(false, this.trailingGap(this.lastTime)).pendingCode;
  }

  /** True while the key is held down. */
  get isPressed(): boolean {
    return this.pressStart !== null;
  }

  /** Key went down at time `t` (ms). */
  press(t: number): DecoderEvent[] {
    const now = this.clock(t);
    if (this.pressStart !== null) return [];
    this.pressStart = now;
    this.armed = false;
    return this.sync(this.analyze(false, this.trailingGap(now)));
  }

  /** Key went up at time `t` (ms). */
  release(t: number): DecoderEvent[] {
    const now = this.clock(t);
    const start = this.pressStart;
    if (start === null) return [];
    this.pressStart = null;
    this.armed = false;
    const duration = now - start;
    if (duration < this.minPressMs) return [];

    if (duration >= this.longHoldMs()) {
      if (this.lastRelease !== null) this.intervals.push({ kind: 'gap', ms: start - this.lastRelease });
      return this.finish();
    }

    if (this.lastRelease !== null) this.intervals.push({ kind: 'gap', ms: start - this.lastRelease });
    this.intervals.push({ kind: 'press', ms: duration });
    this.lastRelease = now;
    const analysis = this.analyze(false, null);
    const symbol = analysis.presses[analysis.presses.length - 1] ?? 'dot';
    return [{ type: 'symbol', symbol, durationMs: duration }, ...this.sync(analysis)];
  }

  /**
   * Let time pass without input. Call this from a timer (for example every
   * 50 ms) so letters and words appear as soon as the pause is long enough.
   */
  tick(t: number): DecoderEvent[] {
    const now = this.clock(t);
    const events: DecoderEvent[] = [];
    if (this.pressStart !== null && !this.armed && now - this.pressStart >= this.longHoldMs()) {
      this.armed = true;
      events.push({ type: 'longHoldArmed' });
    }
    events.push(...this.sync(this.analyze(false, this.trailingGap(now))));
    return events;
  }

  /** End the current message explicitly (same as a long hold). */
  endMessage(): DecoderEvent[] {
    this.pressStart = null;
    this.armed = false;
    return this.finish();
  }

  /** Forget the current message but keep the learned speed. */
  reset(): void {
    this.intervals = [];
    this.pressStart = null;
    this.lastRelease = null;
    this.emitted = [];
    this.armed = false;
  }

  /** Threshold for the end-of-message hold, in ms. */
  longHoldMs(): number {
    return Math.max(this.minLongHoldMs, this.longHoldUnits * this.analyze(false, null).unitMs);
  }

  private clock(t: number): number {
    if (!Number.isFinite(t)) throw new RangeError(`timestamp must be finite, got ${t}`);
    const now = Math.max(t, this.lastTime);
    this.lastTime = now;
    return now;
  }

  private trailingGap(now: number): number | null {
    if (this.lastRelease === null) return null;
    const end = this.pressStart ?? now;
    return Math.max(0, end - this.lastRelease);
  }

  private finish(): DecoderEvent[] {
    const analysis = this.analyze(true, null);
    const events = this.sync(analysis);
    const text = renderTape(analysis.tape).trim();
    const unitMs = analysis.unitMs;
    if (this.intervals.some((i) => i.kind === 'press')) {
      this.learnedUnitMs = analysis.confident
        ? unitMs
        : this.learnedUnitMs + UNCONFIDENT_LEARNING_RATE * (unitMs - this.learnedUnitMs);
    }
    events.push({ type: 'end', text, unitMs, wpm: wpmForUnitMs(unitMs) });
    this.reset();
    return events;
  }

  /** Emit events for the difference between what was reported and the new tape. */
  private sync(analysis: Analysis): DecoderEvent[] {
    const next = analysis.tape;
    const prev = this.emitted;
    const events: DecoderEvent[] = [];
    let common = 0;
    while (common < prev.length && common < next.length && sameItem(prev[common], next[common])) common += 1;

    if (common < prev.length) {
      events.push({
        type: 'correction',
        reason: 'recalibration',
        before: renderTape(prev),
        after: renderTape(next),
      });
      this.emitted = next.slice();
      return events;
    }

    for (let i = common; i < next.length; i += 1) {
      const item = next[i] as TapeItem;
      const before = renderTape(next.slice(0, i));
      switch (item.kind) {
        case 'char':
          events.push({ type: 'letter', char: item.value, code: item.code });
          break;
        case 'unknown':
          events.push({ type: 'unknown', code: item.code });
          break;
        case 'space': {
          const word = lastWord(before);
          if (word !== '' && !before.endsWith(' ')) events.push({ type: 'word', word });
          break;
        }
        case 'erase':
          events.push({
            type: 'correction',
            reason: 'backspace',
            before,
            after: renderTape(next.slice(0, i + 1)),
          });
          break;
      }
    }
    this.emitted = next.slice();
    return events;
  }

  private analyze(final: boolean, trailingGapMs: number | null): Analysis {
    const pressMs = this.intervals.filter((i) => i.kind === 'press').map((i) => i.ms);
    const gapMs = this.intervals.filter((i) => i.kind === 'gap').map((i) => i.ms);
    const { unitMs, confident, isDash } = estimate(pressMs, gapMs, this.learnedUnitMs);

    const presses: Array<'dot' | 'dash'> = [];
    const tape: TapeItem[] = [];
    let code = '';
    const commit = (): void => {
      if (code === '') return;
      const meaning = lookupCode(code, { shortcuts: this.shortcuts });
      switch (meaning.kind) {
        case 'char':
        case 'prosign':
        case 'shortcut':
          tape.push({ kind: 'char', value: meaning.value, code });
          break;
        case 'error':
          tape.push({ kind: 'erase' });
          break;
        case 'unknown':
          tape.push({ kind: 'unknown', code });
          break;
      }
      code = '';
    };
    const applyGap = (ms: number): void => {
      const units = ms / unitMs;
      if (units < INTRA_CHAR_THRESHOLD) return;
      commit();
      if (units >= CHAR_WORD_THRESHOLD) {
        const last = tape[tape.length - 1];
        if (last !== undefined && last.kind !== 'space') tape.push({ kind: 'space' });
      }
    };

    for (const interval of this.intervals) {
      if (interval.kind === 'press') {
        const symbol = isDash(interval.ms) ? 'dash' : 'dot';
        presses.push(symbol);
        code += symbol === 'dash' ? '-' : '.';
      } else {
        applyGap(interval.ms);
      }
    }
    if (trailingGapMs !== null) applyGap(trailingGapMs);
    if (final) commit();

    return { unitMs, confident, presses, tape, pendingCode: code };
  }
}

interface Estimate {
  unitMs: number;
  confident: boolean;
  isDash: (ms: number) => boolean;
}

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function estimate(pressMs: readonly number[], gapMs: readonly number[], priorUnitMs: number): Estimate {
  if (pressMs.length === 0) {
    return { unitMs: priorUnitMs, confident: false, isDash: (ms) => ms >= 2 * priorUnitMs };
  }
  const sorted = [...pressMs].sort((a, b) => a - b);
  let bestRatio = 1;
  let splitIndex = -1;
  for (let i = 0; i + 1 < sorted.length; i += 1) {
    const lo = sorted[i] as number;
    const hi = sorted[i + 1] as number;
    const ratio = hi / Math.max(lo, Number.EPSILON);
    if (ratio > bestRatio) {
      bestRatio = ratio;
      splitIndex = i;
    }
  }

  if (bestRatio >= SPLIT_RATIO && splitIndex >= 0) {
    const dots = sorted.slice(0, splitIndex + 1);
    const dashes = sorted.slice(splitIndex + 1);
    const unitMs = (dots.reduce((a, b) => a + b, 0) + dashes.reduce((a, b) => a + b, 0) / 3) / sorted.length;
    const boundary = Math.sqrt((sorted[splitIndex] as number) * (sorted[splitIndex + 1] as number));
    return { unitMs, confident: true, isDash: (ms) => ms >= boundary };
  }

  // Every press looks alike: all dots or all dashes.
  const p = mean(pressMs);
  if (gapMs.length > 0 && Math.min(...gapMs) / p < DASH_GAP_EVIDENCE) {
    return { unitMs: p / 3, confident: true, isDash: () => true };
  }
  const dashes = p >= DOT_DASH_PRIOR_THRESHOLD * priorUnitMs;
  return { unitMs: dashes ? p / 3 : p, confident: false, isDash: () => dashes };
}

function sameItem(a: TapeItem | undefined, b: TapeItem | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'char' && b.kind === 'char') return a.value === b.value && a.code === b.code;
  if (a.kind === 'unknown' && b.kind === 'unknown') return a.code === b.code;
  return true;
}

/** Apply erasures and render the tape as text (may end with a space). */
function renderTape(tape: readonly TapeItem[]): string {
  const out: string[] = [];
  for (const item of tape) {
    switch (item.kind) {
      case 'char':
        out.push(item.value);
        break;
      case 'space':
        if (out.length > 0 && out[out.length - 1] !== ' ') out.push(' ');
        break;
      case 'erase':
        while (out.length > 0 && out[out.length - 1] === ' ') out.pop();
        out.pop();
        break;
      case 'unknown':
        break;
    }
  }
  return out.join('');
}

function lastWord(text: string): string {
  const words = text.trim().split(' ');
  return words[words.length - 1] ?? '';
}

/** One key press: down and up timestamps in ms. */
export interface Tap {
  down: number;
  up: number;
}

/** Decode a complete recorded tap sequence and return the final text. */
export function decodeTaps(taps: readonly Tap[], options: AdaptiveDecoderOptions = {}): string {
  const decoder = new AdaptiveDecoder(options);
  for (const tap of taps) {
    decoder.press(tap.down);
    decoder.release(tap.up);
  }
  const end = decoder.endMessage().find((e) => e.type === 'end');
  return end !== undefined && end.type === 'end' ? end.text : '';
}
