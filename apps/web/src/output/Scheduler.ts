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

/**
 * Plays one message at a time across the selected output channels and drives
 * the visuals from a single clock. Starting a new message cancels the old one.
 */
export class Scheduler {
  private active: { cancel: () => void } | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly channels: readonly OutputChannel[],
  ) {}

  get playing(): boolean {
    return this.active !== null;
  }

  supported(): ChannelId[] {
    return this.channels.filter((c) => c.supported()).map((c) => c.id);
  }

  play(text: string, options: PlayOptions): Playback {
    this.cancel();
    const plan = planPlayback(text, options.timing);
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

    const handle = { cancel: () => finish('cancelled') };
    this.active = handle;
    emit({ type: 'start', plan });
    for (const c of selected) c.start(plan);
    pump();

    return { plan, done, cancel: handle.cancel };
  }

  cancel(): void {
    this.active?.cancel();
    this.active = null;
  }
}
