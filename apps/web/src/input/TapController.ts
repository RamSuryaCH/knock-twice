import { AdaptiveDecoder, createPredictor, currentWordPrefix, type DecoderEvent, type Predictor } from '@knock-twice/morse-core';
import type { Clock } from '../output/clock';

/**
 * Turns raw key presses (pointer or keyboard) into a draft message.
 *
 * Presses are handed to the morse-core AdaptiveDecoder only when the key goes
 * up. That lets a press turn out to be a swipe gesture (accept prediction,
 * erase) without ever reaching the decoder. While the key is down the decoder
 * is not ticked, so a long hold can never be mistaken for a word gap.
 */

export type TapGesture = 'accept' | 'erase';

export interface TapState {
  /** Everything typed so far: accepted words plus the decoder's text. */
  draft: string;
  /** Dots and dashes of the letter in progress. */
  pending: string;
  pressed: boolean;
  /** The current hold is long enough to send on release. */
  armed: boolean;
  wpm: number;
  predictions: string[];
}

export type TapEvent =
  | { type: 'symbol'; symbol: 'dot' | 'dash' }
  | { type: 'letter'; char: string }
  | { type: 'unknown'; code: string }
  | { type: 'erase' }
  | { type: 'accept'; word: string }
  | { type: 'armed' }
  | { type: 'send'; text: string; wpm: number };

export interface TapControllerOptions {
  clock: Clock;
  initialWpm?: number;
  tickMs?: number;
  onChange?: (state: TapState) => void;
  onEvent?: (event: TapEvent) => void;
  predictor?: Predictor;
}

export class TapController {
  private readonly decoder: AdaptiveDecoder;
  private readonly clock: Clock;
  private readonly tickMs: number;
  private readonly predictor: Predictor;
  private prefix = '';
  private downAt: number | null = null;
  private armed = false;
  private tickTimer: unknown = null;
  private armTimer: unknown = null;
  private disposed = false;
  private lastWpm: number;

  constructor(private readonly options: TapControllerOptions) {
    this.clock = options.clock;
    this.tickMs = options.tickMs ?? 50;
    this.decoder = new AdaptiveDecoder({ initialWpm: options.initialWpm ?? 12 });
    this.predictor = options.predictor ?? createPredictor();
    this.lastWpm = this.decoder.wpm;
    this.scheduleTick();
  }

  get state(): TapState {
    const draft = this.draftText();
    const word = currentWordPrefix(draft);
    return {
      draft,
      pending: this.decoder.pendingCode,
      pressed: this.downAt !== null,
      armed: this.armed,
      wpm: Math.round(this.lastWpm),
      predictions: word.length >= 1 ? this.predictor.predictWords(word, { limit: 3 }).filter((w) => w !== word) : [],
    };
  }

  /**
   * When the press really happened. Input events carry their own timestamp on
   * the same clock as performance.now(), so a busy main thread does not
   * stretch a dot into a dash. Anything in the future or missing falls back
   * to now.
   */
  private at(stamp: number | undefined, now: number): number {
    return stamp !== undefined && Number.isFinite(stamp) && stamp <= now && now - stamp < 1000 ? stamp : now;
  }

  /** Key or pointer went down. `stamp` is the input event's timeStamp, if known. */
  down(stamp?: number): void {
    if (this.disposed || this.downAt !== null) return;
    const now = this.clock.now();
    this.downAt = this.at(stamp, now);
    this.armed = false;
    this.cancelTick();
    const holdMs = Math.max(0, this.decoder.longHoldMs() - (now - this.downAt));
    this.armTimer = this.clock.setTimeout(() => {
      this.armed = true;
      this.emit({ type: 'armed' });
      this.changed();
    }, holdMs);
    this.changed();
  }

