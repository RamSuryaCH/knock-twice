import { randomUUID } from 'node:crypto';
import { encode, normalizeText } from '@knock-twice/morse-core';
import {
  DEFAULT_SETTINGS,
  MAX_MORSE_LENGTH,
  MAX_STATUS_UPDATES,
  MsgDeliverSchema,
  PROTOCOL_VERSION,
  parseClientMessage,
  utf8ByteLength,
} from '@knock-twice/protocol';
import type {
  ClientMessage,
  ErrorCode,
  MsgAck,
  MsgDeliver,
  MsgStatus,
  MsgText,
  Role,
  RoomJoin,
  ServerMessage,
  SettingsPatch,
} from '@knock-twice/protocol';
import type { ResilientProvider } from '../ai/Provider.js';
import type { Logger } from '../logger.js';
import { maskCode } from '../logger.js';
import type { RoomStore } from '../rooms/RoomStore.js';
import { TokenBucket } from '../security/rate-limit.js';

/**
 * The relay: transport-independent conversation logic for one WebSocket
 * endpoint. The ws server (ws/server.ts) feeds it raw frames; tests can feed
 * it directly.
 *
 * Guarantees for every inbound frame, whatever it contains:
 *  - the connection is never crashed by input; problems become typed
 *    `error` frames defined by the protocol package;
 *  - frames are size-limited, rate-limited per connection, and validated;
 *  - messages from one connection are handled strictly in order.
 */

export const WS_MAX_FRAME_BYTES = 4096;

export interface Transport {
  /** Client address, used as the key for the shared model budget. */
  readonly ip?: string;
  send(data: string): void;
  close(code: number, reason: string): void;
}

export interface RelayHubOptions {
  store: RoomStore;
  ai: ResilientProvider;
  logger: Logger;
  now?: () => number;
  maxFrameBytes?: number;
  /** Per-connection token bucket. Default burst 20, 10 messages per second. */
  rate?: { capacity: number; refillPerSecond: number };
  /** Rate-limit violations tolerated before the socket is closed. */
  maxViolations?: number;
  /**
   * Charge one model call to `key` (the client IP). Resolves false when the
   * budget is spent; the message is then shortened by the deterministic rules
   * instead. The app shares this budget with POST /api/compress.
   */
  aiBudget?: (key: string) => boolean;
}

export interface Session {
  readonly id: string;
  /** Feed one frame. Resolves when the frame has been fully handled. */
  receive(data: string, isBinary?: boolean): Promise<void>;
  /** The transport closed. */
  closed(): Promise<void>;
}

interface SessionState {
  id: string;
  /** Budget key: the client IP, or the session id when the transport has none. */
  budgetKey: string;
  transport: Transport;
  bucket: TokenBucket;
  seat: { code: string; role: Role } | null;
  /** Resume token for the current seat. */
  token: string | null;
  queue: Promise<void>;
  violations: number;
  lastRateErrorAt: number;
  open: boolean;
}

function otherRole(role: Role): Role {
  return role === 'speaker' ? 'tapper' : 'speaker';
}

const JOIN_ERRORS: Record<'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ROLE_TAKEN', string> = {
  ROOM_NOT_FOUND: 'no room with that code (it may have expired)',
  ROOM_FULL: 'that room already has two people',
  ROLE_TAKEN: 'someone already has that role in this room',
};

export class RelayHub {
  private readonly store: RoomStore;
  private readonly ai: ResilientProvider;
  private readonly logger: Logger;
  private readonly now: () => number;
  private readonly maxFrameBytes: number;
  private readonly rate: { capacity: number; refillPerSecond: number };
  private readonly maxViolations: number;
  private readonly aiBudget: (key: string) => boolean;
  private readonly sessions = new Set<SessionState>();
  private readonly seats = new Map<string, Map<Role, SessionState>>();

