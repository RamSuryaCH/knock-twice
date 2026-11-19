import { codeFor } from '@knock-twice/morse-core';

/**
 * Ghost Hunt: a Morse practice game, as a pure deterministic reducer.
 *
 * Ghosts drift down a haunted hallway one at a time, each carrying a letter.
 * Knocking the letter banishes the ghost. A ghost that reaches the player
 * snuffs one of three candles. All randomness comes from a seeded generator
 * kept in the state, so the same seed and the same actions always give the
 * same game. The screen owns time (requestAnimationFrame) and feeds it in as
 * `tick` actions.
 */

export type HuntMode = 'apprentice' | 'medium';
export type HuntPhase = 'idle' | 'playing' | 'over';
export type HuntOutcome = 'cleared' | 'candles-out';

export const GHOSTS_PER_ROUND = 12;
export const MAX_CANDLES = 3;
export const MAX_LEVEL = 3;
/** Banished ghosts needed to open the next level of letters. */
export const GHOSTS_PER_LEVEL = 4;

export const LEVEL_POOLS: readonly (readonly string[])[] = [
  ['E', 'T', 'I', 'A', 'N', 'M'],
  ['E', 'T', 'I', 'A', 'N', 'M', 'S', 'O'],
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
];

/** Time for a ghost to cross the hall at level 1 and normal pace. */
export const BASE_APPROACH_MS = 16_000;
/** A ghost always allows at least this long, plus several tries at the player's pace. */
export const MIN_APPROACH_MS = 4_000;
export const TRIES_AT_PACE = 6;
/** A ghost rises from the floor and waits this long before it drifts. */
export const GRACE_MS = 1_200;
/** Longer wait when the letter is felt first, so the player can feel it in full. */
export const FEEL_GRACE_MS = 3_000;
/** Quiet moment between ghosts. */
export const GAP_MS = 1_100;
/** A wrong knock draws the ghost this much closer. */
export const WRONG_PUSH = 0.07;
/** A wrong knock alone never brings a ghost all the way. */
export const WRONG_PUSH_CAP = 0.92;
/** Longest single tick, so a stalled frame never jumps a ghost across the hall. */
export const MAX_TICK_MS = 250;
export const MIN_SPEED = 0.55;
export const MAX_SPEED = 1.35;
export const MIN_PACE_WPM = 5;
export const MAX_PACE_WPM = 30;
const EVENT_HISTORY = 8;

export interface Ghost {
  id: number;
  letter: string;
  /** Sideways drift in the hall, from -1 (left) to 1 (right). */
  lane: number;
  /** 0 at the far end of the hall, 1 when it reaches the player. */
  progress: number;
  /** Time since it appeared. */
  ageMs: number;
  /** Wrong knocks against this ghost (the screen keys its flicker on this). */
  wrongs: number;
}

export type HuntEvent =
  | { seq: number; kind: 'spawn'; letter: string; ghostId: number }
  | { seq: number; kind: 'banish'; letter: string; ghostId: number; points: number; score: number; combo: number }
  | { seq: number; kind: 'wrong'; letter: string; target: string; ghostId: number }
  | { seq: number; kind: 'reach'; letter: string; ghostId: number; candles: number }
  | { seq: number; kind: 'end'; outcome: HuntOutcome; score: number };

export interface DepartedGhost {
  ghost: Ghost;
  fate: 'banished' | 'reached';
}

export interface HuntState {
  phase: HuntPhase;
  mode: HuntMode;
  calm: boolean;
  feel: boolean;
  seed: number;
  /** Current state of the seeded generator. */
  rng: number;
  total: number;
  /** Ghosts that have appeared this round. */
  spawned: number;
  ghost: Ghost | null;
  /** The last ghost to leave, kept for its exit animation. */
  departed: DepartedGhost | null;
  /** Time until the next ghost appears, while the hall is empty. */
  gapMs: number;
  score: number;
  combo: number;
  bestCombo: number;
  candles: number;
  banished: number;
  reached: number;
  wrongKnocks: number;
  /** Wrong knocks and escapes per letter, for "letters to practice". */
  misses: Readonly<Record<string, number>>;
  /** Adaptive speed multiplier: slows after a ghost reaches you, speeds up after quick banishes. */
  speed: number;
  /** The player's estimated pace, from the tap decoder. */
  paceWpm: number;
  elapsedMs: number;
  outcome: HuntOutcome | null;
  eventSeq: number;
  events: readonly HuntEvent[];
}

export type HuntAction =
  | { type: 'start'; seed: number; mode?: HuntMode; calm?: boolean; feel?: boolean; paceWpm?: number }
  | { type: 'tick'; dtMs: number }
  | { type: 'knock'; letter: string }
  | { type: 'pace'; wpm: number }
  | { type: 'reset' };

