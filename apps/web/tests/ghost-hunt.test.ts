import fc from 'fast-check';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  accuracy,
  announce,
  approachMs,
  BASE_APPROACH_MS,
  BEST_KEY,
  candlesPhrase,
  clampPace,
  currentLevel,
  displayProgress,
  eventsSince,
  FEEL_GRACE_MS,
  GAP_MS,
  ghostPose,
  ghostsLeft,
  GHOSTS_PER_ROUND,
  ghostTransform,
  GRACE_MS,
  huntReducer,
  initialHuntState,
  LEVEL_POOLS,
  letterMs,
  letterUnits,
  lettersToPractice,
  loadBest,
  MAX_CANDLES,
  MAX_TICK_MS,
  MIN_APPROACH_MS,
  nextRandom,
  parseBest,
  pointsFor,
  poolFor,
  saveBest,
  spokenCode,
  TRIES_AT_PACE,
  WRONG_PUSH,
  WRONG_PUSH_CAP,
  type HuntAction,
  type HuntEvent,
  type HuntState,
} from '../src/lib/ghost-hunt';
import { setServerLocation } from '../src/lib/router';
import GhostHunt from '../src/screens/GhostHunt';

/* ------------------------------------------------------------------ helpers */

function run(state: HuntState, actions: readonly HuntAction[]): HuntState {
  return actions.reduce(huntReducer, state);
}

function started(seed = 7, opts: Partial<Extract<HuntAction, { type: 'start' }>> = {}): HuntState {
  return huntReducer(initialHuntState(seed), { type: 'start', seed, ...opts });
}

/** Tick until the hall has a ghost again (through the gap between ghosts). */
function untilGhost(state: HuntState): HuntState {
  let s = state;
  for (let i = 0; i < 100 && s.phase === 'playing' && s.ghost === null; i += 1) s = huntReducer(s, { type: 'tick', dtMs: 200 });
  return s;
}

function banishCurrent(state: HuntState): HuntState {
  const s = untilGhost(state);
  return s.ghost === null ? s : huntReducer(s, { type: 'knock', letter: s.ghost.letter });
}

/** Let the current ghost walk all the way to the player. */
function letReach(state: HuntState): HuntState {
  let s = untilGhost(state);
  const id = s.ghost?.id;
  for (let i = 0; i < 2000 && s.phase === 'playing' && s.ghost?.id === id; i += 1) s = huntReducer(s, { type: 'tick', dtMs: MAX_TICK_MS });
  return s;
}

function wrongLetter(target: string): string {
  return target === 'E' ? 'T' : 'E';
}

const lastEvent = (s: HuntState): HuntEvent | undefined => s.events[s.events.length - 1];

/* ------------------------------------------------------------------ unit */

