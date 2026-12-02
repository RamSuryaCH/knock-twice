import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, normalizeRoomCode, type Role, type SettingsPatch } from '@knock-twice/protocol';
import Composer, { type ComposerSend, type DeliveryStyle } from '../components/Composer';
import Layout from '../components/Layout';
import QrCode from '../components/QrCode';
import Thread from '../components/Thread';
import { speak } from '../input/SpeechInput';
import TapPad from '../input/TapPad';
import { useTap } from '../input/useTap';
import { Link, navigate, replaceUrlSilently } from '../lib/router';
import { getSettings, protocolSettings, useSettings } from '../lib/settings';
import { useWakeLock } from '../lib/wake-lock';
import type { RoomSnapshot, ThreadMessage } from '../net/RoomClient';
import { useRoom } from '../net/useRoom';
import { usePlayer, type PlayerView } from '../output/player';
import TelegramTape from '../visuals/TelegramTape';
import '../styles/screens.css';

function StatusPill({ snapshot }: { snapshot: RoomSnapshot }) {
  const other = snapshot.role === 'speaker' ? 'reader' : 'speaker';
  let text: string;
  let tone: 'ok' | 'wait' | 'bad';
  switch (snapshot.status) {
    case 'joined':
      text = snapshot.peerPresent ? `Connected. The ${other} is here.` : `Connected. Waiting for the ${other}.`;
      tone = snapshot.peerPresent ? 'ok' : 'wait';
      break;
    case 'reconnecting':
      text = `Reconnecting (try ${snapshot.attempt})...`;
      tone = 'wait';
      break;
    case 'failed':
      text = 'Not connected';
      tone = 'bad';
      break;
    case 'closed':
      text = 'Left the room';
      tone = 'bad';
      break;
    default:
      text = 'Connecting to the relay...';
      tone = 'wait';
  }
  return (
    <p className={`status-pill is-${tone}`} role="status" aria-live="polite">
      <span className="status-dot" aria-hidden="true" />
      {text}
    </p>
  );
}

/**
 * Has the page had a user gesture yet? Android Chrome ignores
 * navigator.vibrate until it has, so after a reload the replayed missed
 * messages would play silently. Browsers without the API are treated as
 * ready (they either do not need it or cannot vibrate at all).
 */
function hasUserActivation(): boolean {
  if (typeof navigator === 'undefined') return true;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua === undefined ? true : ua.hasBeenActive;
}

/** What the relay will apply for the reader: their shared settings over the defaults. */
export function readerDelivery(peer: SettingsPatch | null): DeliveryStyle {
  return {
    compression: peer?.compression ?? DEFAULT_SETTINGS.compression,
    qCodes: peer?.qCodes ?? DEFAULT_SETTINGS.qCodes,
    wpm: peer?.wpm ?? DEFAULT_SETTINGS.wpm,
  };
}

/**
 * What the reader's screen shows and "Feel it again" replays: the message
 * on the reader's skin right now, or the last one felt. It follows the
 * player, not the newest arrival, because arrivals wait in a queue and the
 * screen must never show one message while another is vibrating.
 */
export function readerFocus(view: Pick<PlayerView, 'playing' | 'text'>): { label: string; text: string } | null {
  if (view.text === null) return null;
  return { label: view.playing ? 'Now feeling' : 'Last felt', text: view.text };
}

function SharePanel({ code, role }: { code: string; role: Role }) {
  const other: Role = role === 'speaker' ? 'tapper' : 'speaker';
  const link = `${window.location.origin}/join/${code}?role=${other}`;
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator.share === 'function';
  return (
    <section className="card share" aria-labelledby="share-title">
      <h2 id="share-title" className="h4">
        Invite the {other === 'tapper' ? 'reader' : 'speaker'}
      </h2>
      <p className="share-code" data-code={code}>
        <span className="sr-only">Room code {code.split('').join(' ')}</span>
        {code.split('').map((c, i) => (
          <span key={i} aria-hidden="true">
            {c}
          </span>
        ))}
      </p>
      <QrCode value={link} label={`QR code that opens ${link}`} />
      <p className="muted small">Scan with the other phone's camera, or open {window.location.host}/join and type the code.</p>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(link)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? 'Link copied' : 'Copy link'}
        </button>
        {canShare && (
          <button type="button" className="btn btn-ghost btn-small" onClick={() => void navigator.share({ title: 'Knock Twice room', url: link }).catch(() => undefined)}>
            Share
          </button>
        )}
      </div>
    </section>
  );
}

