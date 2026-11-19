import { useCallback, useEffect, useId, useReducer, useRef, useState } from 'react';
import { codeFor } from '@knock-twice/morse-core';
import GhostSprite from '../components/ghost-hunt/GhostSprite';
import Hallway from '../components/ghost-hunt/Hallway';
import HuntCandles from '../components/ghost-hunt/HuntCandles';
import Layout from '../components/Layout';
import MorseChart from '../components/MorseChart';
import TapPad from '../input/TapPad';
import { simulateTaps } from '../input/simulate';
import { useTap } from '../input/useTap';
import {
  accuracy,
  announce,
  currentLevel,
  displayProgress,
  eventsSince,
  GHOSTS_PER_ROUND,
  ghostPose,
  ghostTransform,
  huntReducer,
  initialHuntState,
  LEVEL_POOLS,
  lettersToPractice,
  loadBest,
  MAX_CANDLES,
  saveBest,
  spokenCode,
  type Ghost,
  type HuntMode,
} from '../lib/ghost-hunt';
import { useReducedMotion } from '../lib/motion';
import { Link } from '../lib/router';
import { getSettings } from '../lib/settings';
import { browserClock } from '../output/clock';
import { usePlayer } from '../output/player';
import '../styles/ghost-hunt.css';

/** Under reduced motion, game time still runs but the screen redraws in steps. */
const REDUCED_STEP_MS = 200;
/** Pause before the spirits knock a fresh ghost in the demo. */
const DEMO_DELAY_MS = 700;

function Switch({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description: string }) {
  const id = useId();
  const descId = useId();
  return (
    <div className="setting-row gh-switch-row">
      <label className="switch" htmlFor={id}>
        <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={descId} />
        <span className="switch-track" aria-hidden="true" />
        <span>{label}</span>
      </label>
      <p id={descId} className="field-hint">
        {description}
      </p>
    </div>
  );
}

function CodeMarks({ letter }: { letter: string }) {
  const code = codeFor(letter) ?? '';
  return (
    <>
      <span className="gh-target-code" aria-hidden="true">
        {[...code].map((c, i) => (
          <span key={i} className={c === '.' ? 'gh-mark-dot' : 'gh-mark-dash'} />
        ))}
      </span>
      <span className="sr-only">, {spokenCode(letter)}</span>
    </>
  );
}

function randomSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
}