describe('ghost hunt: seeded randomness', () => {
  it('nextRandom is deterministic and stays in [0, 1)', () => {
    let s = 42;
    const a: number[] = [];
    for (let i = 0; i < 200; i += 1) {
      const [r, n] = nextRandom(s);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
      a.push(r);
      s = n;
    }
    let t = 42;
    for (let i = 0; i < 200; i += 1) {
      const [r, n] = nextRandom(t);
      expect(r).toBe(a[i]);
      t = n;
    }
  });

  it('different seeds give different hunts', () => {
    const letters = (seed: number): string => {
      let s = started(seed);
      let out = '';
      for (let i = 0; i < 6; i += 1) {
        s = untilGhost(s);
        out += s.ghost?.letter ?? '';
        s = banishCurrent(s);
      }
      return out;
    };
    const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(letters));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('ghost hunt: start', () => {
  it('begins idle and does nothing on tick or knock', () => {
    const s = initialHuntState(3);
    expect(s.phase).toBe('idle');
    expect(huntReducer(s, { type: 'tick', dtMs: 100 })).toBe(s);
    expect(huntReducer(s, { type: 'knock', letter: 'E' })).toBe(s);
  });

  it('starts a round of 12 with three candles and the first ghost from E T I A N M', () => {
    const s = started(11, { mode: 'medium', calm: true, feel: true });
    expect(s.phase).toBe('playing');
    expect(s.total).toBe(GHOSTS_PER_ROUND);
    expect(s.candles).toBe(MAX_CANDLES);
    expect(s.mode).toBe('medium');
    expect(s.calm).toBe(true);
    expect(s.feel).toBe(true);
    expect(s.ghost).not.toBeNull();
    expect(['E', 'T', 'I', 'A', 'N', 'M']).toContain(s.ghost?.letter);
    expect(s.ghost?.progress).toBe(0);
    expect(s.spawned).toBe(1);
    expect(lastEvent(s)).toMatchObject({ kind: 'spawn', letter: s.ghost?.letter });
  });

  it('keeps the event counter rising across rounds', () => {
    const a = started(1);
    const b = huntReducer(a, { type: 'start', seed: 2 });
    expect(b.eventSeq).toBeGreaterThan(a.eventSeq);
    expect(eventsSince(b, a.eventSeq).map((e) => e.kind)).toEqual(['spawn']);
  });

  it('reset returns to the start screen and keeps the chosen rules', () => {
    const s = huntReducer(started(5, { mode: 'medium', calm: true }), { type: 'reset' });
    expect(s.phase).toBe('idle');
    expect(s.ghost).toBeNull();
    expect(s.mode).toBe('medium');
    expect(s.calm).toBe(true);
  });
});

describe('ghost hunt: knocking', () => {
  it('the right letter banishes the ghost, scores and builds the combo', () => {
    const s0 = started(9);
    const letter = s0.ghost?.letter as string;
    const s1 = huntReducer(s0, { type: 'knock', letter: letter.toLowerCase() });
    expect(s1.ghost).toBeNull();
    expect(s1.departed).toMatchObject({ fate: 'banished', ghost: { letter } });
    expect(s1.score).toBe(1);
    expect(s1.combo).toBe(1);
    expect(s1.banished).toBe(1);
    expect(s1.gapMs).toBe(GAP_MS);
    expect(lastEvent(s1)).toMatchObject({ kind: 'banish', score: 1, combo: 1, points: 1 });
  });

  it('a wrong letter flickers the ghost closer, resets the combo and counts a miss', () => {
    let s = banishCurrent(started(9));
    s = untilGhost(s);
    const target = s.ghost?.letter as string;
    expect(s.combo).toBe(1);
    const after = huntReducer(s, { type: 'knock', letter: wrongLetter(target) });
    expect(after.combo).toBe(0);
    expect(after.ghost?.wrongs).toBe(1);
    expect(after.ghost?.progress).toBeCloseTo((s.ghost?.progress ?? 0) + WRONG_PUSH, 6);
    expect(after.wrongKnocks).toBe(1);
    expect(after.misses[target]).toBe(1);
    expect(after.candles).toBe(MAX_CANDLES);
    expect(lastEvent(after)).toMatchObject({ kind: 'wrong', target, letter: wrongLetter(target) });
  });

  it('wrong knocks alone never bring a ghost all the way', () => {
    let s = started(4);
    const target = s.ghost?.letter as string;
    for (let i = 0; i < 40; i += 1) s = huntReducer(s, { type: 'knock', letter: wrongLetter(target) });
    expect(s.ghost?.progress).toBeLessThanOrEqual(WRONG_PUSH_CAP);
    expect(s.candles).toBe(MAX_CANDLES);
  });

  it('ignores blank knocks and knocks in the gap between ghosts', () => {
    const s = started(2);
    expect(huntReducer(s, { type: 'knock', letter: ' ' })).toBe(s);
    const gap = banishCurrent(s);
    expect(gap.ghost).toBeNull();
    expect(huntReducer(gap, { type: 'knock', letter: 'E' })).toBe(gap);
  });

  it('awards more points for a long combo', () => {
    expect([1, 2, 3, 4, 6, 7, 20].map(pointsFor)).toEqual([1, 1, 1, 2, 2, 3, 3]);
  });
});

describe('ghost hunt: time', () => {
  it('a new ghost waits out its grace before it drifts', () => {
    let s = started(3);
    for (let t = 0; t < GRACE_MS - 50; t += 50) s = huntReducer(s, { type: 'tick', dtMs: 50 });
    expect(s.ghost?.progress).toBe(0);
    const later = huntReducer(s, { type: 'tick', dtMs: 200 });
    expect(later.ghost?.progress).toBeGreaterThan(0);
  });

  it('feeling the letter gives a longer grace', () => {
    let s = started(3, { feel: true });
    for (let t = 0; t < FEEL_GRACE_MS - 50; t += 50) s = huntReducer(s, { type: 'tick', dtMs: 50 });
    expect(s.ghost?.progress).toBe(0);
  });

  it('clamps long or invalid ticks', () => {
    const s = huntReducer(started(3), { type: 'tick', dtMs: 60_000 });
    expect(s.elapsedMs).toBe(MAX_TICK_MS);
    expect(huntReducer(s, { type: 'tick', dtMs: Number.NaN })).toBe(s);
    expect(huntReducer(s, { type: 'tick', dtMs: -5 })).toBe(s);
  });

  it('a ghost that reaches you snuffs a candle, slows the next ghost and breaks the combo', () => {
    const s0 = banishCurrent(started(8));
    const s1 = letReach(s0);
    expect(s1.candles).toBe(MAX_CANDLES - 1);
    expect(s1.reached).toBe(1);
    expect(s1.combo).toBe(0);
    expect(s1.speed).toBeLessThan(s0.speed);
    expect(s1.departed?.fate).toBe('reached');
    const reach = s1.events.find((e) => e.kind === 'reach');
    expect(reach).toMatchObject({ candles: 2 });
  });

  it('spawns the next ghost after the gap', () => {
    let waiting = banishCurrent(started(8));
    const s = waiting;
    for (let t = 0; t < GAP_MS - 100; t += 100) waiting = huntReducer(waiting, { type: 'tick', dtMs: 100 });
    expect(waiting.ghost).toBeNull();
    const next = huntReducer(huntReducer(waiting, { type: 'tick', dtMs: 50 }), { type: 'tick', dtMs: 60 });
    expect(next.ghost?.id).toBe(2);
    expect(next.ghost?.letter).not.toBe(s.departed?.ghost.letter);
  });

  it('calm mode ghosts never move', () => {
    let s = started(6, { calm: true });
    for (let i = 0; i < 400; i += 1) s = huntReducer(s, { type: 'tick', dtMs: MAX_TICK_MS });
    expect(s.ghost?.progress).toBe(0);
    s = huntReducer(s, { type: 'knock', letter: wrongLetter(s.ghost?.letter as string) });
    expect(s.ghost?.progress).toBe(0);
    expect(s.candles).toBe(MAX_CANDLES);
  });
});

describe('ghost hunt: fair speed for slow tappers', () => {
  it('measures letters in Morse units', () => {
    expect(letterUnits('E')).toBe(1 + 3);
    expect(letterUnits('T')).toBe(3 + 3);
    expect(letterUnits('Y')).toBe(3 + 1 + 3 + 3 + 3 + 3);
    expect(letterMs('E', 12)).toBe(400);
  });

  it('never gives less than the floor of several tries at the player pace', () => {
    for (const letter of LEVEL_POOLS[2] as readonly string[]) {
      for (const wpm of [5, 8, 12, 20, 30]) {
        for (const speed of [0.55, 1, 1.35]) {
          const ms = approachMs(letter, 3, speed, wpm);
          expect(ms).toBeGreaterThanOrEqual(MIN_APPROACH_MS + TRIES_AT_PACE * letterMs(letter, wpm));
        }
      }
    }
  });

  it('a slow tapper gets a slower ghost', () => {
    expect(approachMs('Y', 1, 1, 5)).toBeGreaterThan(approachMs('Y', 1, 1, 20));
    expect(approachMs('E', 1, 1, 12)).toBe(BASE_APPROACH_MS);
  });

  it('pace follows the decoder and is clamped', () => {
    const s = huntReducer(started(1), { type: 'pace', wpm: 2 });
    expect(s.paceWpm).toBe(5);
    expect(clampPace(99)).toBe(30);
    expect(clampPace(Number.NaN)).toBe(12);
  });
});

describe('ghost hunt: levels', () => {
  it('opens S O after four banishes and every letter after eight', () => {
    expect(poolFor(1)).toEqual(['E', 'T', 'I', 'A', 'N', 'M']);
    expect(poolFor(2)).toEqual(['E', 'T', 'I', 'A', 'N', 'M', 'S', 'O']);
    expect(poolFor(3)).toHaveLength(26);
    let s = started(12);
    for (let i = 0; i < 4; i += 1) s = banishCurrent(s);
    expect(currentLevel(s)).toBe(2);
    for (let i = 0; i < 4; i += 1) s = banishCurrent(s);
    expect(currentLevel(s)).toBe(3);
  });

  it('only spawns letters from the pool of the current level', () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      let s = started(seed);
      while (s.phase === 'playing') {
        s = untilGhost(s);
        if (s.ghost === null) break;
        expect(poolFor(currentLevel(s))).toContain(s.ghost.letter);
        s = huntReducer(s, { type: 'knock', letter: s.ghost.letter });
      }
    }
  });
});

describe('ghost hunt: the end of a round', () => {
  it('ends cleared after twelve ghosts', () => {
    let s = started(21);
    for (let i = 0; i < GHOSTS_PER_ROUND; i += 1) s = banishCurrent(s);
    expect(s.phase).toBe('over');
    expect(s.outcome).toBe('cleared');
    expect(s.banished).toBe(GHOSTS_PER_ROUND);
    expect(ghostsLeft(s)).toBe(0);
    expect(lastEvent(s)).toMatchObject({ kind: 'end', outcome: 'cleared', score: s.score });
    // Points for combos: 3 x 1, 3 x 2, 6 x 3.
    expect(s.score).toBe(3 + 6 + 18);
    expect(accuracy(s)).toBe(100);
  });

  it('ends when the third candle goes out', () => {
    let s = started(22);
    for (let i = 0; i < 3; i += 1) s = letReach(s);
    expect(s.phase).toBe('over');
    expect(s.outcome).toBe('candles-out');
    expect(s.candles).toBe(0);
    expect(s.ghost).toBeNull();
    expect(huntReducer(s, { type: 'tick', dtMs: 100 })).toBe(s);
    expect(huntReducer(s, { type: 'knock', letter: 'E' })).toBe(s);
  });

  it('lists the letters missed most', () => {
    let s = started(30);
    const first = s.ghost?.letter as string;
    s = run(s, [
      { type: 'knock', letter: wrongLetter(first) },
      { type: 'knock', letter: wrongLetter(first) },
    ]);
    s = banishCurrent(s);
    s = letReach(s);
    const escaped = s.departed?.ghost.letter as string;
    expect(escaped).not.toBe(first);
    expect(lettersToPractice(s)).toEqual([first, escaped]);
    expect(accuracy(s)).toBe(Math.round((1 / 3) * 100));
  });

  it('accuracy is null before the first knock', () => {
    expect(accuracy(started(1))).toBeNull();
  });
});

describe('ghost hunt: drawing', () => {
  it('reduced motion moves the ghost in discrete steps', () => {
    expect(displayProgress(0.37, true)).toBe(0.3);
    expect(displayProgress(0.37, false)).toBe(0.37);
    expect(displayProgress(2, true)).toBe(1);
  });

  it('a nearer ghost is drawn larger, lower and more solid', () => {
    const far = ghostPose(0, 0.5);
    const near = ghostPose(0.9, 0.5);
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.yPct).toBeGreaterThan(far.yPct);
    expect(near.opacity).toBeGreaterThan(far.opacity);
    expect(far.xPct).toBe(0);
    expect(ghostTransform(near)).toMatch(/^translate\(-50%, -50%\) translate\([-\d.]+%, [\d.]+%\) scale\([\d.]+\)$/);
  });
});

