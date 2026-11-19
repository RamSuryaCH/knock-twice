import { speechRecognitionCtor, type SpeechRecognitionLike } from '../output/capabilities';

/**
 * Thin wrapper over the Web Speech API. Recognition is optional everywhere:
 * when the browser lacks it, callers show the typed field only.
 */

export interface ListenHandlers {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export function speechInputSupported(): boolean {
  return speechRecognitionCtor() !== null;
}

export function listen(lang: string, handlers: ListenHandlers): { stop: () => void } | null {
  const Ctor = speechRecognitionCtor();
  if (Ctor === null) return null;
  let recognition: SpeechRecognitionLike;
  try {
    recognition = new Ctor();
  } catch {
    return null;
  }
  recognition.lang = lang;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    let interim = '';
    let final = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result === undefined) continue;
      if (result.isFinal) final += result[0].transcript;
      else interim += result[0].transcript;
    }
    if (final.trim() !== '') handlers.onFinal(final.trim());
    else if (interim.trim() !== '') handlers.onInterim(interim.trim());
  };
  recognition.onerror = (event) => {
    handlers.onError(
      event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Microphone permission was refused. You can type instead.'
        : event.error === 'no-speech'
          ? 'No speech heard. Try again closer to the microphone.'
          : 'Listening stopped. You can type instead.',
    );
  };
  recognition.onend = () => handlers.onEnd();
  try {
    recognition.start();
  } catch {
    return null;
  }
  return { stop: () => recognition.stop() };
}

/** Read a tapped reply aloud. Picks a voice for the chosen language when one exists. */
export function speak(text: string, lang: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const synth = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(text.toLowerCase());
  utterance.lang = lang;
  const voice = synth.getVoices().find((v) => v.lang === lang) ?? synth.getVoices().find((v) => v.lang.startsWith(lang.slice(0, 2)));
  if (voice !== undefined) utterance.voice = voice;
  utterance.rate = 0.95;
  synth.cancel();
  synth.speak(utterance);
}