  constructor(options: RelayHubOptions) {
    this.store = options.store;
    this.ai = options.ai;
    this.logger = options.logger;
    this.now = options.now ?? Date.now;
    this.maxFrameBytes = options.maxFrameBytes ?? WS_MAX_FRAME_BYTES;
    this.rate = options.rate ?? { capacity: 20, refillPerSecond: 10 };
    this.maxViolations = options.maxViolations ?? 100;
    this.aiBudget = options.aiBudget ?? (() => true);
  }

  get connectionCount(): number {
    return this.sessions.size;
  }

  attach(transport: Transport): Session {
    const id = randomUUID();
    const state: SessionState = {
      id,
      budgetKey: transport.ip ?? id,
      transport,
      bucket: new TokenBucket(this.rate, this.now),
      seat: null,
      token: null,
      queue: Promise.resolve(),
      violations: 0,
      lastRateErrorAt: Number.NEGATIVE_INFINITY,
      open: true,
    };
    this.sessions.add(state);
    return {
      id: state.id,
      receive: (data, isBinary = false) => this.receive(state, data, isBinary),
      closed: () => this.closed(state),
    };
  }

  /** Close every connection (graceful shutdown). */
  closeAll(code: number, reason: string): void {
    for (const s of this.sessions) {
      s.open = false;
      try {
        s.transport.close(code, reason);
      } catch {
        // already closed
      }
    }
  }

  /**
   * Detach sessions from rooms the store has removed (expiry sweep), and
   * pass on what the sweep changed in the rooms that remain: a seat whose
   * reconnect grace ran out is freed, and the messages held for it expire.
   */
  async sweep(): Promise<string[]> {
    const removed = await this.store.sweep(this.now());
    for (const code of removed) {
      const seats = this.seats.get(code);
      if (seats === undefined) continue;
      for (const s of seats.values()) {
        s.seat = null;
        this.send(s, { v: PROTOCOL_VERSION, type: 'error', code: 'ROOM_NOT_FOUND', message: 'the room expired' });
      }
      this.seats.delete(code);
    }
    for (const code of [...this.seats.keys()]) await this.flushNotices(code);
    return removed;
  }

  /** Send every connected seat in a room the notices the store holds for it. */
  private async flushNotices(code: string): Promise<void> {
    const seats = this.seats.get(code);
    if (seats === undefined) return;
    for (const [role, s] of [...seats]) {
      const notices = await this.store.takeNotices(code, role);
      const updates: MsgStatus['updates'] = [];
      const vacated: Role[] = [];
      for (const n of notices) {
        if (n.kind === 'status') updates.push({ id: n.id, status: n.status });
        else vacated.push(n.role);
      }
      for (let i = 0; i < updates.length; i += MAX_STATUS_UPDATES) {
        this.send(s, { v: PROTOCOL_VERSION, type: 'msg.status', updates: updates.slice(i, i + MAX_STATUS_UPDATES) });
      }
      for (const r of vacated) this.send(s, { v: PROTOCOL_VERSION, type: 'peer.left', role: r, vacated: true });
    }
  }

  private send(s: SessionState, message: ServerMessage): void {
    if (!s.open) return;
    try {
      s.transport.send(JSON.stringify(message));
    } catch (err) {
      this.logger.debug('ws send failed', { session: s.id, error: err });
    }
  }

  private error(s: SessionState, code: ErrorCode, message: string, reqId?: string): void {
    const frame: ServerMessage =
      reqId === undefined
        ? { v: PROTOCOL_VERSION, type: 'error', code, message: message.slice(0, 300) }
        : { v: PROTOCOL_VERSION, type: 'error', code, message: message.slice(0, 300), reqId };
    this.send(s, frame);
  }