describe('ghost hunt: words for the live region', () => {
  const apprentice = { mode: 'apprentice' as const, calm: false };
  const medium = { mode: 'medium' as const, calm: false };

  it('announces each moment in short sentences', () => {
    expect(announce({ seq: 1, kind: 'spawn', letter: 'E', ghostId: 1 }, medium)).toBe('Ghost carrying E. Knock it.');
    expect(announce({ seq: 1, kind: 'spawn', letter: 'A', ghostId: 1 }, apprentice)).toBe('Ghost carrying A, short long. Knock it.');
    expect(announce({ seq: 2, kind: 'banish', letter: 'E', ghostId: 1, points: 1, score: 3, combo: 1 }, medium)).toBe('Banished. Score 3.');
    expect(announce({ seq: 2, kind: 'banish', letter: 'E', ghostId: 1, points: 1, score: 3, combo: 3 }, medium)).toBe('Banished. Score 3. Combo 3.');
    expect(announce({ seq: 3, kind: 'reach', letter: 'E', ghostId: 1, candles: 2 }, medium)).toBe('The ghost reached you. Two candles left.');
    expect(announce({ seq: 3, kind: 'wrong', letter: 'T', target: 'E', ghostId: 1 }, medium)).toBe('That was T. The ghost draws closer.');
    expect(announce({ seq: 3, kind: 'wrong', letter: 'T', target: 'E', ghostId: 1 }, { ...medium, calm: true })).toBe('That was T. Try again.');
    expect(announce({ seq: 4, kind: 'end', outcome: 'cleared', score: 9 }, medium, 5)).toMatch(/A new best\.$/);
    expect(announce({ seq: 4, kind: 'end', outcome: 'candles-out', score: 2 }, medium, 5)).toBe('The last candle is out. The hunt is over. Score 2. Best 5.');
    expect(announce({ seq: 4, kind: 'end', outcome: 'cleared', score: 9 }, medium, 5, false)).toMatch(/does not count/);
  });

  it('counts candles in words', () => {
    expect([0, 1, 2, 3].map(candlesPhrase)).toEqual(['No candles left.', 'One candle left.', 'Two candles left.', 'Three candles left.']);
    expect(spokenCode('Q')).toBe('long long short long');
  });

  it('never uses em dashes or emoji', () => {
    const events: HuntEvent[] = [
      { seq: 1, kind: 'spawn', letter: 'S', ghostId: 1 },
      { seq: 2, kind: 'banish', letter: 'S', ghostId: 1, points: 2, score: 4, combo: 4 },
      { seq: 3, kind: 'wrong', letter: 'O', target: 'S', ghostId: 2 },
      { seq: 4, kind: 'reach', letter: 'S', ghostId: 2, candles: 0 },
      { seq: 5, kind: 'end', outcome: 'candles-out', score: 4 },
    ];
    for (const e of events) {
      for (const st of [apprentice, medium]) {
        const text = announce(e, st, 1);
        expect(text).not.toMatch(/[\u2014\u2013]/);
        expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
});

describe('ghost hunt: best score storage', () => {
  const realStorage = (globalThis as { localStorage?: unknown }).localStorage;

  function fakeStorage(initial: Record<string, string> = {}, broken = false): Record<string, string> {
    const data = { ...initial };
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => {
        if (broken) throw new Error('denied');
        return k in data ? data[k] : null;
      },
      setItem: (k: string, v: string) => {
        if (broken) throw new Error('denied');
        data[k] = v;
      },
    };
    return data;
  }

  afterEach(() => {
    (globalThis as { localStorage?: unknown }).localStorage = realStorage;
  });

  it('validates what it reads', () => {
    expect(parseBest('12')).toBe(12);
    expect(parseBest(' 7 ')).toBe(7);
    for (const bad of [null, undefined, '', '-1', '1.5', 'NaN', 'Infinity', '1e3', '99999999', '{"a":1}', 12]) {
      expect(parseBest(bad)).toBe(0);
    }
  });

  it('saves only a better score and survives a broken store', () => {
    const data = fakeStorage({ [BEST_KEY]: '10' });
    expect(loadBest()).toBe(10);
    expect(saveBest(4)).toBe(10);
    expect(data[BEST_KEY]).toBe('10');
    expect(saveBest(15)).toBe(15);
    expect(data[BEST_KEY]).toBe('15');
    fakeStorage({ [BEST_KEY]: 'haunted' });
    expect(loadBest()).toBe(0);
    fakeStorage({}, true);
    expect(loadBest()).toBe(0);
    expect(() => saveBest(3)).not.toThrow();
  });

  it('reads 0 when there is no storage at all', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(loadBest()).toBe(0);
  });
});

/* ------------------------------------------------------------------ properties */

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

/** A step a player could take. `right` knocks whatever the ghost carries at that moment. */
type Step = { k: 'tick'; dt: number } | { k: 'right' } | { k: 'knock'; letter: string } | { k: 'pace'; wpm: number };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 0, max: 400 }).map((dt): Step => ({ k: 'tick', dt })) },
  { weight: 2, arbitrary: fc.constant<Step>({ k: 'right' }) },
  { weight: 2, arbitrary: fc.constantFrom(...LETTERS).map((letter): Step => ({ k: 'knock', letter })) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 40 }).map((wpm): Step => ({ k: 'pace', wpm })) },
);

