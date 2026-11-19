import { describe, expect, it } from 'vitest';
import { encode, timelineFromSymbols } from '@knock-twice/morse-core';
import {
  FlashChannel,
  HapticChannel,
  maxFlashesPerSecond,
  safeFlashIntervals,
  weightPattern,
  type OutputChannel,
} from '../src/output/channels';
import { formatDuration, planPlayback } from '../src/output/plan';
import { QUEUE_GAP_MS, Scheduler, cueSheet, type PlaybackEvent } from '../src/output/Scheduler';
import { FakeClock } from './fake-clock';

const at20 = { wpm: 20 };

describe('planPlayback', () => {
  it('maps SOS to characters with exact PARIS timing at 20 WPM', () => {
    const plan = planPlayback('SOS', at20);
    expect(plan.morse).toBe('... --- ...');
    expect(plan.chars.map((c) => c.label)).toEqual(['S', 'O', 'S']);
    expect(plan.chars.map((c) => c.code)).toEqual(['...', '---', '...']);
    // S = 5 units, gap 3, O = 11 units, gap 3, S = 5 units: 27 units of 60 ms.
    expect(plan.totalMs).toBe(27 * 60);
    expect(plan.chars[1]?.startMs).toBe(8 * 60);
  });

  it('marks word starts', () => {
    const plan = planPlayback('HI YOU', at20);
    expect(plan.chars.map((c) => c.newWord)).toEqual([false, false, true, false, false]);
  });

  it('formats durations for people', () => {
    expect(formatDuration(450)).toBe('0.5 s');
    expect(formatDuration(12_340)).toBe('12.3 s');
    expect(formatDuration(75_000)).toBe('1 min 15 s');
  });
});

