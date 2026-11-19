import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { DEFAULT_SETTINGS, ROLES, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@knock-twice/protocol';
import type { DeliveryStatus, MsgDeliver, Role, Settings, SettingsPatch } from '@knock-twice/protocol';

/**
 * Room state for two-person conversations.
 *
 * A room has exactly two seats, one per role (speaker and tapper). A seat is
 * `connected`, `away` (connection dropped, reclaimable with the resume token
 * during the grace period) or empty. Every relayed message is kept in a
 * per-room ring buffer so a participant who reconnects, or who joins after
 * the other person already started talking, receives what they missed.
 *
 * History belongs to the seat, not the room: when a seat is freed (explicit
 * leave, or the reconnect grace running out) every message addressed to that
 * role is forgotten, so whoever claims the seat next starts with an empty
 * history instead of reading the previous occupant's conversation.
 *
 * A message recorded while its recipient is not connected is "held". The
 * sender is told later what became of it, through notices the relay drains
 * with `takeNotices`: `delivered` once the recipient reconnects and receives
 * it, `expired` when the recipient's seat is freed first (or the message
 * falls out of the history buffer) and it is deleted unread. A seat being
 * freed also produces a `vacated` notice for the other participant, whose
 * view of the freed seat's settings is then out of date.
 *
 * The interface is asynchronous so a shared store (Redis, DynamoDB) can
 * replace MemoryRoomStore without touching the relay.
 */

export const HISTORY_LIMIT = 50;
export const DEFAULT_RECONNECT_GRACE_MS = 120_000;
/** A reserved room that nobody joins is dropped after this long. */
export const DEFAULT_UNJOINED_TTL_MS = 10 * 60_000;

export interface RoomInfo {
  code: string;
  createdAt: number;
  expiresAt: number;
}

export interface StoredMessage {
  seq: number;
  to: Role;
  message: MsgDeliver;
}

export type JoinFailure = 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ROLE_TAKEN';

export type JoinResult =
  | {
      ok: true;
      room: RoomInfo;
      role: Role;
      resumeToken: string;
      resumed: boolean;
      /** Roles of the other participants currently connected. */
      peers: Role[];
      /** Messages addressed to this role that it has not received yet. */
      missed: StoredMessage[];
      /** Settings the other participant shared, if any. */
      peerSettings: Partial<Record<Role, SettingsPatch>>;
    }
  | { ok: false; reason: JoinFailure };

export type RecordResult =
  | { ok: true; duplicate: false; stored: StoredMessage }
  | { ok: true; duplicate: true }
  | { ok: false; reason: 'ROOM_NOT_FOUND' };

/** Something the relay must tell a participant (see the class comment). */
export type RoomNotice =
  | { kind: 'status'; id: string; status: DeliveryStatus }
  | { kind: 'vacated'; role: Role };

/** Notices kept per seat while its occupant is away; older ones are dropped. */
export const NOTICE_LIMIT = HISTORY_LIMIT * 4;

export interface RecordOptions {
  /** The recipient is not connected; report the outcome to the sender later. */
  held?: boolean;
}

export interface Recalled {
  message: MsgDeliver;
  /** Still held for an absent recipient. */
  pending: boolean;
}

export interface RoomStats {
  rooms: number;
  connectedSeats: number;
}

export interface RoomStore {
  /** Reserve a new room. Resolves to null when the server is at capacity. */
  create(now: number): Promise<RoomInfo | null>;
  join(code: string, role: Role, resumeToken: string | undefined, now: number): Promise<JoinResult>;
  /** The connection for a seat dropped; keep the seat for the grace period. */
  markAway(code: string, role: Role, now: number): Promise<void>;
  /** Free a seat. Deletes the room when no seat is held any more. */
  leave(code: string, role: Role, now: number): Promise<void>;
  /**
   * Was message `id` from `from` already recorded? Resolves to the stored
   * delivery while it is still in history, 'seen' once it has been evicted,
   * and null for a new message (or a missing room).
   */
  recall(code: string, from: Role, id: string, now: number): Promise<Recalled | 'seen' | null>;
  /** Store a message for delivery. De-duplicates by sender and message id. */
  record(code: string, to: Role, message: MsgDeliver, now: number, options?: RecordOptions): Promise<RecordResult>;
  /** The seat has received every message up to and including `seq`. */
  markDelivered(code: string, role: Role, seq: number): Promise<void>;
  /** Remove and return the notices waiting for a seat. */
  takeNotices(code: string, role: Role): Promise<RoomNotice[]>;
  /** Merge a settings patch into a seat; resolves to the merged settings. */
  updateSettings(code: string, role: Role, patch: SettingsPatch, now: number): Promise<Settings | null>;
  /** Current delivery settings of a seat (defaults when never shared). */
  getSettings(code: string, role: Role): Promise<Settings | null>;
  getRoom(code: string): Promise<RoomInfo | null>;
  /** Drop expired rooms and stale seats. Resolves to the codes removed. */
  sweep(now: number): Promise<string[]>;
  stats(): Promise<RoomStats>;
}

export interface MemoryRoomStoreOptions {
  ttlMs: number;
  maxRooms: number;
  reconnectGraceMs?: number;
  unjoinedTtlMs?: number;
  /** Injectable code generator (tests). Defaults to crypto.randomInt. */
  generateCode?: () => string;
}

interface Seat {
  state: 'connected' | 'away';
  token: string;
  awaySince: number;
  /** Highest message seq this seat has received. */
  deliveredSeq: number;
  settings: Settings;
  shared: SettingsPatch | null;
}

interface Room {
  code: string;
  createdAt: number;
  lastActivity: number;
  everJoined: boolean;
  seats: Map<Role, Seat>;
  history: StoredMessage[];
  nextSeq: number;
  /** Recent `${from}:${id}` keys, for de-duplication. */
  seenIds: Set<string>;
  seenOrder: string[];
  /** Seqs of messages recorded while their recipient was not connected. */
  held: Set<number>;
  /** Notices per recipient seat, oldest first. */
  notices: Map<Role, RoomNotice[]>;
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function generateResumeToken(): string {
  return randomBytes(24).toString('base64url');
}

function tokensEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function otherRole(role: Role): Role {
  return role === 'speaker' ? 'tapper' : 'speaker';
}

export class MemoryRoomStore implements RoomStore {
  private readonly rooms = new Map<string, Room>();
  private readonly ttlMs: number;
  private readonly maxRooms: number;
  private readonly graceMs: number;
  private readonly unjoinedTtlMs: number;
  private readonly generateCode: () => string;

  constructor(options: MemoryRoomStoreOptions) {
    this.ttlMs = options.ttlMs;
    this.maxRooms = options.maxRooms;
    this.graceMs = options.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS;
    this.unjoinedTtlMs = Math.min(options.unjoinedTtlMs ?? DEFAULT_UNJOINED_TTL_MS, options.ttlMs);
    this.generateCode = options.generateCode ?? generateRoomCode;
  }

  private info(room: Room): RoomInfo {
    return { code: room.code, createdAt: room.createdAt, expiresAt: this.expiresAt(room) };
  }

  private expiresAt(room: Room): number {
    return room.everJoined ? room.lastActivity + this.ttlMs : room.createdAt + this.unjoinedTtlMs;
  }

  /** Look up a live room; expired rooms are removed on access. */
  private live(code: string, now: number): Room | undefined {
    const room = this.rooms.get(code);
    if (room === undefined) return undefined;
    if (now >= this.expiresAt(room)) {
      this.rooms.delete(code);
      return undefined;
    }
    this.expireStaleSeats(room, now);
    return room;
  }

  private expireStaleSeats(room: Room, now: number): void {
    for (const [role, seat] of room.seats) {
      if (seat.state === 'away' && now - seat.awaySince >= this.graceMs) this.vacate(room, role);
    }
  }

  private notify(room: Room, to: Role, notice: RoomNotice): void {
    let list = room.notices.get(to);
    if (list === undefined) {
      list = [];
      room.notices.set(to, list);
    }
    list.push(notice);
    if (list.length > NOTICE_LIMIT) list.splice(0, list.length - NOTICE_LIMIT);
  }

  /** A held message is gone unread: tell its sender. */
  private expire(room: Room, stored: StoredMessage): void {
    if (!room.held.delete(stored.seq)) return;
    this.notify(room, stored.message.from, { kind: 'status', id: stored.message.id, status: 'expired' });
  }

  /**
   * Free a seat and forget the messages its occupant was sent. Senders of
   * held messages learn they expired, and the other participant learns the
   * seat is free. Notices waiting for the old occupant are dropped with it.
   */
  private vacate(room: Room, role: Role): void {
    room.seats.delete(role);
    room.notices.delete(role);
    for (const m of room.history) if (m.to === role) this.expire(room, m);
    room.history = room.history.filter((m) => m.to !== role);
    this.notify(room, otherRole(role), { kind: 'vacated', role });
  }

  async create(now: number): Promise<RoomInfo | null> {
    if (this.rooms.size >= this.maxRooms) {
      await this.sweep(now);
      if (this.rooms.size >= this.maxRooms) return null;
    }
    let code = this.generateCode();
    // 32^6 is about 10^9 codes; collisions are rare but must never merge rooms.
    for (let attempt = 0; this.rooms.has(code); attempt += 1) {
      if (attempt >= 20) return null;
      code = this.generateCode();
    }
    const room: Room = {
      code,
      createdAt: now,
      lastActivity: now,
      everJoined: false,
      seats: new Map(),
      history: [],
      nextSeq: 1,
      seenIds: new Set(),
      seenOrder: [],
      held: new Set(),
      notices: new Map(),
    };
    this.rooms.set(code, room);
    return this.info(room);
  }

  async join(code: string, role: Role, resumeToken: string | undefined, now: number): Promise<JoinResult> {
    const room = this.live(code, now);
    if (room === undefined) return { ok: false, reason: 'ROOM_NOT_FOUND' };

    const existing = room.seats.get(role);
    let seat: Seat;
    let resumed = false;
    if (existing !== undefined) {
      if (resumeToken === undefined || !tokensEqual(resumeToken, existing.token)) {
        return { ok: false, reason: room.seats.size >= ROLES.length ? 'ROOM_FULL' : 'ROLE_TAKEN' };
      }
      // Reclaim the seat (also from a still-open stale connection) and rotate the token.
      existing.state = 'connected';
      existing.token = generateResumeToken();
      seat = existing;
      resumed = true;
    } else {
      seat = {
        state: 'connected',
        token: generateResumeToken(),
        awaySince: 0,
        deliveredSeq: 0,
        settings: { ...DEFAULT_SETTINGS },
        shared: null,
      };
      room.seats.set(role, seat);
      // The other participant no longer needs to hear that this seat was freed.
      const theirs = room.notices.get(otherRole(role));
      if (theirs !== undefined) {
        room.notices.set(
          otherRole(role),
          theirs.filter((n) => !(n.kind === 'vacated' && n.role === role)),
        );
      }
    }
    room.everJoined = true;
    room.lastActivity = now;

    const peers: Role[] = [];
    const peerSettings: Partial<Record<Role, SettingsPatch>> = {};
    const other = room.seats.get(otherRole(role));
    if (other !== undefined) {
      if (other.state === 'connected') peers.push(otherRole(role));
      if (other.shared !== null) peerSettings[otherRole(role)] = { ...other.shared };
    }

    const missed = room.history.filter((m) => m.to === role && m.seq > seat.deliveredSeq);

    return { ok: true, room: this.info(room), role, resumeToken: seat.token, resumed, peers, missed, peerSettings };
  }

  async markAway(code: string, role: Role, now: number): Promise<void> {
    const room = this.rooms.get(code);
    const seat = room?.seats.get(role);
    if (room === undefined || seat === undefined) return;
    seat.state = 'away';
    seat.awaySince = now;
  }

  async leave(code: string, role: Role, now: number): Promise<void> {
    const room = this.rooms.get(code);
    if (room === undefined) return;
    this.vacate(room, role);
    room.lastActivity = now;
    // Conversations are private: once nobody holds a seat, forget everything.
    if (room.seats.size === 0) this.rooms.delete(code);
  }

  async recall(code: string, from: Role, id: string, now: number): Promise<Recalled | 'seen' | null> {
    const room = this.live(code, now);
    if (room === undefined || !room.seenIds.has(`${from}:${id}`)) return null;
    const stored = room.history.find((m) => m.message.from === from && m.message.id === id);
    return stored === undefined ? 'seen' : { message: stored.message, pending: room.held.has(stored.seq) };
  }

  async record(
    code: string,
    to: Role,
    message: MsgDeliver,
    now: number,
    options: RecordOptions = {},
  ): Promise<RecordResult> {
    const room = this.live(code, now);
    if (room === undefined) return { ok: false, reason: 'ROOM_NOT_FOUND' };
    const key = `${message.from}:${message.id}`;
    if (room.seenIds.has(key)) return { ok: true, duplicate: true };

    room.seenIds.add(key);
    room.seenOrder.push(key);
    while (room.seenOrder.length > HISTORY_LIMIT * 4) {
      const old = room.seenOrder.shift();
      if (old !== undefined) room.seenIds.delete(old);
    }

    const stored: StoredMessage = { seq: room.nextSeq, to, message };
    room.nextSeq += 1;
    room.history.push(stored);
    if (options.held === true) room.held.add(stored.seq);
    if (room.history.length > HISTORY_LIMIT) {
      // A held message pushed out of the buffer will never be delivered.
      for (const old of room.history.splice(0, room.history.length - HISTORY_LIMIT)) this.expire(room, old);
    }
    room.lastActivity = now;
    return { ok: true, duplicate: false, stored };
  }

  async markDelivered(code: string, role: Role, seq: number): Promise<void> {
    const room = this.rooms.get(code);
    const seat = room?.seats.get(role);
    if (room === undefined || seat === undefined) return;
    if (seq > seat.deliveredSeq) seat.deliveredSeq = seq;
    for (const m of room.history) {
      if (m.to !== role || m.seq > seq || !room.held.delete(m.seq)) continue;
      this.notify(room, m.message.from, { kind: 'status', id: m.message.id, status: 'delivered' });
    }
  }

  async takeNotices(code: string, role: Role): Promise<RoomNotice[]> {
    const room = this.rooms.get(code);
    const list = room?.notices.get(role);
    if (room === undefined || list === undefined) return [];
    room.notices.delete(role);
    return list;
  }

  async updateSettings(code: string, role: Role, patch: SettingsPatch, now: number): Promise<Settings | null> {
    const room = this.live(code, now);
    const seat = room?.seats.get(role);
    if (room === undefined || seat === undefined) return null;
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as SettingsPatch;
    seat.settings = { ...seat.settings, ...defined };
    seat.shared = { ...(seat.shared ?? {}), ...defined };
    room.lastActivity = now;
    return { ...seat.settings };
  }

  async getSettings(code: string, role: Role): Promise<Settings | null> {
    const seat = this.rooms.get(code)?.seats.get(role);
    return seat === undefined ? null : { ...seat.settings };
  }

  async getRoom(code: string): Promise<RoomInfo | null> {
    const room = this.rooms.get(code);
    return room === undefined ? null : this.info(room);
  }

  async sweep(now: number): Promise<string[]> {
    const removed: string[] = [];
    for (const [code, room] of this.rooms) {
      this.expireStaleSeats(room, now);
      const abandoned = room.everJoined && room.seats.size === 0;
      if (abandoned || now >= this.expiresAt(room)) {
        this.rooms.delete(code);
        removed.push(code);
      }
    }
    return removed;
  }

  async stats(): Promise<RoomStats> {
    let connectedSeats = 0;
    for (const room of this.rooms.values()) {
      for (const seat of room.seats.values()) if (seat.state === 'connected') connectedSeats += 1;
    }
    return { rooms: this.rooms.size, connectedSeats };
  }
}
