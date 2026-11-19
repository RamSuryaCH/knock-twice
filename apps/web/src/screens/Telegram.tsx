import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import Layout from '../components/Layout';
import QrCode from '../components/QrCode';
import Envelope from '../components/telegram/Envelope';
import TelegramForm from '../components/telegram/TelegramForm';
import WaxSeal from '../components/telegram/WaxSeal';
import { useReducedMotion } from '../lib/motion';
import { encodeQr } from '../lib/qr';
import { Link, navigate } from '../lib/router';
import { timingFor, useSettings } from '../lib/settings';
import {
  MAX_FROM_CHARS,
  MAX_MESSAGE_CHARS,
  TELEGRAM_PATH,
  encodeTelegram,
  hasTelegramParam,
  parseTelegramHash,
  prepareTelegram,
  telegramHash,
  telegramUrl,
  type Telegram as TelegramMessage,
} from '../lib/telegram';
import { formatDuration, planPlayback } from '../output/plan';
import { usePlayer } from '../output/player';
import Apparatus from '../visuals/Apparatus';
import TelegramTape from '../visuals/TelegramTape';
import '../styles/telegram.css';

/** Length of the opening sequence (seal cracks, flap lifts, letter rises). */
const OPEN_MS = 1250;

function readHash(): string {
  return typeof window === 'undefined' ? '' : window.location.hash;
}

/**
 * Haunted telegram. With no payload in the hash it is the composer; with
 * `#m=...` it is the sealed envelope for the recipient. The message never
 * leaves the URL hash, so no server ever sees it.
 */