export default function GhostHunt() {
  const [state, dispatch] = useReducer(huntReducer, 1, initialHuntState);
  const [mode, setMode] = useState<HuntMode>('apprentice');
  const [calm, setCalm] = useState(false);
  const [feel, setFeel] = useState(false);
  const [best, setBest] = useState(0);
  const [newBest, setNewBest] = useState(false);
  const [message, setMessage] = useState('');
  const [demo, setDemo] = useState(false);
  const reduced = useReducedMotion();
  const { play, stop } = usePlayer();

  const stateRef = useRef(state);
  stateRef.current = state;
  const bestRef = useRef(best);
  bestRef.current = best;
  const demoRef = useRef(false);
  const demoUsed = useRef(false);
  const cancelSim = useRef<(() => void) | null>(null);
  const demoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seen = useRef(0);
  const endHeading = useRef<HTMLHeadingElement | null>(null);
  const clearRef = useRef<() => void>(() => {});
  const modeId = useId();

  const { view, controller } = useTap({
    sidetone: true,
    onEvent: (e) => {
      if (stateRef.current.phase !== 'playing') return;
      if (e.type === 'letter' && e.char.trim() !== '') {
        dispatch({ type: 'knock', letter: e.char });
        // Start every try from an empty draft (after the decoder finishes this event).
        queueMicrotask(() => clearRef.current());
      } else if (e.type === 'unknown' || e.type === 'send') {
        queueMicrotask(() => clearRef.current());
      }
    },
  });
  clearRef.current = () => controller.clear();

  useEffect(() => {
    setBest(loadBest());
  }, []);

  const cancelSpirits = useCallback((): void => {
    cancelSim.current?.();
    cancelSim.current = null;
    if (demoTimer.current !== null) clearTimeout(demoTimer.current);
    demoTimer.current = null;
  }, []);

  const spiritsKnock = useCallback(
    (letter: string): void => {
      cancelSpirits();
      controller.clear();
      cancelSim.current = simulateTaps(controller, letter, { clock: browserClock, wpm: Math.max(10, getSettings().wpm) });
    },
    [cancelSpirits, controller],
  );

  const stopDemo = useCallback((): void => {
    demoRef.current = false;
    setDemo(false);
    cancelSpirits();
  }, [cancelSpirits]);

  useEffect(
    () => () => {
      cancelSim.current?.();
      if (demoTimer.current !== null) clearTimeout(demoTimer.current);
    },
    [],
  );

  // A new ghost: feel its letter (if chosen) and let the spirits answer in the demo.
  const onSpawn = useCallback(
    (letter: string, ghostId: number): void => {
      const stillHere = (): boolean => stateRef.current.ghost?.id === ghostId && demoRef.current;
      const queueDemo = (): void => {
        if (!demoRef.current) return;
        if (demoTimer.current !== null) clearTimeout(demoTimer.current);
        demoTimer.current = setTimeout(() => {
          demoTimer.current = null;
          if (stillHere()) spiritsKnock(letter);
        }, DEMO_DELAY_MS);
      };
      if (stateRef.current.feel) void play(letter).then(queueDemo);
      else queueDemo();
    },
    [play, spiritsKnock],
  );

  // Turn new game events into words for the live region, sounds and touch.
  useEffect(() => {
    const fresh = eventsSince(state, seen.current);
    if (fresh.length === 0) return;
    seen.current = state.eventSeq;
    const words: string[] = [];
    for (const e of fresh) {
      if (e.kind === 'end') {
        const prev = bestRef.current;
        const counted = !demoUsed.current;
        if (counted) setBest(saveBest(e.score));
        setNewBest(counted && e.score > prev);
        words.push(announce(e, state, prev, counted));
        stopDemo();
      } else {
        words.push(announce(e, state));
      }
      if (e.kind === 'spawn') onSpawn(e.letter, e.ghostId);
    }
    setMessage(words.join(' '));
  }, [state, onSpawn, stopDemo]);

  // Game time: requestAnimationFrame while playing and the tab is visible.
  const playing = state.phase === 'playing';
  useEffect(() => {
    if (!playing || typeof window === 'undefined') return;
    let raf = 0;
    let last: number | null = null;
    let pending = 0;
    const step = (t: number): void => {
      if (last !== null) {
        pending += t - last;
        if (!reduced || pending >= REDUCED_STEP_MS) {
          dispatch({ type: 'tick', dtMs: pending });
          pending = 0;
        }
      }
      last = t;
      raf = requestAnimationFrame(step);
    };
    const begin = (): void => {
      if (raf !== 0 || document.visibilityState !== 'visible') return;
      last = null;
      raf = requestAnimationFrame(step);
    };
    const halt = (): void => {
      if (raf !== 0) cancelAnimationFrame(raf);
      raf = 0;
      pending = 0;
    };
    const onVisibility = (): void => (document.visibilityState === 'visible' ? begin() : halt());
    document.addEventListener('visibilitychange', onVisibility);
    begin();
    return () => {
      halt();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [playing, reduced]);

  // The decoder's learned pace keeps the ghosts fair for slow and fast tappers alike.
  useEffect(() => {
    dispatch({ type: 'pace', wpm: view.wpm });
  }, [view.wpm]);

  useEffect(() => {
    if (state.phase === 'over') endHeading.current?.focus();
  }, [state.phase]);

  const begin = (withSpirits = false): void => {
    cancelSpirits();
    stop();
    controller.clear();
    demoRef.current = withSpirits;
    demoUsed.current = withSpirits;
    setDemo(withSpirits);
    setNewBest(false);
    dispatch({ type: 'start', seed: randomSeed(), mode, calm, feel, paceWpm: view.wpm });
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const pad = document.querySelector('.gh-pad .tappad-surface');
        if (pad instanceof HTMLElement) pad.focus({ preventScroll: true });
        // The start panel just closed; bring the hallway and the ghost's letter into view.
        document.querySelector('.gh-arena')?.scrollIntoView({ block: 'start' });
      });
    }
  };

  const toggleSpirits = (): void => {
    if (state.phase !== 'playing') {
      begin(true);
      return;
    }
    if (demo) {
      stopDemo();
      return;
    }
    demoRef.current = true;
    demoUsed.current = true;
    setDemo(true);
    if (state.ghost !== null) spiritsKnock(state.ghost.letter);
  };

  const leave = (): void => {
    stopDemo();
    stop();
    controller.clear();
    dispatch({ type: 'reset' });
    setMessage('You left the hallway.');
  };

  const changeRules = (): void => {
    stopDemo();
    dispatch({ type: 'reset' });
    setMessage('');
  };

  const ghost = state.ghost;
  const level = currentLevel(state);
  const resolved = state.banished + state.reached;
  const ghostNumber = Math.min(GHOSTS_PER_ROUND, resolved + (ghost !== null ? 1 : 0));
  const acc = accuracy(state);
  const practice = lettersToPractice(state);

  const sprite = (g: Ghost, fate: 'active' | 'banished' | 'reached') => {
    const pose = ghostPose(displayProgress(g.progress, reduced), g.lane);
    return (
      <GhostSprite
        key={`${fate === 'active' ? 'g' : 'gone'}-${g.id}`}
        letter={g.letter}
        code={state.mode === 'apprentice' ? (codeFor(g.letter) ?? null) : null}
        transform={ghostTransform(pose)}
        opacity={pose.opacity}
        fate={fate}
        wrongs={fate === 'active' && !reduced ? g.wrongs : 0}
        near={!state.calm && g.progress > 0.7}
      />
    );
  };

  return (
    <Layout title="Ghost hunt" sky="still">
      <div className={`page gh-page is-${state.phase}${state.calm ? ' is-calm' : ''}`}>
        <header className="page-head">
          <p className="eyebrow">Morse practice game</p>
          <h1 className="h1">
            Ghost <em>hunt</em>
          </h1>
          <p className="lede-small">
            Spirits wander the hallway, each carrying a letter. Knock the letter to send them home. New to Morse?{' '}
            <Link to="/tutorial">Learn to knock first.</Link>
          </p>
        </header>

        <div className="gh-arena">
          <div className="gh-main">
            {playing && (
              <dl className="gh-hud" aria-label="Hunt status">
                <div className="gh-stat">
                  <dt>Score</dt>
                  <dd>{state.score}</dd>
                </div>
                <div className="gh-stat">
                  <dt>Combo</dt>
                  <dd>{state.combo}</dd>
                </div>
                <div className="gh-stat gh-stat-candles">
                  <dt>Candles</dt>
                  <dd>
                    <HuntCandles lit={state.candles} total={MAX_CANDLES} />
                  </dd>
                </div>
                <div className="gh-stat">
                  <dt>Level</dt>
                  <dd>{level}</dd>
                </div>
                <div className="gh-stat">
                  <dt>Ghost</dt>
                  <dd>
                    {ghostNumber}
                    <span className="gh-stat-of"> of {state.total}</span>
                  </dd>
                </div>
                <div className="gh-stat">
                  <dt>Pace</dt>
                  <dd>
                    {view.wpm}
                    <span className="gh-stat-of"> WPM</span>
                  </dd>
                </div>
              </dl>
            )}

            <Hallway className={`${reduced ? 'is-still' : ''}${ghost !== null && !state.calm && ghost.progress > 0.7 ? ' is-chilled' : ''}`}>
              {!reduced && state.departed !== null && sprite(state.departed.ghost, state.departed.fate)}
              {ghost !== null && sprite(ghost, 'active')}
              {state.phase === 'idle' && <p className="gh-stage-caption">The hallway waits.</p>}
              {state.calm && playing && <p className="gh-stage-caption gh-stage-caption-low">Calm mode. The ghosts wait for you.</p>}
            </Hallway>

            {state.phase === 'idle' && (
              <section className="gh-panel gh-start" aria-labelledby="gh-start-title">
                <h2 id="gh-start-title" className="h2">
                  Before you <em>enter</em>
                </h2>
                <ul className="gh-rules">
                  <li>Ghosts drift down the hall one at a time. Each one carries a letter.</li>
                  <li>Knock that letter on the pad to banish it. On a laptop, Space is your key.</li>
                  <li>A wrong letter makes the ghost draw closer. If a ghost reaches you, a candle goes out.</li>
                  <li>Twelve ghosts, three candles. New letters join as you banish.</li>
                </ul>

                <div className="gh-calm-callout">
                  <Switch
                    checked={calm}
                    onChange={setCalm}
                    label="Calm mode"
                    description="The ghosts never come closer and no candle goes out. Take all the time you need."
                  />
                </div>

                <fieldset className="gh-modes">
                  <legend className="field-label">How much the ghosts show</legend>
                  <div className="gh-mode-options">
                    <label className="gh-mode" htmlFor={`${modeId}-a`}>
                      <input
                        id={`${modeId}-a`}
                        type="radio"
                        name={`${modeId}-mode`}
                        value="apprentice"
                        checked={mode === 'apprentice'}
                        onChange={() => setMode('apprentice')}
                      />
                      <span>
                        <strong>Apprentice</strong>
                        <span className="gh-mode-hint">Each ghost shows its dots and dashes.</span>
                      </span>
                    </label>
                    <label className="gh-mode" htmlFor={`${modeId}-m`}>
                      <input
                        id={`${modeId}-m`}
                        type="radio"
                        name={`${modeId}-mode`}
                        value="medium"
                        checked={mode === 'medium'}
                        onChange={() => setMode('medium')}
                      />
                      <span>
                        <strong>Medium</strong>
                        <span className="gh-mode-hint">Only the letter. You remember the knocks.</span>
                      </span>
                    </label>
                  </div>
                </fieldset>

                <Switch
                  checked={feel}
                  onChange={setFeel}
                  label="Feel each ghost"
                  description="Each letter plays as touch and tone when its ghost appears, so you can hunt by feel alone. It uses your touch and tone settings."
                />

                <div className="btn-row gh-start-actions">
                  <button type="button" className="btn btn-primary btn-large" onClick={() => begin(false)}>
                    Begin the hunt
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => begin(true)}>
                    Let the spirits play
                  </button>
                </div>
                <p className="field-hint">{best > 0 ? `Your best hunt so far: ${best}.` : 'No hunts yet. The candles are fresh.'}</p>

                <h3 className="h3 gh-chart-title">The first letters in the hall</h3>
                <MorseChart letters={(LEVEL_POOLS[0] as readonly string[]).join('')} />
              </section>
            )}

            {state.phase === 'over' && (
              <section className="gh-panel gh-end" aria-labelledby="gh-end-title">
                <h2 id="gh-end-title" className="h2" tabIndex={-1} ref={endHeading}>
                  {state.outcome === 'cleared' ? (
                    <>
                      The hall is <em>quiet</em>
                    </>
                  ) : (
                    <>
                      The last candle is <em>out</em>
                    </>
                  )}
                </h2>
                <p>
                  {state.outcome === 'cleared'
                    ? `Every ghost has gone. You banished ${state.banished} of ${state.total}.`
                    : `The spirits won this time. You banished ${state.banished} before the dark came.`}
                </p>
                <dl className="gh-results">
                  <div className="gh-result">
                    <dt>Score</dt>
                    <dd>{state.score}</dd>
                  </div>
                  <div className="gh-result">
                    <dt>Best</dt>
                    <dd>
                      {best}
                      {newBest && <span className="gh-badge">New best</span>}
                    </dd>
                  </div>
                  <div className="gh-result">
                    <dt>Accuracy</dt>
                    <dd>{acc === null ? 'No knocks' : `${acc}%`}</dd>
                  </div>
                  <div className="gh-result">
                    <dt>Longest combo</dt>
                    <dd>{state.bestCombo}</dd>
                  </div>
                </dl>
                {demoUsed.current && <p className="field-hint">The spirits helped this hunt, so it does not count toward your best.</p>}
                <h3 className="h3">Letters to practice</h3>
                {practice.length > 0 ? (
                  <MorseChart letters={practice.join('')} />
                ) : (
                  <p className="muted">No letter gave you trouble. Try Medium mode next.</p>
                )}
                <div className="btn-row gh-end-actions">
                  <button type="button" className="btn btn-primary btn-large" onClick={() => begin(false)}>
                    Hunt again
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={changeRules}>
                    Change the rules
                  </button>
                </div>
              </section>
            )}
          </div>

          <div className="gh-side">
            {playing && (
              <div className="gh-target">
                {ghost !== null ? (
                  <>
                    <p className="eyebrow">The ghost carries</p>
                    <p className="gh-target-letter">
                      <span>{ghost.letter}</span>
                      {state.mode === 'apprentice' && <CodeMarks letter={ghost.letter} />}
                    </p>
                    <button type="button" className="btn btn-small" onClick={() => void play(ghost.letter)}>
                      Feel the letter
                    </button>
                  </>
                ) : (
                  <p className="gh-target-wait">The hall is still. Another one stirs.</p>
                )}
              </div>
            )}
            <div className="gh-pad">
              <TapPad
                view={view}
                controller={controller}
                label={playing ? "Morse key. Knock the ghost's letter." : 'Morse key. Warm up your knock.'}
                globalKeys
                hint="Space is your key"
              />
            </div>
            {playing && (
              <div className="btn-row gh-side-actions">
                <button type="button" className="btn btn-ghost" onClick={toggleSpirits}>
                  {demo ? 'Stop the spirits' : 'Let the spirits play'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={leave}>
                  Leave the hunt
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {message}
        </div>
      </div>
    </Layout>
  );
}