/* ------------------------------------------------------------------ random */

/** Mulberry32: returns a float in [0, 1) and the next generator state. */
export function nextRandom(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

function normalizeSeed(seed: number): number {
  return Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0;
}

/* ------------------------------------------------------------------ helpers */

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function clampPace(wpm: number): number {
  return Number.isFinite(wpm) ? clamp(Math.round(wpm), MIN_PACE_WPM, MAX_PACE_WPM) : 12;
}

/** Level from banished ghosts: 1 (E T I A N M), 2 (adds S O), 3 (every letter). */
export function levelFor(banished: number): number {
  return clamp(1 + Math.floor(banished / GHOSTS_PER_LEVEL), 1, MAX_LEVEL);
}

export function poolFor(level: number): readonly string[] {
  return LEVEL_POOLS[clamp(level, 1, MAX_LEVEL) - 1] as readonly string[];
}

/** Morse units in one letter plus the gap after it (dot 1, dash 3, gaps 1 and 3). */
export function letterUnits(letter: string): number {
  const code = codeFor(letter) ?? '';
  if (code === '') return 0;
  let units = 0;
  for (const c of code) units += c === '-' ? 3 : 1;
  return units + (code.length - 1) + 3;
}

/** How long one try at this letter takes at the given pace. */
export function letterMs(letter: string, wpm: number): number {
  return letterUnits(letter) * (1200 / clampPace(wpm));
}

/**
 * Time for this ghost to cross the hall. Faster levels and quick banishes
 * shorten it, but never below a floor that leaves several unhurried tries at
 * the player's own pace. A slow tapper gets a slow ghost.
 */
export function approachMs(letter: string, level: number, speed: number, paceWpm: number): number {
  const base = BASE_APPROACH_MS / ((1 + 0.12 * (clamp(level, 1, MAX_LEVEL) - 1)) * clamp(speed, MIN_SPEED, MAX_SPEED));
  return Math.max(base, MIN_APPROACH_MS + TRIES_AT_PACE * letterMs(letter, paceWpm));
}

/** Points for a banish: 1, then 2 from a combo of 4, then 3 from a combo of 7. */
export function pointsFor(combo: number): number {
  return clamp(1 + Math.floor((combo - 1) / 3), 1, 3);
}

type EventInput = HuntEvent extends infer E ? (E extends HuntEvent ? Omit<E, 'seq'> : never) : never;

function withEvent(state: HuntState, event: EventInput): HuntState {
  const seq = state.eventSeq + 1;
  const full = { ...event, seq } as HuntEvent;
  return { ...state, eventSeq: seq, events: [...state.events, full].slice(-EVENT_HISTORY) };
}

function addMiss(misses: Readonly<Record<string, number>>, letter: string): Record<string, number> {
  return { ...misses, [letter]: (misses[letter] ?? 0) + 1 };
}

function spawn(state: HuntState): HuntState {
  const pool = poolFor(levelFor(state.banished));
  const prev = state.departed?.ghost.letter ?? null;
  const choices = pool.length > 1 && prev !== null ? pool.filter((l) => l !== prev) : pool;
  const [r1, s1] = nextRandom(state.rng);
  const [r2, s2] = nextRandom(s1);
  const letter = choices[Math.floor(r1 * choices.length)] as string;
  const ghost: Ghost = {
    id: state.spawned + 1,
    letter,
    lane: Math.round((r2 * 2 - 1) * 100) / 100,
    progress: 0,
    ageMs: 0,
    wrongs: 0,
  };
  return withEvent({ ...state, rng: s2, ghost, spawned: state.spawned + 1, gapMs: 0 }, { kind: 'spawn', letter, ghostId: ghost.id });
}

/** End the round now if the candles are out or every ghost is gone. */
function settle(state: HuntState): HuntState {
  if (state.phase !== 'playing') return state;
  const outcome: HuntOutcome | null =
    state.candles <= 0 ? 'candles-out' : state.banished + state.reached >= state.total ? 'cleared' : null;
  if (outcome === null) return state;
  return withEvent({ ...state, phase: 'over', outcome, ghost: null, gapMs: 0 }, { kind: 'end', outcome, score: state.score });
}

/* ------------------------------------------------------------------ reducer */

export function initialHuntState(seed = 1): HuntState {
  const s = normalizeSeed(seed);
  return {
    phase: 'idle',
    mode: 'apprentice',
    calm: false,
    feel: false,
    seed: s,
    rng: s,
    total: GHOSTS_PER_ROUND,
    spawned: 0,
    ghost: null,
    departed: null,
    gapMs: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    candles: MAX_CANDLES,
    banished: 0,
    reached: 0,
    wrongKnocks: 0,
    misses: {},
    speed: 1,
    paceWpm: 12,
    elapsedMs: 0,
    outcome: null,
    eventSeq: 0,
    events: [],
  };
}

function start(state: HuntState, action: Extract<HuntAction, { type: 'start' }>): HuntState {
  const fresh = initialHuntState(action.seed);
  return spawn({
    ...fresh,
    phase: 'playing',
    mode: action.mode ?? state.mode,
    calm: action.calm ?? state.calm,
    feel: action.feel ?? state.feel,
    paceWpm: clampPace(action.paceWpm ?? state.paceWpm),
    // Keep the event counter rising across rounds so the screen never replays old events.
    eventSeq: state.eventSeq,
  });
}

function tick(state: HuntState, dtRaw: number): HuntState {
  if (state.phase !== 'playing') return state;
  const dt = Number.isFinite(dtRaw) ? clamp(dtRaw, 0, MAX_TICK_MS) : 0;
  if (dt === 0) return state;
  const next: HuntState = { ...state, elapsedMs: state.elapsedMs + dt };

  if (next.ghost === null) {
    const gapMs = next.gapMs - dt;
    return gapMs <= 0 ? spawn({ ...next, gapMs: 0 }) : { ...next, gapMs };
  }

  const g = next.ghost;
  const ageMs = g.ageMs + dt;
  const grace = next.feel ? FEEL_GRACE_MS : GRACE_MS;
  let progress = g.progress;
  if (!next.calm) {
    const moving = Math.max(0, ageMs - Math.max(grace, g.ageMs));
    progress = Math.min(1, progress + moving / approachMs(g.letter, levelFor(next.banished), next.speed, next.paceWpm));
  }
  const ghost: Ghost = { ...g, ageMs, progress };
  if (progress < 1) return { ...next, ghost };

  // The ghost reached the player.
  const candles = Math.max(0, next.candles - 1);
  const reachedState = withEvent(
    {
      ...next,
      ghost: null,
      departed: { ghost, fate: 'reached' },
      candles,
      reached: next.reached + 1,
      combo: 0,
      misses: addMiss(next.misses, g.letter),
      speed: Math.max(MIN_SPEED, next.speed * 0.8),
      gapMs: GAP_MS,
    },
    { kind: 'reach', letter: g.letter, ghostId: g.id, candles },
  );
  return settle(reachedState);
}

function knock(state: HuntState, raw: string): HuntState {
  if (state.phase !== 'playing' || state.ghost === null) return state;
  const letter = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (letter === '') return state;
  const g = state.ghost;

  if (letter === g.letter) {
    const combo = state.combo + 1;
    const points = pointsFor(combo);
    const score = state.score + points;
    let speed = state.speed;
    if (!state.calm) {
      if (g.progress < 0.35) speed = Math.min(MAX_SPEED, speed * 1.06);
      else if (g.progress > 0.7) speed = Math.max(MIN_SPEED, speed * 0.92);
    }
    const banishedState = withEvent(
      {
        ...state,
        ghost: null,
        departed: { ghost: g, fate: 'banished' },
        score,
        combo,
        bestCombo: Math.max(state.bestCombo, combo),
        banished: state.banished + 1,
        speed,
        gapMs: GAP_MS,
      },
      { kind: 'banish', letter: g.letter, ghostId: g.id, points, score, combo },
    );
    return settle(banishedState);
  }

  const progress = state.calm ? g.progress : Math.max(g.progress, Math.min(WRONG_PUSH_CAP, g.progress + WRONG_PUSH));
  return withEvent(
    {
      ...state,
      ghost: { ...g, progress, wrongs: g.wrongs + 1 },
      combo: 0,
      wrongKnocks: state.wrongKnocks + 1,
      misses: addMiss(state.misses, g.letter),
    },
    { kind: 'wrong', letter, target: g.letter, ghostId: g.id },
  );
}

export function huntReducer(state: HuntState, action: HuntAction): HuntState {
  switch (action.type) {
    case 'start':
      return start(state, action);
    case 'tick':
      return tick(state, action.dtMs);
    case 'knock':
      return knock(state, action.letter);
    case 'pace': {
      const paceWpm = clampPace(action.wpm);
      return paceWpm === state.paceWpm ? state : { ...state, paceWpm };
    }
    case 'reset':
      return { ...initialHuntState(state.seed), mode: state.mode, calm: state.calm, feel: state.feel, paceWpm: state.paceWpm, eventSeq: state.eventSeq };
    default:
      return state;
  }
}

/* ------------------------------------------------------------------ selectors */

export function currentLevel(state: HuntState): number {
  return levelFor(state.banished);
}

/** Ghosts not yet resolved, counting the one in the hall. */
export function ghostsLeft(state: HuntState): number {
  return Math.max(0, state.total - state.banished - state.reached);
}

/** Percent of knocks that hit, or null before the first knock. */
export function accuracy(state: HuntState): number | null {
  const knocks = state.banished + state.wrongKnocks;
  return knocks === 0 ? null : Math.round((state.banished / knocks) * 100);
}

/** The letters missed most (wrong knocks and escapes), most missed first. */
export function lettersToPractice(state: HuntState, limit = 3): string[] {
  return Object.entries(state.misses)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([l]) => l);
}