  /** Key or pointer went up. `gesture` turns the press into a swipe instead of a tap. */
  up(gesture?: TapGesture, stamp?: number): void {
    if (this.disposed || this.downAt === null) return;
    const start = this.downAt;
    const end = Math.max(start, this.at(stamp, this.clock.now()));
    this.downAt = null;
    this.armed = false;
    if (this.armTimer !== null) this.clock.clearTimeout(this.armTimer);
    this.armTimer = null;

    if (gesture === 'accept') this.acceptPrediction();
    else if (gesture === 'erase') this.erase();
    else {
      this.handle(this.decoder.press(start));
      this.handle(this.decoder.release(end));
    }
    this.scheduleTick();
    this.changed();
  }

  /** Release without counting the press (pointer cancelled, focus lost). */
  cancelPress(): void {
    if (this.downAt === null) return;
    this.downAt = null;
    this.armed = false;
    if (this.armTimer !== null) this.clock.clearTimeout(this.armTimer);
    this.armTimer = null;
    this.scheduleTick();
    this.changed();
  }

  acceptPrediction(word?: string): void {
    const choice = word ?? this.state.predictions[0];
    if (choice === undefined) return;
    const draft = this.draftText();
    const prefix = currentWordPrefix(draft);
    const head = prefix.length > 0 ? draft.slice(0, draft.length - prefix.length) : draft;
    this.prefix = `${head}${choice} `;
    this.decoder.reset();
    this.emit({ type: 'accept', word: choice });
    this.changed();
  }

  erase(): void {
    const draft = this.draftText().replace(/\s+$/u, '');
    this.prefix = draft.slice(0, -1);
    this.decoder.reset();
    this.emit({ type: 'erase' });
    this.changed();
  }

  /** Send the draft now (the same as a long hold). */
  send(): void {
    this.cancelPress();
    this.handle(this.decoder.endMessage());
  }

  clear(): void {
    this.prefix = '';
    this.decoder.reset();
    this.changed();
  }

  /** Undo dispose() (React may unmount and remount the same component). */
  resume(): void {
    this.disposed = false;
    this.scheduleTick();
  }

  dispose(): void {
    this.disposed = true;
    this.cancelTick();
    if (this.armTimer !== null) this.clock.clearTimeout(this.armTimer);
    this.armTimer = null;
    this.downAt = null;
  }

  private draftText(): string {
    return `${this.prefix}${this.decoder.text}`.replace(/ {2,}/gu, ' ').replace(/^ /u, '');
  }

  private handle(events: DecoderEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'symbol':
          this.emit({ type: 'symbol', symbol: event.symbol });
          break;
        case 'letter':
          this.lastWpm = this.decoder.wpm;
          this.emit({ type: 'letter', char: event.char });
          break;
        case 'unknown':
          this.emit({ type: 'unknown', code: event.code });
          break;
        case 'correction':
          if (event.reason === 'backspace') this.emit({ type: 'erase' });
          break;
        case 'end': {
          const text = `${this.prefix}${event.text}`.replace(/\s+/gu, ' ').trim();
          this.lastWpm = event.wpm;
          this.prefix = '';
          if (text.length > 0) {
            this.predictor.learn(text);
            this.emit({ type: 'send', text, wpm: event.wpm });
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private scheduleTick(): void {
    if (this.disposed || this.tickTimer !== null) return;
    this.tickTimer = this.clock.setTimeout(() => {
      this.tickTimer = null;
      if (this.downAt !== null) return;
      const before = this.state.draft;
      const pendingBefore = this.decoder.pendingCode;
      this.handle(this.decoder.tick(this.clock.now()));
      if (before !== this.state.draft || pendingBefore !== this.decoder.pendingCode) this.changed();
      this.scheduleTick();
    }, this.tickMs);
  }

  private cancelTick(): void {
    if (this.tickTimer !== null) this.clock.clearTimeout(this.tickTimer);
    this.tickTimer = null;
  }

  private emit(event: TapEvent): void {
    this.options.onEvent?.(event);
  }

  private changed(): void {
    this.options.onChange?.(this.state);
  }
}