export default function Room({ code: rawCode, role }: { code: string; role: Role }) {
  const creating = rawCode === 'new';
  const code = creating ? undefined : (normalizeRoomCode(rawCode) ?? undefined);
  if (!creating && code === undefined) {
    return (
      <Layout title="Room not found">
        <div className="page page-error">
          <h1 className="h1">That code looks wrong</h1>
          <p>Room codes are six letters and numbers. Check the other screen and try again.</p>
          <Link to="/pair" className="btn btn-primary">
            Back to pairing
          </Link>
        </div>
      </Layout>
    );
  }
  return <RoomSession code={code} creating={creating} role={role} />;
}

function RoomSession({ code, creating, role }: { code: string | undefined; creating: boolean; role: Role }) {
  const settings = useSettings();
  const { view: playView, play, enqueue, pending } = usePlayer();
  const focus = readerFocus(playView);
  // Incoming messages play one after another, never cutting each other off.
  // Until the page has had a gesture they wait here, because vibration
  // would be ignored.
  const [armed, setArmed] = useState(hasUserActivation);
  const held = useRef<string[]>([]);
  const [heldCount, setHeldCount] = useState(0);

  const arm = (): void => {
    if (armed) return;
    setArmed(true);
    const waiting = held.current.splice(0);
    setHeldCount(0);
    for (const text of waiting) void enqueue(text);
  };

  useEffect(() => {
    if (armed || role !== 'tapper') return;
    const onGesture = (): void => arm();
    window.addEventListener('pointerdown', onGesture, { once: true });
    window.addEventListener('keydown', onGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  });

  const onMessage = (m: ThreadMessage): void => {
    if (m.from === role) return;
    if (role === 'tapper') {
      if (armed) void enqueue(m.text);
      else {
        held.current.push(m.text);
        setHeldCount(held.current.length);
      }
    } else if (getSettings().speakReplies) speak(m.text, getSettings().speechLang);
  };

  // The reader's screen must stay on: the conversation is felt, not watched.
  useWakeLock(role === 'tapper');

  const shared = useMemo(() => protocolSettings(settings), [settings]);
  const { snapshot, client } = useRoom({ role, code, settings: shared, onMessage });

  useEffect(() => {
    if (snapshot.status === 'joined') client.syncSettings(shared);
  }, [shared, client, snapshot.status]);

  useEffect(() => {
    if (creating && snapshot.code !== null) replaceUrlSilently(`/room/${snapshot.code}?role=${role}`);
  }, [creating, snapshot.code, role]);

  const { view, controller } = useTap({
    onSend: (text) => {
      client.sendText(text, 'tap');
    },
  });

  useEffect(() => {
    if (role === 'tapper') client.setTapping(view.pressed || view.draft.trim() !== '');
  }, [role, client, view.pressed, view.draft]);

  const failed = snapshot.status === 'failed';
  const leave = (): void => {
    client.leave();
    navigate('/pair');
  };
  const waiting = pending + heldCount;
  const incoming = snapshot.messages.filter((m) => m.from !== role);
  const title = snapshot.code !== null ? `Room ${snapshot.code}` : 'Starting a room';

  if (role === 'tapper') {
    return (
      <Layout title={title} bare sky="still">
        <div className="room room-tapper">
          <header className="room-bar">
            <h1 className="h4">
              Reader <span className="muted">{snapshot.code !== null ? `in room ${snapshot.code}` : ''}</span>
            </h1>
            <StatusPill snapshot={snapshot} />
          </header>
          {relayUnreachable(snapshot) ? <RelayDown /> : failed && <RoomError snapshot={snapshot} />}
          {snapshot.code !== null && !snapshot.peerPresent && creating && <SharePanel code={snapshot.code} role={role} />}
          <section className="incoming" aria-labelledby="incoming-title">
            <h2 id="incoming-title" className="eyebrow">
              {focus === null ? 'Messages' : focus.label}
            </h2>
            <p className="incoming-text" aria-live="assertive">
              {focus === null ? 'Waiting for a message.' : focus.text}
            </p>
            <TelegramTape marks={playView.tape} label="INCOMING" live={playView.playing} />
            <p className="muted small" role="status" aria-live="polite">
              {waiting === 0 ? '\u00a0' : waiting === 1 ? 'One more message is waiting.' : `${waiting.toLocaleString()} more messages are waiting.`}
            </p>
            {!armed && heldCount > 0 && (
              <button type="button" className="btn btn-primary" onClick={arm}>
                Touch here to start feeling messages
              </button>
            )}
            <div className="btn-row">
              <button type="button" className="btn btn-ghost btn-small" disabled={focus === null} onClick={() => focus !== null && void play(focus.text)}>
                Feel it again
              </button>
              <button type="button" className="btn btn-ghost btn-small" onClick={leave}>
                Leave room
              </button>
            </div>
            {incoming.length > 1 && (
              <details className="incoming-history">
                <summary>All messages ({incoming.length})</summary>
                <Thread items={incoming} me={role} onReplay={(m) => void play(m.text)} />
              </details>
            )}
          </section>
          <TapPad view={view} controller={controller} label="Morse key. Tap your reply, hold to send." size="full" disabled={snapshot.status !== 'joined'} />
        </div>
      </Layout>
    );
  }

  const onSend = (m: ComposerSend): void => {
    client.sendText(m.text, m.source);
  };

  return (
    <Layout title={title} sky="still">
      <div className="page room room-speaker">
        <header className="page-head page-head-row">
          <div>
            <p className="eyebrow">Paired room {snapshot.code !== null ? snapshot.code : ''}</p>
            <h1 className="h1">
              Speak, and be <em>felt</em>
            </h1>
          </div>
          <StatusPill snapshot={snapshot} />
        </header>
        {relayUnreachable(snapshot) ? <RelayDown /> : failed && <RoomError snapshot={snapshot} />}
        <div className="room-grid">
          <div className="room-main">
            <Composer
              onSend={onSend}
              disabled={snapshot.status !== 'joined'}
              sendLabel="Send to reader"
              delivery={readerDelivery(snapshot.peerSettings)}
            />
            <p className={`typing${snapshot.peerTapping ? ' is-on' : ''}`} aria-live="polite">
              {snapshot.peerTapping ? (
                <>
                  <span className="typing-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  The reader is knocking a reply
                </>
              ) : (
                '\u00a0'
              )}
            </p>
            <Thread items={snapshot.messages} me={role} emptyText="Messages you send are felt on the reader's phone. Their replies are spoken here." />
          </div>
          <aside className="room-side" aria-label="Room details">
            {snapshot.code !== null && <SharePanel code={snapshot.code} role={role} />}
            <div className="card">
              <h2 className="h4">The reader's settings</h2>
              {snapshot.peerSettings === null ? (
                <p className="muted small">Shown when the reader joins.</p>
              ) : (
                <ul className="kv">
                  {snapshot.peerSettings.wpm !== undefined && <li>Speed: {snapshot.peerSettings.wpm} WPM</li>}
                  {snapshot.peerSettings.haptics !== undefined && <li>Vibration: {snapshot.peerSettings.haptics ? 'on' : 'off'}</li>}
                  {snapshot.peerSettings.compression !== undefined && <li>Telegram style: {snapshot.peerSettings.compression}</li>}
                </ul>
              )}
            </div>
            <button type="button" className="btn btn-ghost" onClick={leave}>
              Leave room
            </button>
          </aside>
        </div>
      </div>
    </Layout>
  );
}

/** True while the relay has never answered: no room code yet, and more than one failed try. */
export function relayUnreachable(snapshot: Pick<RoomSnapshot, 'code' | 'status' | 'attempt'>): boolean {
  if (snapshot.code !== null) return false;
  return snapshot.status === 'failed' || (snapshot.status === 'reconnecting' && snapshot.attempt >= 2);
}

function RelayDown() {
  return (
    <div className="alert" role="alert">
      <p>
        This site cannot reach the pairing relay, so no room code or QR code can be made. Two phones need the relay to find each
        other. Everything else works without it.
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-small" onClick={() => window.location.reload()}>
          Try again
        </button>
        <Link to="/face" className="btn btn-ghost btn-small">
          Use one device instead
        </Link>
        <Link to="/tour" className="btn btn-ghost btn-small">
          Take the 60 second tour
        </Link>
      </div>
    </div>
  );
}

function RoomError({ snapshot }: { snapshot: RoomSnapshot }) {
  return (
    <div className="alert" role="alert">
      <p>{snapshot.error?.message ?? 'Something went wrong with the connection.'}</p>
      <div className="btn-row">
        <button type="button" className="btn btn-small" onClick={() => window.location.reload()}>
          Try again
        </button>
        <Link to="/pair" className="btn btn-ghost btn-small">
          New room
        </Link>
        <Link to="/face" className="btn btn-ghost btn-small">
          Use one device instead
        </Link>
      </div>
    </div>
  );
}