  private receive(s: SessionState, data: string, isBinary: boolean): Promise<void> {
    if (!s.open) return Promise.resolve();

    const take = s.bucket.take();
    if (!take.ok) {
      s.violations += 1;
      const t = this.now();
      // Tell the client at most once a second, so errors cannot be used to amplify.
      if (t - s.lastRateErrorAt >= 1000) {
        s.lastRateErrorAt = t;
        this.error(s, 'RATE_LIMITED', `too many messages; retry in ${take.retryAfterMs}ms`);
      }
      if (s.violations > this.maxViolations) {
        this.logger.warn('ws closed for flooding', { session: s.id });
        s.open = false;
        s.transport.close(1008, 'rate limit exceeded');
      }
      return Promise.resolve();
    }

    if (isBinary) {
      this.error(s, 'BAD_REQUEST', 'binary frames are not supported; send JSON text');
      return Promise.resolve();
    }
    if (utf8ByteLength(data) > this.maxFrameBytes) {
      this.error(s, 'PAYLOAD_TOO_LARGE', `frame exceeds ${this.maxFrameBytes} bytes`);
      return Promise.resolve();
    }
    const parsed = parseClientMessage(data, this.maxFrameBytes);
    if (!parsed.ok) {
      this.error(s, parsed.error.code, parsed.error.message);
      return Promise.resolve();
    }
    const message = parsed.message;
    s.queue = s.queue
      .then(() => this.handle(s, message))
      .catch((err: unknown) => {
        this.logger.error('ws handler failed', { session: s.id, type: message.type, error: err });
        this.error(s, 'INTERNAL', 'something went wrong handling that message', message.reqId);
      });
    return s.queue;
  }

  private async handle(s: SessionState, m: ClientMessage): Promise<void> {
    if (!s.open) return;
    switch (m.type) {
      case 'ping':
        this.send(s, withReq({ v: PROTOCOL_VERSION, type: 'pong', t: m.t, serverTime: this.now() }, m.reqId));
        return;
      case 'room.create':
        await this.createRoom(s, m.role, m.reqId);
        return;
      case 'room.join':
        await this.joinRoom(s, m);
        return;
      case 'room.leave':
        await this.leaveSeat(s, true);
        return;
      case 'msg.text':
        await this.relayText(s, m);
        return;
      case 'msg.tapping': {
        if (s.seat === null) return this.error(s, 'NOT_IN_ROOM', 'join a room first', m.reqId);
        const peer = this.peerOf(s);
        if (peer !== undefined) {
          this.send(peer, { v: PROTOCOL_VERSION, type: 'peer.tapping', from: s.seat.role, active: m.active });
        }
        return;
      }
      case 'settings.sync': {
        if (s.seat === null) return this.error(s, 'NOT_IN_ROOM', 'join a room first', m.reqId);
        const merged = await this.store.updateSettings(s.seat.code, s.seat.role, m.settings, this.now());
        if (merged === null) return this.error(s, 'NOT_IN_ROOM', 'your room is no longer available', m.reqId);
        const peer = this.peerOf(s);
        if (peer !== undefined) {
          this.send(peer, { v: PROTOCOL_VERSION, type: 'peer.settings', from: s.seat.role, settings: m.settings });
        }
        return;
      }
    }
  }

  private peerOf(s: SessionState): SessionState | undefined {
    if (s.seat === null) return undefined;
    return this.seats.get(s.seat.code)?.get(otherRole(s.seat.role));
  }

  private bind(s: SessionState, code: string, role: Role): void {
    let seats = this.seats.get(code);
    if (seats === undefined) {
      seats = new Map();
      this.seats.set(code, seats);
    }
    const previous = seats.get(role);
    if (previous !== undefined && previous !== s) {
      // A resumed seat replaces a stale connection that has not noticed yet.
      previous.seat = null;
      this.error(previous, 'ROLE_TAKEN', 'this seat was resumed from another connection');
      previous.open = false;
      previous.transport.close(4001, 'replaced by a newer connection');
    }
    seats.set(role, s);
    s.seat = { code, role };
  }

  private unbind(s: SessionState): { code: string; role: Role } | null {
    const seat = s.seat;
    if (seat === null) return null;
    s.seat = null;
    s.token = null;
    const seats = this.seats.get(seat.code);
    if (seats?.get(seat.role) === s) {
      seats.delete(seat.role);
      if (seats.size === 0) this.seats.delete(seat.code);
      return seat;
    }
    return null;
  }

