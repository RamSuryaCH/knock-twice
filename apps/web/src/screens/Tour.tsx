import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import MorseChart from '../components/MorseChart';
import Thread, { type ThreadItem } from '../components/Thread';
import { speak } from '../input/SpeechInput';
import TapPad from '../input/TapPad';
import { simulateTaps } from '../input/simulate';
import { tapAsPlayerView, useTap } from '../input/useTap';
import { Link } from '../lib/router';
import { getSettings } from '../lib/settings';
import { compressForMorse, type CompressOutcome } from '../net/api';
import { browserClock } from '../output/clock';
import { usePlayer } from '../output/player';
import { formatDuration } from '../output/plan';
import Apparatus from '../visuals/Apparatus';

type Stage = 'intro' | 'sending' | 'reply' | 'done';

const QUESTION = 'Are you okay?';
const TOUR_WPM = 16;

const STAGES: ReadonlyArray<{ id: Stage; label: string }> = [
  { id: 'intro', label: 'A friend speaks' },
  { id: 'sending', label: 'You feel it' },
  { id: 'reply', label: 'You knock back' },
  { id: 'done', label: 'They hear you' },
];

/**
 * The judge quick tour: the full two-way loop on one laptop in under a minute,
 * with a simulated friend. Space is the key; "Let the spirits answer" taps for you.
 */