describe('Scheduler', () => {
  function recorder(id: OutputChannel['id']): OutputChannel & { starts: number; stops: number } {
    return {
      id,
      starts: 0,
      stops: 0,
      supported: () => true,
      start() {
        this.starts += 1;
      },
      stop() {
        this.stops += 1;
      },
    };
  }

  it('emits key down/up and characters in timeline order, then finishes', async () => {
    const clock = new FakeClock();
    const audio = recorder('audio');
    const scheduler = new Scheduler(clock, [audio]);
    const events: Array<PlaybackEvent & { t: number }> = [];
    const playback = scheduler.play('ET', { timing: at20, channels: ['audio'], onEvent: (e) => events.push({ ...e, t: clock.now() }) });
    clock.advance(10_000);
    await expect(playback.done).resolves.toBe('finished');
    expect(audio.starts).toBe(1);
    expect(audio.stops).toBe(0);
    const summary = events.map((e) =>
      e.type === 'element' ? `${e.down ? 'v' : '^'}${e.symbol}@${e.t}` : e.type === 'char' ? `${e.label}@${e.t}` : `${e.type}@${e.t}`,
    );
    // E = dot (60 ms), char gap 180 ms, T = dash (180 ms).
    expect(summary).toEqual(['start@0', 'E@0', 'vdot@0', '^dot@60', 'T@240', 'vdash@240', '^dash@420', 'end@420']);
    expect(scheduler.playing).toBe(false);
  });

  it('cancels: stops every channel and resolves cancelled', async () => {
    const clock = new FakeClock();
    const haptic = recorder('haptics');
    const flash = recorder('flash');
    const scheduler = new Scheduler(clock, [haptic, flash]);
    const playback = scheduler.play('PARIS', { timing: at20, channels: ['haptics', 'flash'] });
    clock.advance(200);
    playback.cancel();
    await expect(playback.done).resolves.toBe('cancelled');
    expect(haptic.stops).toBe(1);
    expect(flash.stops).toBe(1);
    expect(clock.pending).toBe(0);
  });

  it('a new message replaces the one playing (replay)', async () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler(clock, [recorder('audio')]);
    const first = scheduler.play('HELLO', { timing: at20, channels: ['audio'] });
    const second = scheduler.play('HELLO', { timing: at20, channels: ['audio'] });
    await expect(first.done).resolves.toBe('cancelled');
    clock.advance(60_000);
    await expect(second.done).resolves.toBe('finished');
  });

  it('queued messages play in order without cutting each other off', async () => {
    const clock = new FakeClock();
    const audio = recorder('audio');
    const scheduler = new Scheduler(clock, [audio]);
    const texts: string[] = [];
    const onEvent = (e: PlaybackEvent): void => {
      if (e.type === 'start') texts.push(`${e.plan.normalized}@${clock.now()}`);
    };
    let changes = 0;
    scheduler.subscribe(() => {
      changes += 1;
    });
    // A burst, like the missed messages replayed on join.
    const a = scheduler.enqueue('E', { timing: at20, channels: ['audio'], onEvent });
    const b = scheduler.enqueue('T', { timing: at20, channels: ['audio'], onEvent });
    const c = scheduler.enqueue('E', { timing: at20, channels: ['audio'], onEvent });
    expect(scheduler.playing).toBe(true);
    expect(scheduler.pending).toBe(2);
    clock.advance(60_000);
    await expect(Promise.all([a, b, c])).resolves.toEqual(['finished', 'finished', 'finished']);
    // E is 60 ms and T is 180 ms; each next message waits for the gap.
    expect(texts).toEqual(['E@0', `T@${60 + QUEUE_GAP_MS}`, `E@${60 + QUEUE_GAP_MS + 180 + QUEUE_GAP_MS}`]);
    expect(audio.stops).toBe(0);
    expect(scheduler.pending).toBe(0);
    expect(changes).toBeGreaterThan(0);
  });

  it('a replay interrupts a queued message, which then plays again in full', async () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler(clock, [recorder('audio')]);
    const starts: string[] = [];
    const onEvent = (e: PlaybackEvent): void => {
      if (e.type === 'start') starts.push(e.plan.normalized);
    };
    const queued = scheduler.enqueue('HELLO', { timing: at20, channels: ['audio'], onEvent });
    clock.advance(100);
    const replay = scheduler.play('SOS', { timing: at20, channels: ['audio'], onEvent });
    expect(scheduler.pending).toBe(1);
    clock.advance(60_000);
    await expect(replay.done).resolves.toBe('finished');
    await expect(queued).resolves.toBe('finished');
    expect(starts).toEqual(['HELLO', 'SOS', 'HELLO']);
  });

  it('replaying the queued message that is playing restarts it once, not twice', async () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler(clock, [recorder('audio')]);
    const starts: string[] = [];
    const onEvent = (e: PlaybackEvent): void => {
      if (e.type === 'start') starts.push(e.plan.normalized);
    };
    const a = scheduler.enqueue('hello', { timing: at20, channels: ['audio'], onEvent });
    const b = scheduler.enqueue('SOS', { timing: at20, channels: ['audio'], onEvent });
    clock.advance(100);
    // "Feel it again" on the message being felt (the view shows it normalized).
    const replay = scheduler.play('HELLO', { timing: at20, channels: ['audio'], onEvent });
    expect(scheduler.pending).toBe(1);
    clock.advance(60_000);
    await expect(replay.done).resolves.toBe('finished');
    await expect(a).resolves.toBe('cancelled');
    await expect(b).resolves.toBe('finished');
    expect(starts).toEqual(['HELLO', 'HELLO', 'SOS']);
  });

  it('cancel stops the message playing and drops the queue', async () => {
    const clock = new FakeClock();
    const scheduler = new Scheduler(clock, [recorder('audio')]);
    const a = scheduler.enqueue('PARIS', { timing: at20, channels: ['audio'] });
    const b = scheduler.enqueue('PARIS', { timing: at20, channels: ['audio'] });
    clock.advance(100);
    scheduler.cancel();
    await expect(Promise.all([a, b])).resolves.toEqual(['cancelled', 'cancelled']);
    expect(scheduler.playing).toBe(false);
    expect(scheduler.pending).toBe(0);
    expect(clock.pending).toBe(0);
  });

  it('only starts selected and supported channels', () => {
    const clock = new FakeClock();
    const audio = recorder('audio');
    const haptic = { ...recorder('haptics'), supported: () => false };
    const scheduler = new Scheduler(clock, [audio, haptic]);
    expect(scheduler.supported()).toEqual(['audio']);
    scheduler.play('E', { timing: at20, channels: ['haptics'] });
    expect(audio.starts).toBe(0);
    expect(haptic.starts).toBe(0);
  });

  it('cue sheet has one down and one up per element', () => {
    const plan = planPlayback('KNOCK TWICE', { wpm: 15 });
    const cues = cueSheet(plan);
    const downs = cues.filter((c) => c.event.type === 'element' && c.event.down).length;
    const ups = cues.filter((c) => c.event.type === 'element' && !c.event.down).length;
    const elements = plan.symbols.filter((s) => s === 'dot' || s === 'dash').length;
    expect(downs).toBe(elements);
    expect(ups).toBe(elements);
    for (let i = 1; i < cues.length; i += 1) expect((cues[i]?.at ?? 0) >= (cues[i - 1]?.at ?? 0)).toBe(true);
  });
});