function toAction(state: HuntState, step: Step): HuntAction {
  switch (step.k) {
    case 'tick':
      return { type: 'tick', dtMs: step.dt };
    case 'right':
      return { type: 'knock', letter: state.ghost?.letter ?? 'E' };
    case 'knock':
      return { type: 'knock', letter: step.letter };
    case 'pace':
      return { type: 'pace', wpm: step.wpm };
  }
}

const startArb = fc.record({
  seed: fc.integer({ min: 0, max: 0xffffffff }),
  mode: fc.constantFrom<'apprentice' | 'medium'>('apprentice', 'medium'),
  calm: fc.boolean(),
  feel: fc.boolean(),
});

/** Long tick runs so ghosts really do reach the player in many games. */
const stepsArb = fc.array(fc.oneof(stepArb, fc.constant<Step>({ k: 'tick', dt: MAX_TICK_MS })), { minLength: 1, maxLength: 600 });

function playOut(
  start: { seed: number; mode: 'apprentice' | 'medium'; calm: boolean; feel: boolean },
  steps: readonly Step[],
  visit?: (prev: HuntState, next: HuntState) => void,
): HuntState {
  let s = huntReducer(initialHuntState(start.seed), { type: 'start', ...start });
  for (const step of steps) {
    const next = huntReducer(s, toAction(s, step));
    visit?.(s, next);
    s = next;
  }
  return s;
}

