import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getSettings, timingFor, type AppSettings } from '../lib/settings';
import { AudioChannel, FlashChannel, HapticChannel, type ChannelId } from './channels';
import { browserClock } from './clock';
import { Scheduler, type Playback, type PlaybackEvent } from './Scheduler';

/**
 * App-wide output engine: one Scheduler shared by every screen, so only one
 * message ever plays at a time, plus a tiny store for the flash overlay.
 */

let lit = false;
const litListeners = new Set<() => void>();
function setLit(value: boolean): void {
  if (lit === value) return;
  lit = value;
  for (const l of litListeners) l();
}

export function useFlashLit(): boolean {
  return useSyncExternalStore(
    (l) => {
      litListeners.add(l);
      return () => litListeners.delete(l);
    },
    () => lit,
    () => false,
  );
}

let engine: { scheduler: Scheduler; haptics: HapticChannel; audio: AudioChannel } | null = null;

export function getEngine(): { scheduler: Scheduler; haptics: HapticChannel; audio: AudioChannel } {
  if (engine === null) {
    const haptics = new HapticChannel(browserClock);
    const audio = new AudioChannel();
    const flash = new FlashChannel(browserClock, setLit);
    engine = { scheduler: new Scheduler(browserClock, [haptics, audio, flash]), haptics, audio };
  }
  return engine;
}

export function channelsFor(settings: AppSettings): ChannelId[] {
  const ids: ChannelId[] = [];
  if (settings.haptics) ids.push('haptics');
  if (settings.audio) ids.push('audio');
  if (settings.flash && settings.flashAcknowledged) ids.push('flash');
  return ids;
}

/** Visual state of the apparatus while a message plays. */
export interface PlayerView {
  playing: boolean;
  keyDown: boolean;
  /** Characters revealed so far, with spaces between words. */
  printed: string;
  /** Morse marks printed on the tape so far. */
  tape: string;
  current: string | null;
  text: string | null;
}

const IDLE: PlayerView = { playing: false, keyDown: false, printed: '', tape: '', current: null, text: null };

export function usePlayer(): {
  view: PlayerView;
  play: (text: string, overrides?: { channels?: ChannelId[]; wpm?: number }) => Promise<'finished' | 'cancelled'>;
  stop: () => void;
} {
  const [view, setView] = useState<PlayerView>(IDLE);
  const current = useRef<Playback | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      current.current?.cancel();
    };
  }, []);

  const play = useCallback((text: string, overrides: { channels?: ChannelId[]; wpm?: number } = {}) => {
    const settings = getSettings();
    const { scheduler, haptics, audio } = getEngine();
    haptics.weight = settings.pulseWeight;
    audio.frequency = settings.toneHz;
    audio.volume = settings.volume;
    const timing = overrides.wpm !== undefined ? { wpm: overrides.wpm } : timingFor(settings);
    const onEvent = (e: PlaybackEvent): void => {
      if (!mounted.current) return;
      setView((v) => reduce(v, e));
    };
    const playback = scheduler.play(text, { timing, channels: overrides.channels ?? channelsFor(settings), onEvent });
    current.current = playback;
    return playback.done;
  }, []);

  const stop = useCallback(() => {
    current.current?.cancel();
  }, []);

  return { view, play, stop };
}

export const IDLE_VIEW = IDLE;

export function reduce(v: PlayerView, e: PlaybackEvent): PlayerView {
  switch (e.type) {
    case 'start':
      return { playing: true, keyDown: false, printed: '', tape: '', current: null, text: e.plan.normalized };
    case 'char':
      return {
        ...v,
        printed: `${v.printed}${e.newWord ? ' ' : ''}${e.label.length > 1 ? `<${e.label}>` : e.label}`,
        tape: `${v.tape}${v.tape === '' ? '' : e.newWord ? ' / ' : ' '}`,
        current: e.label,
      };
    case 'element':
      return e.down ? { ...v, keyDown: true, tape: `${v.tape}${e.symbol === 'dot' ? '.' : '-'}` } : { ...v, keyDown: false };
    case 'end':
      return { ...v, playing: false, keyDown: false, current: e.reason === 'finished' ? null : v.current };
    default:
      return v;
  }
}
