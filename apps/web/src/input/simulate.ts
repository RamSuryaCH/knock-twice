import { encode, timelineFromSymbols } from '@knock-twice/morse-core';
import type { Clock } from '../output/clock';
import type { TapController } from './TapController';

/**
 * "Let the spirits knock": drives a TapController with perfectly timed
 * presses for `text`, then optionally holds to send. The taps go through the
 * real adaptive decoder, exactly like a human's would.
 */
export function simulateTaps(
  controller: TapController,
  text: string,
  options: { clock: Clock; wpm?: number; send?: boolean; onDone?: () => void },
): () => void {
  const { clock } = options;
  const timeline = timelineFromSymbols(encode(text).symbols, { wpm: options.wpm ?? 12 });
  const timers: unknown[] = [];
  let lastEnd = 0;
  for (const entry of timeline) {
    if (entry.kind !== 'on') continue;
    timers.push(clock.setTimeout(() => controller.down(), entry.startMs));
    timers.push(clock.setTimeout(() => controller.up(), entry.startMs + entry.ms));
    lastEnd = entry.startMs + entry.ms;
  }
  if (options.send === true) {
    const holdAt = lastEnd + 900;
    timers.push(clock.setTimeout(() => controller.down(), holdAt));
    timers.push(
      clock.setTimeout(() => {
        controller.up();
        options.onDone?.();
      }, holdAt + 1500),
    );
  } else if (options.onDone !== undefined) {
    timers.push(clock.setTimeout(options.onDone, lastEnd + 600));
  }
  return () => {
    for (const t of timers) clock.clearTimeout(t);
    controller.cancelPress();
  };
}
