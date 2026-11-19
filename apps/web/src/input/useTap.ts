import { useEffect, useMemo, useRef, useState } from 'react';
import { getSettings } from '../lib/settings';
import { browserClock } from '../output/clock';
import { getEngine, type PlayerView } from '../output/player';
import { TapController, type TapEvent, type TapState } from './TapController';

export interface UseTapOptions {
  onSend?: (text: string) => void;
  onEvent?: (event: TapEvent) => void;
  /** Play a sidetone while the key is held (on for hearing practice, off for the tapper). */
  sidetone?: boolean;
  initialWpm?: number;
}

export interface TapView extends TapState {
  /** Morse marks keyed in the current message, for the tape. */
  marks: string;
  /** Last decoded letter, for the planchette. */
  lastLetter: string | null;
  /** Message for the screen reader live region. */
  announcement: string;
}

/** One TapController for the component's life, wired to haptic ticks, sidetone and React state. */
export function useTap(options: UseTapOptions = {}): { view: TapView; controller: TapController } {
  const ref = useRef(options);
  ref.current = options;
  const [state, setState] = useState<TapState>({ draft: '', pending: '', pressed: false, armed: false, wpm: 12, predictions: [] });
  const [marks, setMarks] = useState('');
  const [lastLetter, setLastLetter] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const controller = useMemo(
    () =>
      new TapController({
        clock: browserClock,
        initialWpm: options.initialWpm ?? getSettings().wpm,
        onChange: (s) => {
          setState(s);
          const { audio } = getEngine();
          if (ref.current.sidetone === true && getSettings().audio) {
            if (s.pressed) audio.toneOn();
            else audio.toneOff();
          }
        },
        onEvent: (e) => {
          const { haptics } = getEngine();
          switch (e.type) {
            case 'symbol':
              if (getSettings().haptics) haptics.tick(e.symbol === 'dot' ? 10 : 24);
              setMarks((m) => `${m}${e.symbol === 'dot' ? '.' : '-'}`);
              break;
            case 'letter':
              setMarks((m) => `${m} `);
              setLastLetter(e.char);
              setAnnouncement(e.char === ' ' ? 'space' : e.char);
              break;
            case 'unknown':
              setMarks((m) => `${m} `);
              setAnnouncement('unknown letter');
              break;
            case 'erase':
              setAnnouncement('erased');
              break;
            case 'accept':
              setLastLetter(null);
              setAnnouncement(`added ${e.word.toLowerCase()}`);
              break;
            case 'armed':
              if (getSettings().haptics) haptics.tick(60);
              setAnnouncement('release to send');
              break;
            case 'send':
              setMarks('');
              setLastLetter(null);
              setAnnouncement(`sent: ${e.text.toLowerCase()}`);
              ref.current.onSend?.(e.text);
              break;
            default:
              break;
          }
          ref.current.onEvent?.(e);
        },
      }),
    [],
  );

  useEffect(() => {
    controller.resume();
    return () => controller.dispose();
  }, [controller]);

  return { view: { ...state, marks, lastLetter, announcement }, controller };
}

/** Show the tapper's own keying on the seance apparatus (board, key, tape). */
export function tapAsPlayerView(v: TapView): PlayerView {
  return {
    playing: false,
    keyDown: v.pressed,
    printed: v.draft.trim(),
    tape: v.marks,
    current: v.lastLetter,
    text: v.draft === '' && v.marks === '' ? null : v.draft,
  };
}
