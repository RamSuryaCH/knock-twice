import { useEffect, useMemo, useState } from 'react';
import { setHauntKeyDown } from '../lib/haunt';
import { useReducedMotion } from '../lib/motion';
import { browserClock } from '../output/clock';
import { IDLE_VIEW, reduce, type PlayerView } from '../output/player';
import { planPlayback } from '../output/plan';
import { Scheduler } from '../output/Scheduler';
import Candle from './Candle';
import SpiritBoard from './SpiritBoard';
import TelegraphKey from './TelegraphKey';
import TelegramTape from './TelegramTape';

/**
 * The seance table: board, key, candle and tape. Either shows a live player
 * view, or (when `idleText` is set) quietly keys that text on a silent loop.
 * Under reduced motion the loop is replaced by one still, fully printed frame.
 */
/**
 * The view to draw: the live player view while it plays, otherwise `idleText`
 * keyed on a silent loop (or one still printed frame under reduced motion).
 * Optionally shares the key state with the scenery.
 */
export function useShownView(view: PlayerView | undefined, idleText: string | undefined, publishKey = false): PlayerView {
  const reduced = useReducedMotion();
  const [loopView, setLoopView] = useState<PlayerView>(IDLE_VIEW);
  const silent = useMemo(() => new Scheduler(browserClock, []), []);
  const looping = view === undefined || !view.playing;

  useEffect(() => {
    if (idleText === undefined || !looping || reduced) return;
    let stopped = false;
    let pause: ReturnType<typeof setTimeout> | undefined;
    const run = (): void => {
      const p = silent.play(idleText, { timing: { wpm: 11 }, channels: [], onEvent: (e) => !stopped && setLoopView((v) => reduce(v, e)) });
      void p.done.then((r) => {
        if (!stopped && r === 'finished') pause = setTimeout(run, 2600);
      });
    };
    pause = setTimeout(run, 600);
    return () => {
      stopped = true;
      clearTimeout(pause);
      silent.cancel();
    };
  }, [idleText, looping, reduced, silent]);

  let shown: PlayerView;
  if (view !== undefined && (view.playing || view.text !== null)) shown = view;
  else if (idleText !== undefined && reduced) {
    const plan = planPlayback(idleText, { wpm: 11 });
    shown = { ...IDLE_VIEW, printed: plan.normalized, tape: plan.morse, current: plan.chars[0]?.label ?? null };
  } else shown = idleText !== undefined ? loopView : IDLE_VIEW;

  const keyDown = shown.keyDown;
  useEffect(() => {
    if (!publishKey) return;
    setHauntKeyDown(keyDown);
  }, [publishKey, keyDown]);
  useEffect(() => (publishKey ? () => setHauntKeyDown(false) : undefined), [publishKey]);
  return shown;
}

export default function Apparatus({
  view,
  idleText,
  tapeLabel,
  className,
  publishKey = false,
}: {
  view?: PlayerView;
  idleText?: string;
  tapeLabel?: string;
  className?: string;
  /** Share the key state with the scenery (house window, wire, pumpkins). */
  publishKey?: boolean;
}) {
  const shown = useShownView(view, idleText, publishKey);
  const target = shown.current === null ? null : shown.current;
  return (
    <div className={`apparatus ${className ?? ''}`} aria-hidden="true">
      <div className="apparatus-board">
        <SpiritBoard target={target} />
      </div>
      <div className="apparatus-bench">
        <Candle className="apparatus-candle" height={150} />
        <TelegraphKey down={shown.keyDown} className="apparatus-key" />
        <Candle className="apparatus-candle apparatus-candle-2" height={118} />
      </div>
      <TelegramTape marks={shown.tape} text={shown.printed} label={tapeLabel ?? 'INCOMING'} live={shown.playing} />
    </div>
  );
}