describe('ghost hunt: properties', () => {
  it('score never decreases', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        playOut(start, steps, (prev, next) => {
          expect(next.score).toBeGreaterThanOrEqual(prev.score);
        });
      }),
      { numRuns: 150 },
    );
  });

  it('candles stay between 0 and 3 and never come back', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        playOut(start, steps, (prev, next) => {
          expect(next.candles).toBeGreaterThanOrEqual(0);
          expect(next.candles).toBeLessThanOrEqual(MAX_CANDLES);
          expect(next.candles).toBeLessThanOrEqual(prev.candles);
        });
      }),
      { numRuns: 150 },
    );
  });

  it('the round ends exactly when the candles are out or the ghosts are gone', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        playOut(start, steps, (prev, next) => {
          const done = next.candles === 0 || next.banished + next.reached === next.total;
          expect(next.phase === 'over').toBe(done);
          if (next.phase === 'over') {
            expect(next.ghost).toBeNull();
            expect(next.outcome).toBe(next.candles === 0 ? 'candles-out' : 'cleared');
          }
          if (prev.phase === 'over') expect(next).toBe(prev);
          expect(next.banished + next.reached).toBeLessThanOrEqual(next.total);
          expect(next.spawned).toBeLessThanOrEqual(next.total);
        });
      }),
      { numRuns: 150 },
    );
  });

  it('the same seed and the same actions give the same state', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        expect(playOut(start, steps)).toEqual(playOut(start, steps));
      }),
      { numRuns: 120 },
    );
  });

  it('calm mode never loses a candle', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        const end = playOut({ ...start, calm: true }, steps, (_prev, next) => {
          expect(next.candles).toBe(MAX_CANDLES);
          expect(next.reached).toBe(0);
          if (next.ghost !== null) expect(next.ghost.progress).toBe(0);
        });
        expect(end.outcome === 'candles-out').toBe(false);
      }),
      { numRuns: 150 },
    );
  });

  it('ghost progress stays in [0, 1] and every spawned letter is in its level pool', () => {
    fc.assert(
      fc.property(startArb, stepsArb, (start, steps) => {
        playOut(start, steps, (_prev, next) => {
          if (next.ghost !== null) {
            expect(next.ghost.progress).toBeGreaterThanOrEqual(0);
            expect(next.ghost.progress).toBeLessThan(1);
          }
          for (const e of eventsSince(next, _prev.eventSeq)) {
            if (e.kind === 'spawn') expect(poolFor(currentLevel(next))).toContain(e.letter);
          }
        });
      }),
      { numRuns: 100 },
    );
  });
});