describe('HapticChannel', () => {
  it('vibrates the morse-core pattern and stops with vibrate(0)', () => {
    const calls: Array<number | number[]> = [];
    const clock = new FakeClock();
    const channel = new HapticChannel(clock, { vibrate: (p) => (calls.push(p), true) });
    expect(channel.supported()).toBe(true);
    channel.start(planPlayback('SOS', at20));
    expect(calls[0]).toEqual([60, 60, 60, 60, 60, 180, 180, 60, 180, 60, 180, 180, 60, 60, 60, 60, 60]);
    channel.stop();
    expect(calls[calls.length - 1]).toBe(0);
  });

  it('chunks long messages under the 99-entry browser limit', () => {
    const calls: number[][] = [];
    const clock = new FakeClock();
    const channel = new HapticChannel(clock, { vibrate: (p) => (Array.isArray(p) && calls.push(p), true) });
    channel.start(planPlayback('THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG', at20));
    clock.advance(120_000);
    expect(calls.length).toBeGreaterThan(1);
    for (const c of calls) expect(c.length).toBeLessThanOrEqual(99);
  });

  it('reports unsupported without navigator.vibrate (iOS Safari)', () => {
    expect(new HapticChannel(new FakeClock(), {}).supported()).toBe(false);
  });

  it('pulse weight keeps the total duration', () => {
    const pattern = [60, 60, 180, 180, 60];
    for (const w of ['light', 'standard', 'strong'] as const) {
      const out = weightPattern(pattern, w);
      expect(out.reduce((a, b) => a + b, 0)).toBe(pattern.reduce((a, b) => a + b, 0));
      expect(out.every((v) => v > 0)).toBe(true);
    }
    expect(weightPattern(pattern, 'strong')[0]).toBeGreaterThan(60);
    expect(weightPattern(pattern, 'light')[0]).toBeLessThan(60);
  });
});

describe('flash safety (WCAG 2.3.1)', () => {
  it('never exceeds three flashes in any second, at any speed', () => {
    for (const wpm of [5, 12, 20, 30, 40]) {
      const plan = { timeline: timelineFromSymbols(encode('HELLO SOS 55555 EEEEE').symbols, { wpm }) };
      const intervals = safeFlashIntervals(plan);
      expect(maxFlashesPerSecond(intervals)).toBeLessThanOrEqual(3);
      // Every lit moment of the original is still lit (nothing is lost, only merged).
      for (const e of plan.timeline.filter((x) => x.kind === 'on')) {
        expect(intervals.some((i) => i.startMs <= e.startMs && i.endMs >= e.startMs + e.ms)).toBe(true);
      }
    }
  });

  it('slow messages keep every flash distinct', () => {
    const plan = { timeline: timelineFromSymbols(encode('E E').symbols, { wpm: 5 }) };
    expect(safeFlashIntervals(plan)).toHaveLength(2);
  });

  it('FlashChannel lights and darkens on schedule', () => {
    const clock = new FakeClock();
    const states: boolean[] = [];
    const channel = new FlashChannel(clock, (lit) => states.push(lit));
    channel.start(planPlayback('T', at20));
    clock.advance(1000);
    expect(states).toEqual([false, true, false]);
  });
});