/** Events newer than `seq`, oldest first. */
export function eventsSince(state: HuntState, seq: number): HuntEvent[] {
  return state.events.filter((e) => e.seq > seq);
}

/**
 * Progress for drawing. Under reduced motion the ghost moves in ten discrete
 * steps instead of gliding.
 */
export function displayProgress(progress: number, reducedMotion: boolean): number {
  const p = clamp(progress, 0, 1);
  return reducedMotion ? Math.floor(p * 10) / 10 : p;
}

export interface GhostPose {
  scale: number;
  /** Offsets as percentages of the ghost element's own size. */
  xPct: number;
  yPct: number;
  opacity: number;
}

/**
 * One-point perspective: a ghost at depth z draws at 1 / z. It starts deep
 * in the hall near the vanishing point and grows as it comes closer.
 */
export function ghostPose(progress: number, lane: number): GhostPose {
  const p = clamp(progress, 0, 1);
  const z = 9 - 7.9 * p;
  const scale = 1 / z;
  return {
    scale: Math.round(scale * 1000) / 1000,
    xPct: Math.round(clamp(lane, -1, 1) * 70 * p * 10) / 10,
    yPct: Math.round(p * 34 * 10) / 10,
    opacity: Math.round((0.45 + 0.5 * p) * 100) / 100,
  };
}

