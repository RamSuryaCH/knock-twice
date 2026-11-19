import { useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import MorseChart from '../components/MorseChart';
import TapPad from '../input/TapPad';
import { simulateTaps } from '../input/simulate';
import { tapAsPlayerView, useTap } from '../input/useTap';
import { Link } from '../lib/router';
import { getSettings } from '../lib/settings';
import { browserClock } from '../output/clock';
import { usePlayer } from '../output/player';
import Apparatus from '../visuals/Apparatus';

interface Lesson {
  id: string;
  title: string;
  target: string;
  story: string;
  hint: string;
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'e',
    title: 'The short knock',
    target: 'E',
    story: 'E is the most common letter in English, so Morse gave it the shortest sign: one quick knock.',
    hint: 'Tap once, quickly.',
  },
  {
    id: 't',
    title: 'The long knock',
    target: 'T',
    story: 'T is one long knock, about three times as long as a short one. Every letter is built from these two.',
    hint: 'Press and hold for a breath, then let go.',
  },
  {
    id: 'sos',
    title: 'A call through the wall',
    target: 'SOS',
    story: 'Three short, three long, three short. The most famous signal ever sent, easy to feel even in a panic.',
    hint: 'Short short short, pause, long long long, pause, short short short.',
  },
  {
    id: 'hi',
    title: 'Your first word',
    target: 'HI',
    story: 'Leave a small pause between letters. The app learns your pace from the first few knocks, so go at your own speed.',
    hint: 'H is four short. I is two short.',
  },
  {
    id: 'yes',
    title: 'Answer the medium',
    target: 'YES',
    story: 'A reply is a message like any other. Spell it, then hold your key down to send it into the room.',
    hint: 'Y is long short long long. E is short. S is short short short. Then hold to send.',
  },
];

function compact(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export default function Tutorial() {
  const [index, setIndex] = useState(0);
  const [passed, setPassed] = useState<boolean[]>(() => LESSONS.map(() => false));
  const lesson = LESSONS[index] as Lesson;
  const { view: playView, play, stop } = usePlayer();
  const cancelSim = useRef<(() => void) | null>(null);
  const [simulating, setSimulating] = useState(false);
  const { view, controller } = useTap({
    sidetone: true,
    onSend: (text) => {
      if (compact(text) === lesson.target) markPassed();
    },
  });

  const done = passed[index] === true;
  const markPassed = (): void => setPassed((p) => p.map((v, i) => (i === index ? true : v)));

  useEffect(() => {
    if (!done && compact(view.draft) === lesson.target && lesson.target !== 'YES') markPassed();
  });

  useEffect(() => {
    controller.clear();
    cancelSim.current?.();
    setSimulating(false);
    stop();
  }, [index, controller, stop]);

  useEffect(() => () => cancelSim.current?.(), []);

  const demo = (): void => {
    cancelSim.current?.();
    controller.clear();
    setSimulating(true);
    cancelSim.current = simulateTaps(controller, lesson.target, {
      clock: browserClock,
      wpm: getSettings().wpm,
      send: lesson.target === 'YES',
      onDone: () => setSimulating(false),
    });
  };

  const allDone = passed.every(Boolean);
  return (
    <Layout title="Learn to knock" sky="still">
      <div className="page page-tutorial">
        <header className="page-head">
          <p className="eyebrow">Lessons</p>
          <h1 className="h1">
            Learn to <em>knock</em>
          </h1>
          <p className="lede-small">Five short lessons. On a laptop, Space is your key. On a phone, tap the glowing pad.</p>
        </header>

        <nav aria-label="Lessons" className="lesson-nav">
          <ol>
            {LESSONS.map((l, i) => (
              <li key={l.id}>
                <button
                  type="button"
                  className={`lesson-tab${i === index ? ' is-current' : ''}${passed[i] === true ? ' is-done' : ''}`}
                  aria-current={i === index ? 'step' : undefined}
                  onClick={() => setIndex(i)}
                >
                  <span className="lesson-num" aria-hidden="true">
                    {passed[i] === true ? '\u2713' : i + 1}
                  </span>
                  <span>{l.title}</span>
                  {passed[i] === true && <span className="sr-only"> (done)</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <section className="lesson" aria-labelledby="lesson-title">
          <div className="lesson-info">
            <p className="eyebrow">
              Lesson {index + 1} of {LESSONS.length}
            </p>
            <h2 id="lesson-title" className="h2">
              {lesson.title}
            </h2>
            <p>{lesson.story}</p>
            <MorseChart letters={lesson.target} active={view.lastLetter} />
            <p className="lesson-hint">
              <strong>Try:</strong> {lesson.hint}
            </p>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => (playView.playing ? stop() : void play(lesson.target))}>
                {playView.playing ? 'Stop' : `Feel ${lesson.target}`}
              </button>
              <button type="button" className="btn btn-ghost" onClick={demo} disabled={simulating}>
                {simulating ? 'The spirits are knocking...' : 'Let the spirits knock it'}
              </button>
            </div>
            <div className={`lesson-result${done ? ' is-done' : ''}`} role="status" aria-live="polite">
              {done ? (
                <>
                  <strong>The table answers.</strong> You knocked {lesson.target}.{' '}
                  {index + 1 < LESSONS.length ? (
                    <button type="button" className="btn btn-primary btn-small" onClick={() => setIndex(index + 1)}>
                      Next lesson
                    </button>
                  ) : (
                    <Link to="/face" className="btn btn-primary btn-small">
                      Try a real conversation
                    </Link>
                  )}
                </>
              ) : (
                <span className="muted">Knock {lesson.target} to continue.</span>
              )}
            </div>
            {allDone && (
              <p className="lesson-graduate">
                All five lessons done. You can now <Link to="/pair">pair two devices</Link>.
              </p>
            )}
          </div>
          <div className="lesson-stage">
            <TapPad view={view} controller={controller} label={`Morse key. Knock ${lesson.target}.`} globalKeys hint="Space is your key" />
            <Apparatus view={playView.playing ? playView : tapAsPlayerView(view)} tapeLabel={playView.playing ? 'INCOMING' : 'YOUR KNOCKS'} />
          </div>
        </section>
      </div>
    </Layout>
  );
}
