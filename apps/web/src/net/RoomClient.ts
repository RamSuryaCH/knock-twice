import {
  parseServerMessage,
  serializeMessage,
  type ClientMessage,
  type DeliveryStatus,
  type ErrorCode,
  type MsgDeliver,
  type Role,
  type ServerMessage,
  type SettingsPatch,
} from '@knock-twice/protocol';
import type { Clock } from '../output/clock';

/**
 * WebSocket client for a two-seat room. Transport-agnostic (the socket
 * factory is injected) so it is tested without a browser.
 *
 * - Every inbound frame is validated with the shared zod protocol; invalid
 *   frames are dropped and counted, never trusted.
 * - Reconnects with exponential backoff and jitter, and reclaims its seat
 *   with the resume token the server issued (kept in sessionStorage).
 * - Messages typed while offline wait in an outbox and are sent on rejoin;
 *   the server de-duplicates by id, so a resend is always safe.
 */

export type ConnectionStatus = 'idle' | 'connecting' | 'joined' | 'reconnecting' | 'closed' | 'failed';

export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export type SocketFactory = (url: string) => SocketLike;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ThreadMessage {
  id: string;
  text: string;
  from: Role;
  source: MsgDeliver['source'];
  at: number;
  morse?: string;
  original?: string;
  /** For our own messages: accepted by the relay. */
  acked?: boolean;
  /**
   * For our own acked messages: `delivered` once the other person received
   * it, `waiting` while the relay holds it because they are not connected,
   * `expired` when their seat was freed and the held message was deleted.
   */
  delivery?: DeliveryState;
}

/**
 * `unknown`: we were away long enough that the relay freed our seat, so the
 * outcome of a message that was still waiting can no longer be reported.
 */
export type DeliveryState = 'waiting' | 'unknown' | DeliveryStatus;

export interface RoomSnapshot {
  status: ConnectionStatus;
  code: string | null;
  role: Role;
  peerPresent: boolean;
  peerTapping: boolean;
  peerSettings: SettingsPatch | null;
  messages: ThreadMessage[];
  error: { code: ErrorCode | 'NETWORK'; message: string } | null;
  attempt: number;
  invalidFrames: number;
  expiresAt: number | null;
}

export interface RoomClientOptions {
  url: string;
  role: Role;
  /** Join this room; omit to create a new one. */
  code?: string;
  socketFactory: SocketFactory;
  clock: Clock;
  storage?: KeyValueStore | undefined;
  random?: () => number;
  settings?: SettingsPatch;
  maxAttempts?: number;
  onMessage?: (message: ThreadMessage) => void;
}

const OPEN = 1;
const TERMINAL_ERRORS: ReadonlySet<string> = new Set(['ROOM_NOT_FOUND', 'ROOM_FULL', 'UNSUPPORTED_VERSION']);

export function backoffDelay(attempt: number, random: () => number): number {
  const base = Math.min(15_000, 400 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.6 + 0.4 * random()));
}

export function newMessageId(random: () => number = Math.random): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = 'm';
  for (let i = 0; i < 12; i += 1) id += alphabet[Math.floor(random() * alphabet.length)];
  return id;
}

export class RoomClient {
  private socket: SocketLike | null = null;
  private snapshot: RoomSnapshot;
  private readonly listeners = new Set<() => void>();
  private retryTimer: unknown = null;
  private stopped = false;
  private outbox: ClientMessage[] = [];
  private readonly seen = new Set<string>();
  private readonly random: () => number;
  private settings: SettingsPatch | undefined;
  private lastTapping = false;

  constructor(private readonly options: RoomClientOptions) {
    this.random = options.random ?? Math.random;
    this.settings = options.settings;
    this.snapshot = {
      status: 'idle',
      code: options.code ?? null,
      role: options.role,
      peerPresent: false,
      peerTapping: false,
      peerSettings: null,
      messages: [],
      error: null,
      attempt: 0,
      invalidFrames: 0,
      expiresAt: null,
    };
  }

  getSnapshot = (): RoomSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  connect(): void {
    this.stopped = false;
    this.open();
  }

  /** Leave the room for good. */
  leave(): void {
    if (this.socket !== null && this.socket.readyState === OPEN && this.snapshot.status === 'joined') {
      this.socket.send(serializeMessage({ v: 1, type: 'room.leave' }));
    }
    this.clearToken();
    this.close();
  }

  /** Stop without leaving the seat (component unmount, page hidden). */
  close(): void {
    this.stopped = true;
    if (this.retryTimer !== null) this.options.clock.clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const s = this.socket;
    this.socket = null;
    if (s !== null) {
      s.onclose = null;
      s.onmessage = null;
      s.close(1000, 'bye');
    }
    this.update({ status: 'closed' });
  }

