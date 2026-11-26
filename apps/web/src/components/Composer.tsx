import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { MAX_TEXT_LENGTH } from '@knock-twice/protocol';
import { estimateDurationMs } from '@knock-twice/morse-core';
import { listen, speechInputSupported } from '../input/SpeechInput';
import { compressForMorse, type CompressOutcome } from '../net/api';
import { timingFor, updateSettings, useSettings, SPEECH_LANGS } from '../lib/settings';
import { formatDuration } from '../output/plan';

export interface ComposerSend {
  text: string;
  /** What will actually be keyed (compressed when enabled). */
  keyed: string;
  source: 'speech' | 'typed' | 'phrase';
}

/**
 * How the relay will shorten messages for the reader. In a paired room the
 * reader's shared settings decide (the relay compresses with them), so the
 * preview must use them too, or the speaker reviews something the reader
 * never feels.
 */
export interface DeliveryStyle {
  compression: 'off' | 'standard' | 'telegraphese';
  qCodes: boolean;
  wpm: number;
}

const LANG_NAMES: Record<(typeof SPEECH_LANGS)[number], string> = {
  'en-IN': 'English (India)',
  'en-US': 'English (US)',
  'hi-IN': 'Hindi (India)',
};

/**
 * The speaking side: talk or type, see how long it will take to feel, and
 * optionally compress it into telegram style first.
 */
