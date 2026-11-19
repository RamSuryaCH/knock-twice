import { vibrationChunks } from '@knock-twice/morse-core';
import type { Clock } from './clock';
import type { PlaybackPlan } from './plan';

export type ChannelId = 'haptics' | 'audio' | 'flash';

/** A way to deliver Morse to a person: skin, ears or eyes. */
export interface OutputChannel {
  readonly id: ChannelId;
  supported(): boolean;
  start(plan: PlaybackPlan): void;
  stop(): void;
}

export type PulseWeight = 'light' | 'standard' | 'strong';

// ---------------------------------------------------------------- haptics

export interface VibrateTarget {
  vibrate?: (pattern: number | number[]) => boolean;
}

/**
 * Re-shape a vibrate pattern for skin sensitivity without changing its total
 * length (so all channels stay in sync). "strong" lengthens every pulse by
 * borrowing from the gap after it; "light" shortens pulses and pads the gap.
 */
export function weightPattern(pattern: readonly number[], weight: PulseWeight): number[] {
  if (weight === 'standard') return [...pattern];
  const out = [...pattern];
  for (let i = 0; i < out.length; i += 2) {
    const on = out[i] as number;
    const off = out[i + 1];
    if (weight === 'strong' && off !== undefined) {
      const extra = Math.min(Math.round(on * 0.3), Math.max(0, off - 20));
      out[i] = on + extra;
      out[i + 1] = off - extra;
    } else if (weight === 'light' && off !== undefined) {
      const cut = Math.min(Math.round(on * 0.25), Math.max(0, on - 25));
      out[i] = on - cut;
      out[i + 1] = off + cut;
    }
  }
  return out;
}

export class HapticChannel implements OutputChannel {
  readonly id = 'haptics' as const;
  private timer: unknown = null;
  weight: PulseWeight = 'standard';

  constructor(
    private readonly clock: Clock,
    private readonly target: VibrateTarget | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
  ) {}

  supported(): boolean {
    return typeof this.target?.vibrate === 'function';
  }

  start(plan: PlaybackPlan): void {
    // A new vibrate() call replaces any pattern still running.
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (!this.supported() || plan.symbols.length === 0) return;
    const chunks = vibrationChunks(plan.symbols, plan.timing);
    const playChunk = (index: number): void => {
      const chunk = chunks[index];
      if (chunk === undefined) return;
      const pattern = weightPattern(chunk.pattern, this.weight);
      this.target?.vibrate?.(pattern);
      const length = pattern.reduce((a, b) => a + b, 0);
      if (index + 1 < chunks.length) {
        this.timer = this.clock.setTimeout(() => playChunk(index + 1), length + chunk.pauseAfterMs);
      }
    };
    playChunk(0);
  }

  stop(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.supported()) this.target?.vibrate?.(0);
  }

  /** A tiny confirmation buzz (one per tapped symbol). */
  tick(ms = 12): void {
    if (this.supported()) this.target?.vibrate?.(ms);
  }
}

// ---------------------------------------------------------------- audio

interface AudioContextLike {
  readonly currentTime: number;
  readonly state: string;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  readonly destination: AudioDestinationNode;
}

type AudioContextCtor = new () => AudioContextLike;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** A pure sine tone synthesized with WebAudio. No samples, no files. */
export class AudioChannel implements OutputChannel {
  readonly id = 'audio' as const;
  private ctx: AudioContextLike | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  frequency = 640;
  volume = 0.35;

  supported(): boolean {
    return audioContextCtor() !== null;
  }