export function ghostTransform(pose: GhostPose): string {
  return `translate(-50%, -50%) translate(${pose.xPct}%, ${pose.yPct}%) scale(${pose.scale})`;
}

/* ------------------------------------------------------------------ words */

const NUMBER_WORDS = ['No', 'One', 'Two', 'Three'];

export function candlesPhrase(candles: number): string {
  const n = clamp(Math.round(candles), 0, MAX_CANDLES);
  return `${NUMBER_WORDS[n] as string} ${n === 1 ? 'candle' : 'candles'} left.`;
}

/** Morse spelled for a screen reader: "short long". */
export function spokenCode(letter: string): string {
  return [...(codeFor(letter) ?? '')].map((c) => (c === '.' ? 'short' : 'long')).join(' ');
}

/** What the polite live region says for each event. */
export function announce(event: HuntEvent, state: Pick<HuntState, 'mode' | 'calm'>, previousBest = 0, countsForBest = true): string {
  switch (event.kind) {
    case 'spawn':
      return state.mode === 'apprentice'
        ? `Ghost carrying ${event.letter}, ${spokenCode(event.letter)}. Knock it.`
        : `Ghost carrying ${event.letter}. Knock it.`;
    case 'banish':
      return event.combo >= 2 ? `Banished. Score ${event.score}. Combo ${event.combo}.` : `Banished. Score ${event.score}.`;
    case 'wrong':
      return state.calm ? `That was ${event.letter}. Try again.` : `That was ${event.letter}. The ghost draws closer.`;
    case 'reach':
      return `The ghost reached you. ${candlesPhrase(event.candles)}`;
    case 'end': {
      const head = event.outcome === 'cleared' ? 'The hall is quiet. The hunt is over.' : 'The last candle is out. The hunt is over.';
      if (!countsForBest) return `${head} Score ${event.score}. The spirits helped, so this hunt does not count toward your best.`;
      const isBest = event.score > previousBest;
      return `${head} Score ${event.score}.${isBest ? ' A new best.' : ` Best ${previousBest}.`}`;
    }
    default:
      return '';
  }
}

/* ------------------------------------------------------------------ best score */

export const BEST_KEY = 'kt-ghost-hunt-best';
const BEST_MAX = 1_000_000;

/** A stored best score, or 0 for anything missing, malformed or out of range. */
export function parseBest(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d{1,7}$/.test(raw.trim())) return 0;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n >= 0 && n <= BEST_MAX ? n : 0;
}

export function loadBest(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    return parseBest(localStorage.getItem(BEST_KEY));
  } catch {
    return 0;
  }
}

/** Store `score` if it beats the stored best. Returns the best after saving. */
export function saveBest(score: number): number {
  const prev = loadBest();
  if (!Number.isSafeInteger(score) || score <= prev || score > BEST_MAX) return prev;
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // Private mode or quota: the best lives only for this visit.
  }
  return score;
}
