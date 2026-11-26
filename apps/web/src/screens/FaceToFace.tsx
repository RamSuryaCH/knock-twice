import { useRef, useState } from 'react';
import Composer, { type ComposerSend } from '../components/Composer';
import Layout from '../components/Layout';
import Thread, { type ThreadItem } from '../components/Thread';
import { speak } from '../input/SpeechInput';
import TapPad from '../input/TapPad';
import { useTap } from '../input/useTap';
import { useReducedMotion } from '../lib/motion';
import { getSettings, useSettings } from '../lib/settings';
import { useWakeLock } from '../lib/wake-lock';
import { usePlayer } from '../output/player';
import TelegraphKey from '../visuals/TelegraphKey';
import TelegramTape from '../visuals/TelegramTape';
import '../styles/screens.css';

/**
 * One device, two people. The top half is for the speaker (it can flip to
 * face them across a table); the bottom half is the reader's Morse key.
 * Works fully offline.
 */
export default function FaceToFace() {
  const settings = useSettings();
  const [flipped, setFlipped] = useState(false);
  const [items, setItems] = useState<ThreadItem[]>([]);
  const { view: playView, play, stop } = usePlayer();
  const reduceMotion = useReducedMotion();
  const readerRef = useRef<HTMLElement>(null);
  // Message ids must stay unique even when two arrive in the same millisecond.
  const seq = useRef(0);
  const nextId = (prefix: 's' | 't'): string => {
    seq.current += 1;
    return `${prefix}${Date.now()}-${seq.current}`;
  };
  const { view, controller } = useTap({
    onSend: (text) => {
      setItems((list) => [...list, { id: nextId('t'), text, from: 'tapper', at: Date.now() }]);
      if (getSettings().speakReplies) speak(text, getSettings().speechLang);
    },
  });

  // Keep the screen awake while two people are talking.
  useWakeLock();

  const onSend = (m: ComposerSend): void => {
    setItems((list) => [
      ...list,
      { id: nextId('s'), text: m.keyed, original: m.keyed !== m.text ? m.text : undefined, from: 'speaker', at: Date.now() },
    ]);
    void play(m.keyed);
  };

  // On a phone the key sits far below the composer. Bring it into view and
  // give it focus, so a keyboard or screen reader user lands on the key itself.
  const goToReader = (): void => {
    const region = readerRef.current;
    if (region === null) return;
    const surface = region.querySelector<HTMLElement>('.tappad-surface');
    surface?.focus({ preventScroll: true });
    region.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <Layout title="Face to face" bare sky="still">
      <div className={`f2f${flipped ? ' is-flipped' : ''}`}>
        <section className="f2f-speaker" aria-labelledby="f2f-speaker-title">
          <div className="f2f-speaker-inner">
            <div className="f2f-head">
              <h1 id="f2f-speaker-title" className="h3">
                Face to face <span className="muted">for the speaker</span>
              </h1>
              <div className="btn-row">
                <button type="button" className="btn btn-ghost btn-small f2f-jump" onClick={goToReader}>
                  Go to the reader's key
                </button>
                <button type="button" className="btn btn-ghost btn-small" aria-pressed={flipped} onClick={() => setFlipped((f) => !f)}>
                  {flipped ? 'Unflip' : 'Flip to face across'}
                </button>
                {playView.playing && (
                  <button type="button" className="btn btn-small" onClick={stop}>
                    Stop keying
                  </button>
                )}
              </div>
            </div>
            <Composer onSend={onSend} busy={playView.playing} />
            <div className="f2f-output" aria-hidden="true">
              <TelegraphKey down={playView.keyDown} className="f2f-key" />
              <TelegramTape marks={playView.tape} text={playView.printed} label="TO READER" live={playView.playing} />
            </div>
            <Thread
              items={items}
              me="both"
              onReplay={(m) => void play(m.text)}
              emptyText={`Messages are felt at ${settings.wpm} WPM. Replies are spoken aloud.`}
            />
          </div>
        </section>

        <section className="f2f-reader" ref={readerRef} aria-labelledby="f2f-reader-title">
          <h2 id="f2f-reader-title" className="sr-only">
            Reader's key
          </h2>
          <TapPad view={view} controller={controller} label="Reader's Morse key. Tap to reply, hold to send." size="full" />
        </section>
      </div>
    </Layout>
  );
}
