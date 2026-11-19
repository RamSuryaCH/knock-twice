import type { TimingOptions } from '@knock-twice/morse-core';
import type { ChannelId, OutputChannel } from './channels';
import type { Clock } from './clock';
import { planPlayback, type PlaybackPlan } from './plan';

/** Events for visuals (telegraph key, tape, planchette) in playback order. */
export type PlaybackEvent =
  | { type: 'start'; plan: PlaybackPlan }
  | { type: 'element'; symbol: 'dot' | 'dash'; down: boolean; index: number }
  | { type: 'char'; index: number; label: string; code: string; newWord: boolean }
  | { type: 'end'; reason: 'finished' | 'cancelled' };

export interface PlayOptions {
  timing: TimingOptions;
  channels: readonly ChannelId[];
  onEvent?: (event: PlaybackEvent) => void;
}

export interface Playback {
  readonly plan: PlaybackPlan;
  readonly done: Promise<'finished' | 'cancelled'>;
  cancel(): void;
}

interface TimedEvent {
  at: number;
  event: PlaybackEvent;
}

/** Visual cue schedule for a plan, sorted by time. */
export function cueSheet(plan: PlaybackPlan): TimedEvent[] {
  const cues: TimedEvent[] = [];
  plan.chars.forEach((c, index) => {
    cues.push({ at: c.startMs, event: { type: 'char', index, label: c.label, code: c.code, newWord: c.newWord } });
  });
  plan.timeline.forEach((entry, index) => {
    if (entry.symbol !== 'dot' && entry.symbol !== 'dash') return;
    cues.push({ at: entry.startMs, event: { type: 'element', symbol: entry.symbol, down: true, index } });
    cues.push({ at: entry.startMs + entry.ms, event: { type: 'element', symbol: entry.symbol, down: false, index } });
  });
  // Stable sort keeps "char" before its first key-down and key-up before the next key-down.
  return cues
    .map((cue, order) => ({ cue, order }))
    .sort((a, b) => a.cue.at - b.cue.at || rank(a.cue.event) - rank(b.cue.event) || a.order - b.order)
    .map(({ cue }) => cue);
}

function rank(event: PlaybackEvent): number {
  if (event.type === 'element' && !event.down) return 0;
  if (event.type === 'char') return 1;
  return 2;
}

/** Silence between two queued messages, so the reader feels where one ends. */
export const QUEUE_GAP_MS = 1500;

interface QueuedMessage {
  text: string;
  options: PlayOptions;
  resolve: (reason: 'finished' | 'cancelled') => void;
}

/**
 * Plays one message at a time across the selected output channels and drives
 * the visuals from a single clock.
 *
 * Two ways in:
 *  - `enqueue` is for incoming messages. They play in arrival order with a
 *    short silence between them, so a burst (several messages, or the missed
 *    messages replayed on join) is felt in full rather than each one cutting
 *    off the last. For a deafblind reader vibration is the only channel, so a
 *    cancelled message is a lost message.
 *  - `play` is for something the person asked for right now (a replay, the
 *    tutorial). It interrupts what is playing; an interrupted queued message
 *    goes back to the front of the queue and plays again in full afterwards,
 *    unless the replay is of that same message, which would then be felt
 *    twice in a row.
 */