  private async leaveSeat(s: SessionState, explicit: boolean): Promise<void> {
    const seat = this.unbind(s);
    if (seat === null) return;
    if (explicit) {
      // Freeing the seat queues a `vacated` notice (sent as peer.left with
      // vacated: true) and expiry statuses for messages held for this seat.
      await this.store.leave(seat.code, seat.role, this.now());
      await this.flushNotices(seat.code);
      return;
    }
    await this.store.markAway(seat.code, seat.role, this.now());
    const peer = this.seats.get(seat.code)?.get(otherRole(seat.role));
    if (peer !== undefined) this.send(peer, { v: PROTOCOL_VERSION, type: 'peer.left', role: seat.role });
  }

  private async createRoom(s: SessionState, role: Role, reqId: string | undefined): Promise<void> {
    await this.leaveSeat(s, true);
    const room = await this.store.create(this.now());
    if (room === null) {
      return this.error(s, 'UNAVAILABLE', 'the server is at room capacity; try again shortly', reqId);
    }
    const joined = await this.store.join(room.code, role, undefined, this.now());
    if (!joined.ok) return this.error(s, 'INTERNAL', 'could not open the room', reqId);
    this.bind(s, room.code, role);
    s.token = joined.resumeToken;
    this.logger.info('room created', { room: maskCode(room.code), role });
    this.send(
      s,
      withReq(
        {
          v: PROTOCOL_VERSION,
          type: 'room.created',
          code: room.code,
          role,
          expiresAt: joined.room.expiresAt,
          resumeToken: joined.resumeToken,
        },
        reqId,
      ),
    );
  }

  private async joinRoom(s: SessionState, m: RoomJoin): Promise<void> {
    const sameSeat = s.seat !== null && s.seat.code === m.code && s.seat.role === m.role;
    if (s.seat !== null && !sameSeat) await this.leaveSeat(s, true);
    const token = m.resumeToken ?? (sameSeat ? (s.token ?? undefined) : undefined);
    const result = await this.store.join(m.code, m.role, token, this.now());
    if (!result.ok) {
      if (sameSeat) this.unbind(s);
      return this.error(s, result.reason, JOIN_ERRORS[result.reason], m.reqId);
    }

    this.bind(s, m.code, m.role);
    s.token = result.resumeToken;
    this.logger.info('room joined', { room: maskCode(m.code), role: m.role, resumed: result.resumed });
    this.send(
      s,
      withReq(
        {
          v: PROTOCOL_VERSION,
          type: 'room.joined',
          code: m.code,
          role: m.role,
          peers: result.peers,
          expiresAt: result.room.expiresAt,
          resumeToken: result.resumeToken,
          resumed: result.resumed,
        },
        m.reqId,
      ),
    );
    for (const [from, settings] of Object.entries(result.peerSettings) as Array<[Role, SettingsPatch]>) {
      this.send(s, { v: PROTOCOL_VERSION, type: 'peer.settings', from, settings });
    }
    let lastSeq = 0;
    for (const missed of result.missed) {
      this.send(s, missed.message);
      lastSeq = missed.seq;
    }
    if (lastSeq > 0) await this.store.markDelivered(m.code, m.role, lastSeq);
    // Tell the sender which held messages just arrived, and give this seat
    // whatever happened to its own held messages while it was away.
    await this.flushNotices(m.code);

    const peer = this.peerOf(s);
    if (peer !== undefined) this.send(peer, { v: PROTOCOL_VERSION, type: 'peer.joined', role: m.role });
  }