export default function Telegram() {
  const [hash, setHash] = useState(readHash);

  useEffect(() => {
    // Only a new payload, or no hash at all, changes the view. In-page
    // anchors such as the skip link (#main) leave the telegram open.
    const sync = (): void => {
      const next = readHash();
      if (next === '' || next === '#' || hasTelegramParam(next)) setHash(next);
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);

  const state = useMemo(() => parseTelegramHash(hash), [hash]);

  // Switching view inside the page (open your own link, send your own) is a
  // new screen: move focus to its heading, as a route change would.
  const viewKey = `${state.kind}|${hash}`;
  const lastView = useRef(viewKey);
  useEffect(() => {
    if (lastView.current === viewKey) return;
    lastView.current = viewKey;
    const h1 = document.querySelector('#main h1');
    if (h1 instanceof HTMLElement) {
      h1.setAttribute('tabindex', '-1');
      h1.focus();
    }
  }, [viewKey]);

  const toCompose = (): void => setHash('');
  const openHere = (t: TelegramMessage): void => {
    window.location.hash = telegramHash(t);
  };

  if (state.kind === 'telegram') return <ReceiveView key={hash} telegram={state.telegram} onCompose={toCompose} />;
  if (state.kind === 'invalid') return <CrumbledView onCompose={toCompose} />;
  return <ComposeView onOpenHere={openHere} />;
}

/** A link back to an empty composer that also resets the in-page view. */
function ComposeLink({ onCompose, className, children }: { onCompose: () => void; className: string; children: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>): void => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(TELEGRAM_PATH);
    onCompose();
  };
  return (
    <Link to={TELEGRAM_PATH} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}

// ---------------------------------------------------------------- compose

function describeRemoved(chars: readonly string[]): string {
  const shown = chars.slice(0, 8).map((c) => (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(c) ? `"${c}"` : `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`));
  const more = chars.length > 8 ? ` and ${chars.length - 8} more` : '';
  return `${shown.join(', ')}${more}`;
}

function ComposeView({ onOpenHere }: { onOpenHere: (t: TelegramMessage) => void }) {
  const settings = useSettings();
  const ids = { text: useId(), from: useId(), shorten: useId(), hint: useId(), count: useId(), error: useId(), link: useId() };
  const [message, setMessage] = useState('');
  const [from, setFrom] = useState('');
  const [shorten, setShorten] = useState(settings.compression !== 'off');
  const [error, setError] = useState<string | null>(null);
  const [sealed, setSealed] = useState<{ key: string; url: string; telegram: TelegramMessage } | null>(null);
  const [countStatus, setCountStatus] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [canShare, setCanShare] = useState(false);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const linkRef = useRef<HTMLInputElement | null>(null);
  const { view, play, stop } = usePlayer();

  const prepared = useMemo(
    () => prepareTelegram(message, { shorten, mode: settings.compression === 'telegraphese' ? 'telegraphese' : 'standard', from }),
    [message, shorten, from, settings.compression],
  );
  const { wpm, farnsworth, farnsworthWpm } = settings;
  const plan = useMemo(
    () => planPlayback(prepared.telegram.text, timingFor({ wpm, farnsworth, farnsworthWpm })),
    [prepared.telegram.text, wpm, farnsworth, farnsworthWpm],
  );
  const key = encodeTelegram(prepared.telegram);
  const current = sealed !== null && sealed.key === key ? sealed : null;
  const empty = prepared.telegram.text === '';

  useEffect(() => {
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  // Announce the count once typing pauses, not on every keystroke.
  useEffect(() => {
    if (message === '') {
      setCountStatus('');
      return;
    }
    const t = setTimeout(() => setCountStatus(`${message.length} of ${MAX_MESSAGE_CHARS} characters used.`), 900);
    return () => clearTimeout(t);
  }, [message]);

  // After sealing, move focus to the link so it can be copied at once.
  const sealedUrl = current?.url;
  useEffect(() => {
    if (sealedUrl === undefined) return;
    linkRef.current?.focus();
    linkRef.current?.select();
  }, [sealedUrl]);

  const needText = (): boolean => {
    if (!empty) return false;
    setError(message.trim() === '' ? 'Write a message first. The spirits need something to carry.' : 'None of those characters can travel by Morse. Try letters and numbers.');
    textRef.current?.focus();
    return true;
  };

  const feel = (): void => {
    if (needText()) return;
    void play(prepared.telegram.text);
  };

  const seal = (): void => {
    if (needText()) return;
    stop();
    setCopyStatus('');
    setSealed({ key, url: telegramUrl(window.location.origin, prepared.telegram), telegram: prepared.telegram });
  };

  const copy = async (): Promise<void> => {
    if (current === null) return;
    try {
      if (navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(current.url);
        setCopyStatus('Link copied. Send it to someone who should hear it.');
        return;
      }
    } catch {
      // Fall through to manual copy.
    }
    linkRef.current?.focus();
    linkRef.current?.select();
    setCopyStatus('This browser would not copy for us. The link is selected, so press Control C or Command C.');
  };

  const share = async (): Promise<void> => {
    if (current === null) return;
    try {
      await navigator.share({ title: 'A haunted telegram', text: 'Someone knocked. Break the seal to feel the message.', url: current.url });
    } catch {
      // The share sheet was closed. Nothing to do.
    }
  };

  const qrFits = useMemo(() => {
    if (current === null) return false;
    try {
      encodeQr(current.url);
      return true;
    } catch {
      return false;
    }
  }, [current]);

  const showLive = view.playing || (view.text !== null && view.text === prepared.telegram.text);
  const tapeMarks = showLive ? view.tape : plan.morse;
  const tapeText = showLive ? view.printed : plan.normalized;

  return (
    <Layout title="Haunted telegram">
      <div className="page tg-page">
        <header className="page-head">
          <p className="eyebrow">Kiroween telegraph</p>
          <h1 className="h1">
            Send a haunted <em>telegram</em>
          </h1>
          <p className="lede-small">
            Write a few words. We key them into Morse and seal them in wax inside a link. Whoever opens it feels your message as
            vibration and hears it as a tone. The words live only in the link, never on our server.
          </p>
        </header>

        <div className="tg-compose">
          <section className="card tg-card" aria-labelledby="tg-write-title">
            <h2 id="tg-write-title" className="h3">
              Write it
            </h2>

            <div className="tg-field">
              <div className="tg-label-row">
                <label className="field-label" htmlFor={ids.text}>
                  Your message
                </label>
                <span id={ids.count} className={`tg-count${message.length >= MAX_MESSAGE_CHARS ? ' is-full' : ''}`} aria-hidden="true">
                  {message.length} / {MAX_MESSAGE_CHARS}
                </span>
              </div>
              <textarea
                id={ids.text}
                ref={textRef}
                className="input tg-textarea"
                rows={4}
                maxLength={MAX_MESSAGE_CHARS}
                value={message}
                placeholder="Knock twice if you can hear me"
                aria-describedby={`${ids.hint}${error !== null ? ` ${ids.error}` : ''}`}
                aria-invalid={error !== null ? true : undefined}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setError(null);
                }}
              />
              <p id={ids.hint} className="field-hint">
                Up to {MAX_MESSAGE_CHARS} characters. Letters, numbers and common punctuation travel by Morse.
              </p>
              <p className="sr-only" role="status" aria-live="polite">
                {countStatus}
              </p>
              <div aria-live="polite">
                {error !== null && (
                  <p id={ids.error} className="field-error">
                    {error}
                  </p>
                )}
                {prepared.removed.length > 0 && (
                  <p className="field-hint tg-removed">The telegraph cannot carry {describeRemoved(prepared.removed)}, so we left them out.</p>
                )}
              </div>
            </div>

            <div className="tg-field">
              <label className="field-label" htmlFor={ids.from}>
                Signed <span className="muted">(optional)</span>
              </label>
              <input
                id={ids.from}
                className="input"
                type="text"
                maxLength={MAX_FROM_CHARS}
                value={from}
                autoComplete="off"
                placeholder="A friend"
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>

            <div className="tg-field">
              <label className="switch" htmlFor={ids.shorten}>
                <input id={ids.shorten} type="checkbox" role="switch" checked={shorten} onChange={(e) => setShorten(e.target.checked)} />
                <span className="switch-track" aria-hidden="true" />
                <span>Shorten to telegram style</span>
              </label>
              <p className="field-hint">"Are you okay?" becomes "R U OK?", so it arrives in about half the time.</p>
            </div>

            <div className="btn-row tg-actions">
              {view.playing ? (
                <button type="button" className="btn" onClick={stop}>
                  Stop
                </button>
              ) : (
                <button type="button" className="btn" onClick={feel}>
                  Feel it first
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={seal}>
                Seal the telegram
              </button>
            </div>
          </section>

          <section className="card tg-card tg-preview" aria-labelledby="tg-preview-title">
            <h2 id="tg-preview-title" className="h3">
              How it will knock
            </h2>
            <TelegramTape marks={tapeMarks} text={tapeText} label="PREVIEW" live={view.playing} className="tg-tape" />
            {empty ? (
              <p className="muted tg-preview-empty">Your message appears here as dots and dashes.</p>
            ) : (
              <dl className="tg-preview-facts">
                <div>
                  <dt>Arrives as</dt>
                  <dd className="tg-mono">{prepared.telegram.text}</dd>
                </div>
                {prepared.telegram.from !== undefined && (
                  <div>
                    <dt>Signed</dt>
                    <dd className="tg-mono">{prepared.telegram.from}</dd>
                  </div>
                )}
                <div>
                  <dt>Time to feel</dt>
                  <dd>
                    About {formatDuration(plan.totalMs)} at {settings.wpm} WPM
                    {prepared.shortened && <span className="muted">, shortened from {prepared.original.length} to {prepared.telegram.text.length} characters</span>}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        </div>

        {current !== null && (
          <section className="card tg-card tg-sealed" aria-labelledby="tg-sealed-title">
            <div className="tg-sealed-art">
              <WaxSeal size={84} />
            </div>
            <div className="tg-sealed-main">
              <h2 id="tg-sealed-title" className="h3">
                Sealed in wax
              </h2>
              <p className="muted">Anyone with this link can break the seal. It holds the message itself, so share it with care.</p>
              <label className="field-label" htmlFor={ids.link}>
                Telegram link
              </label>
              <input id={ids.link} ref={linkRef} className="input tg-link" type="text" readOnly value={current.url} onFocus={(e) => e.target.select()} />
              <div className="btn-row tg-actions">
                <button type="button" className="btn btn-primary" onClick={() => void copy()}>
                  Copy link
                </button>
                {canShare && (
                  <button type="button" className="btn" onClick={() => void share()}>
                    Share
                  </button>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => onOpenHere(current.telegram)}>
                  Open it yourself
                </button>
              </div>
              <p className="tg-copy-status" role="status" aria-live="polite">
                {copyStatus}
              </p>
            </div>
            <div className="tg-sealed-qr">
              {qrFits ? (
                <>
                  <QrCode value={current.url} label="QR code for the telegram link" size={168} />
                  <p className="field-hint">Or scan it with another phone.</p>
                </>
              ) : (
                <p className="field-hint">This telegram is too long for a QR code. Share the link instead.</p>
              )}
            </div>
          </section>
        )}
      </div>
    </Layout>
  );
}

// ---------------------------------------------------------------- receive

type Phase = 'sealed' | 'opening' | 'open';

function ReceiveView({ telegram, onCompose }: { telegram: TelegramMessage; onCompose: () => void }) {
  const [phase, setPhase] = useState<Phase>('sealed');
  const [played, setPlayed] = useState(false);
  const reduced = useReducedMotion();
  const { view, play, stop } = usePlayer();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const status = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    if (phase !== 'opening') return;
    const t = setTimeout(() => setPhase('open'), reduced ? 0 : OPEN_MS);
    return () => clearTimeout(t);
  }, [phase, reduced]);

  useEffect(() => {
    if (phase !== 'open') return;
    heading.current?.focus({ preventScroll: false });
    setPlayed(true);
    void play(telegram.text);
  }, [phase, play, telegram.text]);

  const breakSeal = (): void => {
    setPhase('opening');
    // The button is about to go; keep focus on the status that explains why.
    status.current?.focus();
  };

  const printedCount = view.printed.replace(/<[A-Z]+>/g, '#').length;
  const total = [...telegram.text].length;
  const revealed = view.playing ? Math.min(printedCount, total) : played && view.text !== null ? total : 0;

  let statusText = '';
  if (phase === 'opening') statusText = 'The seal breaks.';
  else if (phase === 'open' && view.playing) statusText = 'The telegram is knocking now, as touch and tone.';
  else if (phase === 'open' && played && view.text !== null) statusText = 'The telegram has ended. Feel it again whenever you like.';

  return (
    <Layout title="A telegram from beyond">
      <div className={`page tg-page tg-receive is-${phase}`}>
        <header className="page-head tg-receive-head">
          <p className="eyebrow">Kiroween telegraph</p>
          <h1 className="h1">
            A telegram from <em>beyond</em>
          </h1>
          {phase !== 'open' && (
            <p className="lede-small">
              Someone sealed a message for you in Morse code. Break the seal and it will knock: your phone vibrates each letter and a soft
              tone plays with it.
            </p>
          )}
        </header>

        <p ref={status} className="tg-status" role="status" aria-live="polite" tabIndex={-1}>
          {statusText}
        </p>

        {phase !== 'open' ? (
          <div className="tg-stage">
            <Envelope phase={phase} />
            {phase === 'sealed' && (
              <div className="tg-break">
                <button type="button" className="btn btn-primary btn-large" onClick={breakSeal}>
                  Break the seal
                </button>
                <p className="field-hint">On iPhone there is no vibration, so you will hear the tone instead.</p>
              </div>
            )}
          </div>
        ) : (
          <div className="tg-opened">
            <TelegramForm ref={heading} telegram={telegram} revealed={revealed} live={view.playing} />
            <div className="tg-opened-side">
              <Apparatus view={view} tapeLabel="FROM BEYOND" className="tg-apparatus" />
              <div className="btn-row tg-actions">
                {view.playing ? (
                  <button type="button" className="btn" onClick={stop}>
                    Stop
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => void play(telegram.text)}>
                    Feel it again
                  </button>
                )}
                <Link to="/face" className="btn">
                  Knock a reply
                </Link>
                <ComposeLink onCompose={onCompose} className="btn btn-ghost">
                  Send your own
                </ComposeLink>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}

function CrumbledView({ onCompose }: { onCompose: () => void }) {
  return (
    <Layout title="Telegram crumbled">
      <div className="page tg-page">
        <section className="card tg-card tg-crumbled">
          <p className="eyebrow">Kiroween telegraph</p>
          <h1 className="h1">
            This telegram <em>crumbled to dust</em>
          </h1>
          <p className="lede-small">
            The link may have been cut short or damaged on its way through the veil. Ask the sender to seal it again, or send one of
            your own.
          </p>
          <div className="btn-row tg-actions">
            <ComposeLink onCompose={onCompose} className="btn btn-primary">
              Send a telegram
            </ComposeLink>
          </div>
        </section>
      </div>
    </Layout>
  );
}
