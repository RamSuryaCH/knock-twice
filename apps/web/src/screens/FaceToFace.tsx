import { useEffect, useState } from 'react';
import Composer, { type ComposerSend } from '../components/Composer';
import Layout from '../components/Layout';
import Thread, { type ThreadItem } from '../components/Thread';
import { speak } from '../input/SpeechInput';
import TapPad from '../input/TapPad';
import { useTap } from '../input/useTap';
import { getSettings, useSettings } from '../lib/settings';
import { usePlayer } from '../output/player';
import TelegraphKey from '../visuals/TelegraphKey';
import TelegramTape from '../visuals/TelegramTape';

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
  const { view, controller } = useTap({
    onSend: (text) => {
      setItems((list) => [...list, { id: `t${Date.now()}`, text, from: 'tapper', at: Date.now() }]);
      if (getSettings().speakReplies) speak(text, getSettings().speechLang);
    },
  });

  // Keep the screen awake while two people are talking.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock
      ?.request('screen')
      .then((l) => {
        lock = l;
      })
      .catch(() => undefined);
    return () => {
      void lock?.release();
    };
  }, []);

  const onSend = (m: ComposerSend): void => {
    setItems((list) => [
      ...list,
      { id: `s${Date.now()}`, text: m.keyed, original: m.keyed !== m.text ? m.text : undefined, from: 'speaker', at: Date.now() },
    ]);
    void play(m.keyed);
  };

  return (
    <Layout title="Face to face" bare>
      <div className={`f2f${flipped ? ' is-flipped' : ''}`}>
        <section className="f2f-speaker" aria-labelledby="f2f-speaker-title">
          <div className="f2f-speaker-inner">
            <div className="f2f-head">
              <h1 id="f2f-speaker-title" className="h3">
                Face to face <span className="muted">for the speaker</span>
              </h1>
              <div className="btn-row">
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

        <section className="f2f-reader" aria-labelledby="f2f-reader-title">
          <h2 id="f2f-reader-title" className="sr-only">
            Reader's key
          </h2>
          <TapPad view={view} controller={controller} label="Reader's Morse key. Tap to reply, hold to send." size="full" />
        </section>
      </div>
    </Layout>
  );
}