export default function Composer({
  onSend,
  disabled = false,
  busy = false,
  sendLabel = 'Send as touch',
  delivery,
}: {
  onSend: (message: ComposerSend) => void;
  disabled?: boolean;
  busy?: boolean;
  sendLabel?: string;
  /** Set in a paired room: the reader's delivery settings, which the relay applies. */
  delivery?: DeliveryStyle | undefined;
}) {
  const settings = useSettings();
  const style: DeliveryStyle = delivery ?? { compression: settings.compression, qCodes: settings.qCodes, wpm: settings.wpm };
  const [text, setText] = useState('');
  const [source, setSource] = useState<ComposerSend['source']>('typed');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CompressOutcome | null>(null);
  const [speechOk, setSpeechOk] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const ids = { text: useId(), lang: useId(), compress: useId(), hint: useId() };

  useEffect(() => setSpeechOk(speechInputSupported()), []);
  useEffect(() => () => stopRef.current?.(), []);

  const compressing = style.compression !== 'off';
  useEffect(() => {
    const trimmed = text.trim();
    if (!compressing || trimmed === '') {
      setPreview(null);
      return;
    }
    let cancelled = false;
    const handle = setTimeout(() => {
      void compressForMorse(trimmed, {
        mode: style.compression === 'telegraphese' ? 'telegraphese' : 'standard',
        qCodes: style.qCodes,
        wpm: Math.max(5, Math.min(40, style.wpm)),
      }).then((r) => {
        if (!cancelled) setPreview(r);
      });
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [text, compressing, style.compression, style.qCodes, style.wpm]);

  const timing = delivery === undefined ? timingFor(settings) : { wpm: delivery.wpm };
  const trimmed = text.trim();
  const keyed = compressing && preview !== null && preview.original !== '' ? preview.text : trimmed;
  let estimate = 0;
  try {
    estimate = trimmed === '' ? 0 : estimateDurationMs(keyed, timing);
  } catch {
    estimate = 0;
  }
  const originalEstimate = trimmed === '' ? 0 : safeEstimate(trimmed, timing);

  const toggleListen = (): void => {
    if (listening) {
      stopRef.current?.();
      return;
    }
    setSpeechError(null);
    const handle = listen(settings.speechLang, {
      onInterim: (t) => setInterim(t),
      onFinal: (t) => {
        setText(t.slice(0, MAX_TEXT_LENGTH));
        setSource('speech');
        setInterim('');
      },
      onError: (m) => setSpeechError(m),
      onEnd: () => {
        setListening(false);
        setInterim('');
        stopRef.current = null;
      },
    });
    if (handle === null) {
      setSpeechError('Listening could not start here. You can type instead.');
      return;
    }
    stopRef.current = handle.stop;
    setListening(true);
  };

  const submit = (e?: FormEvent): void => {
    e?.preventDefault();
    // Enter must follow the same rules as the Send button, which is disabled while busy.
    if (trimmed === '' || disabled || busy) return;
    onSend({ text: trimmed, keyed: keyed === '' ? trimmed : keyed, source });
    setText('');
    setSource('typed');
    setPreview(null);
  };

  const sendPhrase = (phrase: string): void => {
    if (disabled) return;
    onSend({ text: phrase, keyed: phrase, source: 'phrase' });
  };

  return (
    <form className="composer" onSubmit={submit} aria-describedby={ids.hint}>
      <div className="composer-field">
        <label htmlFor={ids.text} className="field-label">
          Say or type a message
        </label>
        <div className="composer-input-row">
          <textarea
            id={ids.text}
            className="input composer-text"
            rows={2}
            maxLength={MAX_TEXT_LENGTH}
            value={listening && interim !== '' ? interim : text}
            onChange={(e) => {
              setText(e.target.value);
              setSource('typed');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Are you warm enough?"
            disabled={disabled}
          />
          {speechOk && (
            <button
              type="button"
              className={`btn btn-icon mic${listening ? ' is-listening' : ''}`}
              onClick={toggleListen}
              aria-pressed={listening}
              disabled={disabled}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
              </svg>
              <span className="sr-only">{listening ? 'Stop listening' : 'Speak'}</span>
            </button>
          )}
        </div>
        <p id={ids.hint} className="field-hint">
          {listening ? 'Listening. Speak now.' : 'Enter sends. Shift and Enter adds a line.'}{' '}
          {trimmed !== '' && (
            <span className="estimate">
              Takes about <strong>{formatDuration(estimate)}</strong> to feel at {style.wpm} WPM
              {compressing && preview !== null && preview.savedChars > 0 && <> (saves {formatDuration(Math.max(0, originalEstimate - estimate))})</>}.
            </span>
          )}
        </p>
        {speechError !== null && (
          <p className="field-error" role="alert">
            {speechError}
          </p>
        )}
      </div>

      {compressing && preview !== null && preview.text !== preview.original && trimmed !== '' && (
        <div className="compress-preview" aria-live="polite">
          <span className="eyebrow">{delivery === undefined ? 'Sent as telegram' : "Felt as (the reader's telegram style)"}</span>
          <span className="compress-text">{preview.text}</span>
          <span className="compress-by">{preview.provider === 'bedrock' ? 'Shortened by Amazon Bedrock' : preview.provider === 'device' ? 'Shortened on this device' : 'Shortened by the relay'}</span>
        </div>
      )}

      <div className="composer-row">
        <div className="composer-options">
          {speechOk && (
            <label className="select-label">
              <span className="sr-only">Speech language</span>
              <select
                id={ids.lang}
                className="input input-small"
                value={settings.speechLang}
                onChange={(e) => updateSettings({ speechLang: e.target.value as (typeof SPEECH_LANGS)[number] })}
              >
                {SPEECH_LANGS.map((l) => (
                  <option key={l} value={l}>
                    {LANG_NAMES[l]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {delivery === undefined ? (
            <label className="switch" htmlFor={ids.compress}>
              <input
                id={ids.compress}
                type="checkbox"
                role="switch"
                checked={compressing}
                onChange={(e) => updateSettings({ compression: e.target.checked ? 'standard' : 'off' })}
              />
              <span className="switch-track" aria-hidden="true" />
              <span>Compress for Morse</span>
            </label>
          ) : (
            <span className="muted small">
              {compressing ? `The reader gets telegram style (${style.compression}).` : 'The reader gets every word.'}
            </span>
          )}
        </div>
        <button type="submit" className="btn btn-primary" disabled={disabled || trimmed === '' || busy}>
          {busy ? 'Keying...' : sendLabel}
        </button>
      </div>

      {settings.quickPhrases.length > 0 && (
        <div className="phrases">
          <span className="eyebrow" id={`${ids.text}-phrases`}>
            Quick phrases
          </span>
          <ul className="phrase-list" aria-labelledby={`${ids.text}-phrases`}>
            {settings.quickPhrases.map((p) => (
              <li key={p}>
                <button type="button" className="chip chip-phrase" onClick={() => sendPhrase(p)} disabled={disabled}>
                  {p}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}

function safeEstimate(text: string, timing: { wpm: number; farnsworthWpm?: number }): number {
  try {
    return estimateDurationMs(text, timing);
  } catch {
    return 0;
  }
}