/* ------------------------------------------------------------------ SSR */

describe('ghost hunt: server-rendered screen', () => {
  function html(): string {
    setServerLocation('/hunt');
    return renderToString(createElement(GhostHunt));
  }

  it('has exactly one h1 that names the game', () => {
    const out = html();
    expect(out.match(/<h1[\s>]/g)?.length).toBe(1);
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(out)?.[1] ?? '';
    expect(h1.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()).toBe('Ghost hunt');
  });

  it('has a skip link, a main landmark and a keyboard tap pad', () => {
    const out = html();
    expect(out).toContain('href="#main"');
    expect(out).toContain('<main id="main"');
    expect(out).toMatch(/class="tappad-surface" role="button" tabindex="0"/);
    expect(out).toContain('aria-live="polite"');
  });

  it('shows the rules, the toggles and the start button, with the hallway hidden from AT', () => {
    const out = html();
    expect(out).toContain('Begin the hunt');
    expect(out).toContain('Let the spirits play');
    expect(out).toContain('Calm mode');
    expect(out).toContain('Feel each ghost');
    expect(out).toContain('Apprentice');
    expect(out).toContain('Medium');
    expect(out).toMatch(/class="gh-stage[^"]*" aria-hidden="true"/);
    const ids = [...out.matchAll(/<input[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBe(4);
    for (const id of ids) expect(out).toContain(`for="${id}"`);
  });

  it('uses no em dashes in its copy', () => {
    expect(html()).not.toContain('\u2014');
  });
});