  /**
   * Turn a msg.text into the msg.deliver the other participant receives.
   * A model call is charged to `budgetKey`; once that budget is spent the
   * text is shortened by the deterministic rules, which cost nothing.
   */
  async composeDelivery(m: MsgText, from: Role, to: Role, code: string, budgetKey?: string): Promise<MsgDeliver> {
    const at = this.now();
    const settings = (await this.store.getSettings(code, to)) ?? DEFAULT_SETTINGS;
    let text = m.text;
    let original: string | undefined;
    // Tapped text is already terse and was keyed by a person: never rewrite it.
    if (m.source !== 'tap' && settings.compression !== 'off') {
      // Only a real model call spends budget: the deterministic engine is
      // free, and a compression the speaker already previewed is cached.
      const { value } = await this.ai.compress(
        m.text,
        { mode: settings.compression, qCodes: settings.qCodes },
        budgetKey === undefined ? {} : { budget: () => this.aiBudget(budgetKey) },
      );
      if (value.text.trim() !== '' && value.text !== normalizeText(m.text)) {
        text = value.text;
        original = m.text;
      }
    }
    const deliver: MsgDeliver = {
      v: PROTOCOL_VERSION,
      type: 'msg.deliver',
      id: m.id,
      text,
      morse: encode(text).morse.slice(0, MAX_MORSE_LENGTH).trim(),
      from,
      source: m.source,
      at,
      ...(original === undefined ? {} : { original }),
    };
    if (MsgDeliverSchema.safeParse(deliver).success) return deliver;
    // Defensive: if the compressed form is somehow invalid, send the original.
    return {
      v: PROTOCOL_VERSION,
      type: 'msg.deliver',
      id: m.id,
      text: m.text,
      morse: encode(m.text).morse.slice(0, MAX_MORSE_LENGTH).trim(),
      from,
      source: m.source,
      at,
    };
  }

  private async relayText(s: SessionState, m: MsgText): Promise<void> {
    if (s.seat === null) return this.error(s, 'NOT_IN_ROOM', 'join a room first', m.reqId);
    const { code, role } = s.seat;
    const to = otherRole(role);
    // De-duplicate before compressing, so a resend (outbox flush after a
    // reconnect, or a client replaying ids) never costs a second model call.
    const known = await this.store.recall(code, role, m.id, this.now());
    if (known !== null) {
      this.send(
        s,
        known === 'seen'
          ? ack(m.id, this.now(), undefined, false, m.reqId)
          : ack(m.id, this.now(), known.message.text, known.pending, m.reqId),
      );
      return;
    }
    if ((await this.store.getRoom(code)) === null) {
      return this.error(s, 'ROOM_NOT_FOUND', 'your room is no longer available', m.reqId);
    }
    const deliver = await this.composeDelivery(m, role, to, code, s.budgetKey);
    // Nobody in the other seat right now: hold the message and report its
    // fate later (msg.status), instead of claiming it was delivered.
    const peer = this.peerOf(s);
    const held = peer === undefined;
    const recorded = await this.store.record(code, to, deliver, this.now(), { held });
    if (!recorded.ok) return this.error(s, 'ROOM_NOT_FOUND', 'your room is no longer available', m.reqId);

    if (!recorded.duplicate && peer !== undefined) {
      this.send(peer, deliver);
      await this.store.markDelivered(code, to, recorded.stored.seq);
    }
    // The ack carries the delivered form so the sender sees what is felt.
    this.send(s, ack(m.id, this.now(), deliver.text, held, m.reqId));
    await this.flushNotices(code);
  }

  private async closed(s: SessionState): Promise<void> {
    if (!this.sessions.has(s)) return;
    s.open = false;
    this.sessions.delete(s);
    await s.queue.catch(() => undefined);
    await this.leaveSeat(s, false);
  }
}

function ack(id: string, at: number, text: string | undefined, pending: boolean, reqId: string | undefined): ServerMessage {
  const frame: MsgAck = { v: PROTOCOL_VERSION, type: 'msg.ack', id, at };
  if (text !== undefined) frame.text = text;
  if (pending) frame.pending = true;
  return withReq(frame, reqId);
}

function withReq<T extends ServerMessage>(message: T, reqId: string | undefined): T {
  return reqId === undefined ? message : { ...message, reqId };
}