export default function Tour() {
  const [stage, setStage] = useState<Stage>('intro');
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [items, setItems] = useState<ThreadItem[]>([]);
  const [compressed, setCompressed] = useState<CompressOutcome | null>(null);
  const [simulating, setSimulating] = useState(false);
  const cancelSim = useRef<(() => void) | null>(null);
  const { view: playView, play, stop } = usePlayer();
  const replyStage = stage === 'reply';

  const { view, controller } = useTap({
    sidetone: true,
    onSend: (text) => {
      if (!replyStageRef.current) return;
      setItems((list) => [...list, { id: `t${Date.now()}`, text, from: 'tapper', at: Date.now() }]);
      if (getSettings().speakReplies) speak(text, getSettings().speechLang);
      setStage('done');
    },
  });
  const replyStageRef = useRef(replyStage);
  replyStageRef.current = replyStage;

  useEffect(() => {
    if (startedAt === null || stage === 'done') return;
    const t = setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => clearInterval(t);
  }, [startedAt, stage]);

  useEffect(
    () => () => {
      cancelSim.current?.();
    },
    [],
  );

  const send = async (): Promise<void> => {
    setStartedAt(Date.now());
    setElapsed(0);
    setStage('sending');
    const c = await compressForMorse(QUESTION, { mode: 'standard', qCodes: false, wpm: TOUR_WPM });
    setCompressed(c);
    setItems([{ id: 's1', text: QUESTION, from: 'speaker', at: Date.now(), original: undefined }]);
    const result = await play(c.text, { wpm: TOUR_WPM });
    if (result === 'finished') {
      setStage('reply');
      controller.clear();
    }
  };

  const skipPlayback = (): void => {
    stop();
    setStage('reply');
    controller.clear();
  };

  const spirits = (): void => {
    cancelSim.current?.();
    controller.clear();
    setSimulating(true);
    cancelSim.current = simulateTaps(controller, 'YES', {
      clock: browserClock,
      wpm: getSettings().wpm,
      send: true,
      onDone: () => setSimulating(false),
    });
  };

  const restart = (): void => {
    cancelSim.current?.();
    stop();
    controller.clear();
    setItems([]);
    setCompressed(null);
    setStartedAt(null);
    setElapsed(0);
    setStage('intro');
  };

  const stageIndex = STAGES.findIndex((s) => s.id === stage);
  const seconds = Math.round(elapsed / 1000);
  return (
    <Layout title="Judge tour" sky="still">
      <div className="page page-tour">
        <header className="page-head page-head-row">
          <div>
            <p className="eyebrow">Judge quick tour</p>
            <h1 className="h1">
              The whole loop <em>in a minute</em>
            </h1>
          </div>
          <p className="tour-clock" aria-live="off">
            <span className="tour-clock-num">{String(Math.floor(seconds / 60)).padStart(1, '0')}:{String(seconds % 60).padStart(2, '0')}</span>
            <span className="tour-clock-label">elapsed</span>
          </p>
        </header>

        <ol className="tour-rail" aria-label="Tour progress">
          {STAGES.map((s, i) => (
            <li key={s.id} className={i < stageIndex ? 'is-done' : i === stageIndex ? 'is-current' : ''} aria-current={i === stageIndex ? 'step' : undefined}>
              <span className="rail-dot" aria-hidden="true" />
              {s.label}
            </li>
          ))}
        </ol>

        <div className="tour-grid">
          <section className="tour-panel" aria-labelledby="tour-step-title">
            {stage === 'intro' && (
              <>
                <h2 id="tour-step-title" className="h3">
                  1. A friend speaks
                </h2>
                <p>
                  Imagine your friend cannot see or hear. You ask, out loud: <q className="quote">{QUESTION}</q>
                </p>
                <p className="muted">
                  Knock Twice shortens it into telegram style and keys it as Morse: vibration on Android phones, a soft tone here, and the
                  spirit board for everyone watching.
                </p>
                <button type="button" className="btn btn-primary btn-large" onClick={() => void send()}>
                  Send it as touch
                </button>
              </>
            )}
            {stage === 'sending' && (
              <>
                <h2 id="tour-step-title" className="h3">
                  2. Your friend feels it
                </h2>
                {compressed !== null && (
                  <p>
                    Sent as <strong className="telegram-text">{compressed.text}</strong>, which takes {formatDuration(compressed.estimatedMs)} at {TOUR_WPM} WPM
                    instead of {formatDuration(compressed.originalEstimatedMs)}.
                  </p>
                )}
                <p className="tour-live" aria-live="polite">
                  {playView.printed === '' ? 'Keying...' : `Felt so far: ${playView.printed}`}
                </p>
                <button type="button" className="btn btn-ghost" onClick={skipPlayback}>
                  Skip ahead
                </button>
              </>
            )}
            {stage === 'reply' && (
              <>
                <h2 id="tour-step-title" className="h3">
                  3. Now you are the reader. Knock back YES.
                </h2>
                <p>
                  Press <kbd>Space</kbd> like a telegraph key. Short is a dot, long is a dash. When you finish, hold <kbd>Space</kbd> for a
                  second to send.
                </p>
                <MorseChart letters="YES" active={view.lastLetter} />
                <button type="button" className="btn" onClick={spirits} disabled={simulating}>
                  {simulating ? 'The spirits are knocking...' : 'Let the spirits answer for me'}
                </button>
              </>
            )}
            {stage === 'done' && (
              <>
                <h2 id="tour-step-title" className="h3">
                  4. They hear you
                </h2>
                <p>
                  Your knocks were decoded on this device, learned at your own speed, and spoken aloud. That was the whole conversation in{' '}
                  <strong>{seconds} seconds</strong>: speech, compression, touch, taps and voice.
                </p>
                <div className="btn-row">
                  <Link to="/pair" className="btn btn-primary">
                    Try it on two devices
                  </Link>
                  <Link to="/face" className="btn btn-ghost">
                    Face to face on one phone
                  </Link>
                  <button type="button" className="btn btn-ghost" onClick={restart}>
                    Run it again
                  </button>
                </div>
              </>
            )}
            <Thread items={items} me="both" emptyText="The conversation will appear here." />
          </section>

          <section className="tour-stage" aria-label="Seance table">
            {(stage === 'reply' || stage === 'done') && (
              <TapPad view={view} controller={controller} label="Morse key. Knock YES, then hold to send." globalKeys disabled={stage === 'done'} hint="Space is your key" />
            )}

            <Apparatus view={playView.playing ? playView : stage === 'reply' || stage === 'done' ? tapAsPlayerView(view) : playView} tapeLabel={playView.playing ? 'INCOMING' : 'YOUR KNOCKS'} />
          </section>
        </div>
      </div>
    </Layout>
  );
}