export class Scheduler {
  private active: { cancel: () => void; normalized: string; queued: boolean } | null = null;
  private readonly queue: QueuedMessage[] = [];
  private gapTimer: unknown = null;
  private preempting = false;
  /** The interrupted queued message is the one being replayed: do not requeue it. */
  private replayingSame = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly clock: Clock,
    private readonly channels: readonly OutputChannel[],
  ) {}

  get playing(): boolean {
    return this.active !== null;
  }

  /** Messages waiting behind the one playing. */
  get pending(): number {
    return this.queue.length;
  }

  /** Notified whenever `pending` or `playing` changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  supported(): ChannelId[] {
    return this.channels.filter((c) => c.supported()).map((c) => c.id);
  }

  /** Play now, interrupting whatever is playing (see the class comment). */
  play(text: string, options: PlayOptions): Playback {
    const active = this.active;
    const plan = planPlayback(text, options.timing);
    this.preempting = true;
    this.replayingSame = active !== null && active.queued && active.normalized === plan.normalized;
    try {
      active?.cancel();
    } finally {
      this.preempting = false;
      this.replayingSame = false;
    }
    return this.start(plan, options, null);
  }

  /** Play after everything already queued. Resolves when this message ends. */
  enqueue(text: string, options: PlayOptions): Promise<'finished' | 'cancelled'> {
    return new Promise((resolve) => {
      this.queue.push({ text, options, resolve });
      this.notify();
      if (this.gapTimer === null) this.pumpQueue();
    });
  }

  /** Stop everything: the message playing and every queued one. */
  cancel(): void {
    if (this.gapTimer !== null) this.clock.clearTimeout(this.gapTimer);
    this.gapTimer = null;
    const dropped = this.queue.splice(0);
    for (const q of dropped) q.resolve('cancelled');
    this.active?.cancel();
    this.active = null;
    this.notify();
  }

  private notify(): void {
    for (const l of this.listeners) l();
  }

  private pumpQueue(): void {
    if (this.active !== null) return;
    const item = this.queue.shift();
    if (item === undefined) return;
    this.start(planPlayback(item.text, item.options.timing), item.options, item);
  }

  private scheduleNext(): void {
    if (this.queue.length === 0) return;
    if (this.gapTimer !== null) this.clock.clearTimeout(this.gapTimer);
    this.gapTimer = this.clock.setTimeout(() => {
      this.gapTimer = null;
      this.pumpQueue();
    }, QUEUE_GAP_MS);
  }

  private start(plan: PlaybackPlan, options: PlayOptions, queued: QueuedMessage | null): Playback {
    const selected = this.channels.filter((c) => options.channels.includes(c.id) && c.supported());
    const cues = cueSheet(plan);
    const emit = options.onEvent ?? (() => undefined);

    let resolveDone: (r: 'finished' | 'cancelled') => void = () => undefined;
    const done = new Promise<'finished' | 'cancelled'>((resolve) => {
      resolveDone = resolve;
    });

    const startedAt = this.clock.now();
    let next = 0;
    let timer: unknown = null;
    let finished = false;

    const finish = (reason: 'finished' | 'cancelled'): void => {
      if (finished) return;
      finished = true;
      if (timer !== null) this.clock.clearTimeout(timer);
      if (reason === 'cancelled') for (const c of selected) c.stop();
      if (this.active === handle) this.active = null;
      emit({ type: 'end', reason });
      resolveDone(reason);
      if (queued !== null) {
        // Interrupted by a replay: feel it again, from the start, afterwards.
        if (reason === 'cancelled' && this.preempting && !this.replayingSame) this.queue.unshift(queued);
        else queued.resolve(reason);
      }
      this.notify();
      this.scheduleNext();
    };

    const pump = (): void => {
      timer = null;
      const elapsed = this.clock.now() - startedAt;
      while (next < cues.length && (cues[next] as TimedEvent).at <= elapsed + 1) {
        emit((cues[next] as TimedEvent).event);
        next += 1;
      }
      if (next >= cues.length) {
        const remaining = plan.totalMs - elapsed;
        if (remaining > 0) timer = this.clock.setTimeout(() => finish('finished'), remaining);
        else finish('finished');
        return;
      }
      timer = this.clock.setTimeout(pump, Math.max(0, (cues[next] as TimedEvent).at - elapsed));
    };

    const handle = { cancel: () => finish('cancelled'), normalized: plan.normalized, queued: queued !== null };
    this.active = handle;
    this.notify();
    emit({ type: 'start', plan });
    for (const c of selected) c.start(plan);
    pump();

    return { plan, done, cancel: handle.cancel };
  }
}