  sendText(text: string, source: ThreadMessage['source']): ThreadMessage {
    const id = newMessageId(this.random);
    const message: ThreadMessage = { id, text, from: this.options.role, source, at: Date.now(), acked: false };
    this.seen.add(id);
    this.update({ messages: [...this.snapshot.messages, message] });
    this.queue({ v: 1, type: 'msg.text', id, text, source });
    return message;
  }

  setTapping(active: boolean): void {
    if (active === this.lastTapping) return;
    this.lastTapping = active;
    if (this.snapshot.status === 'joined') this.raw({ v: 1, type: 'msg.tapping', active });
  }

  syncSettings(settings: SettingsPatch): void {
    this.settings = settings;
    if (this.snapshot.status === 'joined') this.raw({ v: 1, type: 'settings.sync', settings });
  }

  // ------------------------------------------------------------ internals

  private tokenKey(code: string): string {
    return `knock-twice.resume.${code}.${this.options.role}`;
  }

  private readToken(code: string): string | undefined {
    try {
      return this.options.storage?.getItem(this.tokenKey(code)) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private writeToken(code: string, token: string | undefined): void {
    if (token === undefined) return;
    try {
      this.options.storage?.setItem(this.tokenKey(code), token);
    } catch {
      // Storage unavailable: resume simply will not work after a reload.
    }
  }

  private clearToken(): void {
    const code = this.snapshot.code;
    if (code === null) return;
    try {
      this.options.storage?.removeItem(this.tokenKey(code));
    } catch {
      // ignore
    }
  }

  private open(): void {
    if (this.stopped) return;
    this.update({ status: this.snapshot.attempt === 0 ? 'connecting' : 'reconnecting' });
    let socket: SocketLike;
    try {
      socket = this.options.socketFactory(this.options.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      const code = this.snapshot.code;
      if (code === null) {
        socket.send(serializeMessage({ v: 1, type: 'room.create', role: this.options.role }));
      } else {
        const resumeToken = this.readToken(code);
        socket.send(
          serializeMessage(
            resumeToken === undefined
              ? { v: 1, type: 'room.join', code, role: this.options.role }
              : { v: 1, type: 'room.join', code, role: this.options.role, resumeToken },
          ),
        );
      }
    };
    socket.onmessage = (ev) => {
      if (typeof ev.data !== 'string') {
        this.update({ invalidFrames: this.snapshot.invalidFrames + 1 });
        return;
      }
      const parsed = parseServerMessage(ev.data);
      if (!parsed.ok) {
        this.update({ invalidFrames: this.snapshot.invalidFrames + 1 });
        return;
      }
      this.handle(parsed.message);
    };
    socket.onerror = () => undefined;
    socket.onclose = (ev) => {
      if (this.socket === socket) this.socket = null;
      if (this.stopped) return;
      if (ev.code === 4001) {
        this.fail('ROLE_TAKEN', 'This seat was opened on another screen.');
        return;
      }
      if (this.snapshot.status === 'failed') return;
      this.update({ peerPresent: false, peerTapping: false });
      this.scheduleRetry();
    };
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    const attempt = this.snapshot.attempt + 1;
    if (attempt > (this.options.maxAttempts ?? 12)) {
      this.fail('NETWORK', 'The relay cannot be reached. Check the connection and try again.');
      return;
    }
    this.update({ status: 'reconnecting', attempt });
    this.retryTimer = this.options.clock.setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, backoffDelay(attempt, this.random));
  }

  private fail(code: ErrorCode | 'NETWORK', message: string): void {
    this.stopped = true;
    this.update({ status: 'failed', error: { code, message } });
    const s = this.socket;
    this.socket = null;
    if (s !== null) {
      s.onclose = null;
      s.close(1000, 'failed');
    }
  }

  private handle(message: ServerMessage): void {
    switch (message.type) {
      case 'room.created':
      case 'room.joined': {
        this.writeToken(message.code, message.resumeToken);
        const peers = message.type === 'room.joined' ? message.peers : [];
        // A join that did not reclaim our seat means the relay freed it while we
        // were away, and with it any receipts still owed for our waiting messages.
        const seatLost = message.type === 'room.joined' && message.resumed !== true;
        const messages = seatLost
          ? this.snapshot.messages.map((m) =>
              m.from === this.options.role && m.delivery === 'waiting' ? { ...m, delivery: 'unknown' as const } : m,
            )
          : this.snapshot.messages;
        this.update({
          messages,
          status: 'joined',
          code: message.code,
          attempt: 0,
          error: null,
          expiresAt: message.expiresAt,
          peerPresent: peers.some((r) => r !== this.options.role),
        });
        if (this.settings !== undefined) this.raw({ v: 1, type: 'settings.sync', settings: this.settings });
        this.flush();
        break;
      }
      case 'peer.joined':
        if (message.role !== this.options.role) this.update({ peerPresent: true });
        break;
      case 'peer.left':
        if (message.role === this.options.role) break;
        // A freed seat's settings no longer apply: the relay uses the defaults.
        this.update(
          message.vacated === true
            ? { peerPresent: false, peerTapping: false, peerSettings: null }
            : { peerPresent: false, peerTapping: false },
        );
        break;
      case 'peer.tapping':
        if (message.from !== this.options.role) this.update({ peerTapping: message.active });
        break;
      case 'peer.settings':
        if (message.from !== this.options.role) this.update({ peerSettings: { ...this.snapshot.peerSettings, ...message.settings } });
        break;
      case 'msg.deliver': {
        if (this.seen.has(message.id)) return;
        this.seen.add(message.id);
        const thread: ThreadMessage = {
          id: message.id,
          text: message.text,
          from: message.from,
          source: message.source,
          at: message.at,
          morse: message.morse,
          ...(message.original !== undefined ? { original: message.original } : {}),
        };
        this.update({ messages: [...this.snapshot.messages, thread], peerTapping: false });
        this.options.onMessage?.(thread);
        break;
      }
      case 'msg.ack': {
        this.outbox = this.outbox.filter((m) => !(m.type === 'msg.text' && m.id === message.id));
        const delivered = message.text;
        this.update({
          messages: this.snapshot.messages.map((m) => {
            if (m.id !== message.id) return m;
            // A resend after the relay dropped the message must not revive it.
            const delivery: DeliveryState =
              m.delivery === 'expired' ? 'expired' : message.pending === true ? 'waiting' : 'delivered';
            // Show what the reader actually feels; keep our wording as the original.
            if (delivered === undefined || delivered === m.text) return { ...m, acked: true, delivery };
            return { ...m, acked: true, delivery, text: delivered, original: m.original ?? m.text };
          }),
        });
        break;
      }
      case 'msg.status': {
        const statuses = new Map(message.updates.map((u) => [u.id, u.status]));
        this.update({
          messages: this.snapshot.messages.map((m) => {
            const status = statuses.get(m.id);
            return status === undefined || m.from !== this.options.role ? m : { ...m, delivery: status };
          }),
        });
        break;
      }
      case 'error':
        if (TERMINAL_ERRORS.has(message.code) || (message.code === 'ROLE_TAKEN' && this.snapshot.status !== 'joined')) {
          this.clearToken();
          this.fail(message.code, describeError(message.code, message.message));
        } else {
          this.update({ error: { code: message.code, message: describeError(message.code, message.message) } });
        }
        break;
      case 'pong':
        break;
      default:
        break;
    }
  }

  private queue(message: ClientMessage): void {
    this.outbox.push(message);
    if (this.snapshot.status === 'joined') this.raw(message);
  }

  private flush(): void {
    for (const m of this.outbox) this.raw(m);
  }

  private raw(message: ClientMessage): void {
    if (this.socket !== null && this.socket.readyState === OPEN) this.socket.send(serializeMessage(message));
  }

  private update(patch: Partial<RoomSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }
}

export function describeError(code: ErrorCode | 'NETWORK', fallback: string): string {
  switch (code) {
    case 'ROOM_NOT_FOUND':
      return 'That room code does not exist or has expired. Ask for a new code.';
    case 'ROOM_FULL':
      return 'Both seats in this room are taken.';
    case 'ROLE_TAKEN':
      return 'Someone already holds this seat. Try the other role.';
    case 'RATE_LIMITED':
      return 'Slow down a little. The relay is catching up.';
    case 'UNAVAILABLE':
      return 'The relay is at capacity. Try again in a minute.';
    default:
      return fallback;
  }
}

/**
 * Where the pairing relay lives. By default the relay is the same origin that
 * served the page (the one-container deploy). A static host that cannot hold
 * WebSockets, such as Vercel, builds with VITE_RELAY_ORIGIN=https://relay.example
 * so the page talks to a relay hosted elsewhere.
 */
export function relayOrigin(loc: Pick<Location, 'protocol' | 'host'>, configured?: string): string {
  const raw = configured?.trim() ?? '';
  if (raw !== '') {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
    } catch {
      // A malformed value falls through to the page's own origin.
    }
  }
  return `${loc.protocol}//${loc.host}`;
}

export function relayUrl(loc: Pick<Location, 'protocol' | 'host'>, configured?: string): string {
  const origin = new URL(relayOrigin(loc, configured));
  return `${origin.protocol === 'https:' ? 'wss' : 'ws'}://${origin.host}/ws`;
}

/** Build-time relay address, empty when the page is its own relay. */
export function configuredRelayOrigin(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_RELAY_ORIGIN ?? '';
}