  private context(): AudioContextLike | null {
    if (this.ctx === null) {
      const Ctor = audioContextCtor();
      if (Ctor === null) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  start(plan: PlaybackPlan): void {
    this.stop();
    const ctx = this.context();
    if (ctx === null) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = this.frequency;
    gain.gain.value = 0;
    osc.connect(gain).connect(ctx.destination);
    const t0 = ctx.currentTime + 0.05;
    const ramp = 0.005;
    for (const entry of plan.timeline) {
      if (entry.kind !== 'on') continue;
      const start = t0 + entry.startMs / 1000;
      const end = start + entry.ms / 1000;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(this.volume, start + ramp);
      gain.gain.setValueAtTime(this.volume, Math.max(start + ramp, end - ramp));
      gain.gain.linearRampToValueAtTime(0, end);
    }
    osc.start(t0);
    osc.stop(t0 + plan.totalMs / 1000 + 0.1);
    this.osc = osc;
    this.gain = gain;
  }

  private side: { osc: OscillatorNode; gain: GainNode } | null = null;

  /** Sidetone: the tone sounds while the key is held, like a real practice oscillator. */
  toneOn(): void {
    const ctx = this.context();
    if (ctx === null || this.side !== null) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = this.frequency;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(this.volume * 0.7, t + 0.006);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    this.side = { osc, gain };
  }

  toneOff(): void {
    if (this.side === null || this.ctx === null) return;
    const t = this.ctx.currentTime;
    this.side.gain.gain.cancelScheduledValues(t);
    this.side.gain.gain.setValueAtTime(this.side.gain.gain.value, t);
    this.side.gain.gain.linearRampToValueAtTime(0, t + 0.008);
    this.side.osc.stop(t + 0.03);
    this.side = null;
  }

  /** Short click-free blip for tap feedback. */
  blip(ms = 40): void {
    const ctx = this.context();
    if (ctx === null) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = this.frequency;
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(this.volume * 0.6, t + 0.005);
    gain.gain.linearRampToValueAtTime(0, t + ms / 1000);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + ms / 1000 + 0.02);
  }

  stop(): void {
    if (this.osc !== null && this.gain !== null && this.ctx !== null) {
      const t = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(t);
      this.gain.gain.setValueAtTime(0, t);
      try {
        this.osc.stop(t + 0.01);
      } catch {
        // Already stopped.
      }
    }
    this.osc = null;
    this.gain = null;
  }
}

// ---------------------------------------------------------------- flash

/** WCAG 2.3.1: no more than three flashes in any one second. */
export const MAX_FLASHES_PER_SECOND = 3;

export interface LitInterval {
  startMs: number;
  endMs: number;
}

/**
 * Light intervals for a timeline that never start more than three flashes in
 * any 1000 ms window. When a new flash would break the limit it is merged into
 * the previous one (the light stays on), so the rhythm degrades gracefully
 * instead of strobing.
 */
export function safeFlashIntervals(plan: Pick<PlaybackPlan, 'timeline'>): LitInterval[] {
  const out: LitInterval[] = [];
  for (const entry of plan.timeline) {
    if (entry.kind !== 'on') continue;
    const start = entry.startMs;
    const end = entry.startMs + entry.ms;
    const recent = out.length >= MAX_FLASHES_PER_SECOND ? out[out.length - MAX_FLASHES_PER_SECOND] : undefined;
    // Also count the "off then on" edge: a flash is one on-off-on cycle.
    if (recent !== undefined && start - recent.startMs < 1000) {
      (out[out.length - 1] as LitInterval).endMs = end;
    } else {
      out.push({ startMs: start, endMs: end });
    }
  }
  return out;
}

/** Count flash onsets in the busiest 1000 ms window. */
export function maxFlashesPerSecond(intervals: readonly LitInterval[]): number {
  let best = 0;
  for (let i = 0; i < intervals.length; i += 1) {
    const from = (intervals[i] as LitInterval).startMs;
    let count = 0;
    for (let j = i; j < intervals.length && (intervals[j] as LitInterval).startMs - from < 1000; j += 1) count += 1;
    best = Math.max(best, count);
  }
  return best;
}

export class FlashChannel implements OutputChannel {
  readonly id = 'flash' as const;
  private timers: unknown[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly setLit: (lit: boolean) => void,
  ) {}

  supported(): boolean {
    return true;
  }

  start(plan: PlaybackPlan): void {
    this.stop();
    for (const interval of safeFlashIntervals(plan)) {
      this.timers.push(this.clock.setTimeout(() => this.setLit(true), interval.startMs));
      this.timers.push(this.clock.setTimeout(() => this.setLit(false), interval.endMs));
    }
  }

  stop(): void {
    for (const t of this.timers) this.clock.clearTimeout(t);
    this.timers = [];
    this.setLit(false);
  }
}
