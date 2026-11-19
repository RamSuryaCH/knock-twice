import { useSyncExternalStore } from 'react';

/**
 * A tiny shared signal for the scenery. The hero apparatus publishes whether
 * its telegraph key is down, so the haunted house window and the pumpkins
 * glow on the same clock as the planchette and the key. `swell()` asks the
 * night sky for one slow, soft glow (never a flash) after a door knock.
 */

type Listener = () => void;

let keyDown = false;
let swellAt = 0;
const listeners = new Set<Listener>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function setHauntKeyDown(down: boolean): void {
  if (down === keyDown) return;
  keyDown = down;
  emit();
}

export function useHauntKeyDown(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => keyDown,
    () => false,
  );
}

/** Start one slow sky glow. Read by the night sky inside its own frame loop. */
export function swell(now: number = typeof performance !== 'undefined' ? performance.now() : 0): void {
  swellAt = now;
}

/** 0 to 1 envelope of the latest swell: 1.2 s rise, 2.4 s fade. */
export function swellLevel(now: number): number {
  if (swellAt === 0) return 0;
  const t = now - swellAt;
  if (t < 0) return 0;
  if (t < 1200) return Math.sin((t / 1200) * (Math.PI / 2));
  if (t < 3600) return 1 - (t - 1200) / 2400;
  return 0;
}
