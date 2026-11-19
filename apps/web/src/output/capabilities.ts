/** What this browser can do, explained in plain words for the capability panel. */
export interface Capability {
  id: 'vibrate' | 'audio' | 'flash' | 'speechIn' | 'speechOut' | 'wakeLock' | 'offline';
  label: string;
  available: boolean;
  detail: string;
}

export function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** The part of the Web Speech API we use (not in TypeScript's DOM lib). */
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

export function detectCapabilities(): Capability[] {
  const hasWindow = typeof window !== 'undefined';
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const ua = nav?.userAgent ?? '';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && (nav?.maxTouchPoints ?? 0) > 1);
  const vibrate = typeof nav?.vibrate === 'function';
  const audio = hasWindow && ('AudioContext' in window || 'webkitAudioContext' in window);
  const speechIn = speechRecognitionCtor() !== null;
  const speechOut = hasWindow && 'speechSynthesis' in window;
  const wakeLock = nav !== undefined && 'wakeLock' in nav;
  const offline = nav !== undefined && 'serviceWorker' in nav;
  return [
    {
      id: 'vibrate',
      label: 'Vibration',
      available: vibrate,
      detail: vibrate
        ? 'Messages are felt as long and short pulses.'
        : iOS
          ? 'iPhone and iPad browsers do not allow web vibration. Use sound, flash, or an Android phone for touch.'
          : 'This browser cannot vibrate. Sound and flash still work.',
    },
    {
      id: 'audio',
      label: 'Tone',
      available: audio,
      detail: audio ? 'A soft 640 Hz tone, synthesized live. Works with bone-conduction headsets.' : 'Web Audio is missing.',
    },
    {
      id: 'flash',
      label: 'Light',
      available: hasWindow,
      detail: 'Full-screen light pulses for low vision, capped at three per second for photosensitive safety.',
    },
    {
      id: 'speechIn',
      label: 'Listening',
      available: speechIn,
      detail: speechIn ? 'Speak instead of typing (English India, English US, Hindi).' : 'Speech recognition is not offered here. Typing works everywhere.',
    },
    {
      id: 'speechOut',
      label: 'Speaking',
      available: speechOut,
      detail: speechOut ? 'Tapped replies are read aloud.' : 'Replies are shown as large text only.',
    },
    {
      id: 'wakeLock',
      label: 'Screen awake',
      available: wakeLock,
      detail: wakeLock ? 'The screen stays on while you tap.' : 'Keep the screen on in system settings while tapping.',
    },
    {
      id: 'offline',
      label: 'Offline',
      available: offline,
      detail: offline ? 'Tutorial and face-to-face work with no connection.' : 'Offline mode needs a newer browser.',
    },
  ];
}
