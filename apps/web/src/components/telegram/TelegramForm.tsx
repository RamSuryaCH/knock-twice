import { forwardRef } from 'react';
import type { Telegram } from '../../lib/telegram';

export interface TelegramFormProps {
  telegram: Telegram;
  /** How many characters of the message are printed so far. */
  revealed: number;
  /** Morse is keying right now. */
  live: boolean;
}

/**
 * The opened letter: a period telegram form. The message is printed letter by
 * letter in step with playback. The visual print is aria-hidden; the whole
 * message is always present as plain text for screen readers and braille.
 */
const TelegramForm = forwardRef<HTMLHeadingElement, TelegramFormProps>(function TelegramForm({ telegram, revealed, live }, heading) {
  const chars = [...telegram.text];
  const done = revealed >= chars.length;
  // Group letters into unbreakable words so a line never wraps mid-word.
  const words: Array<Array<{ ch: string; i: number }>> = [[]];
  chars.forEach((ch, i) => {
    if (ch === ' ') words.push([]);
    else words[words.length - 1]?.push({ ch, i });
  });
  return (
    <article className={`tg-form${live ? ' is-live' : ''}`} aria-labelledby="tg-form-title">
      <header className="tg-form-head">
        <h2 id="tg-form-title" className="tg-company" tabIndex={-1} ref={heading}>
          Kiroween Telegraph Co.<span className="sr-only">, telegram received</span>
        </h2>
        <p className="tg-form-kind" aria-hidden="true">
          <span className={`tg-lamp${live ? ' is-on' : ''}`}>
            <span className="tg-lamp-dot" />
            {live ? 'RECEIVING' : 'TELEGRAM'}
          </span>
        </p>
      </header>

      <dl className="tg-fields">
        <div>
          <dt>Class of service</dt>
          <dd>Spirit wire</dd>
        </div>
        <div>
          <dt>Received at</dt>
          <dd>Hydesville office</dd>
        </div>
        <div>
          <dt>Sent from</dt>
          <dd>Beyond the veil</dd>
        </div>
      </dl>

      <div className="tg-body">
        <p className="sr-only">Message: {telegram.text}</p>
        <p className="tg-message" aria-hidden="true">
          {words.map((word, w) => (
            <span key={w}>
              {w > 0 && ' '}
              <span className="tg-word">
                {word.map(({ ch, i }) => (
                  <span key={i} className={i < revealed ? 'tg-ch is-printed' : 'tg-ch'}>
                    {ch}
                  </span>
                ))}
              </span>
            </span>
          ))}{' '}
          <span className={`tg-word tg-stop${done ? ' is-printed' : ''}`}>STOP</span>
        </p>
      </div>

      <p className="tg-signed">
        <span className="tg-signed-label">From</span> {telegram.from ?? 'An unknown hand'}
      </p>
      <p className="tg-fineprint">The company accepts no liability for messages sent from the other side.</p>
    </article>
  );
});

export default TelegramForm;
