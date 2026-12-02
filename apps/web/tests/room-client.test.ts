import { describe, expect, it } from 'vitest';
import { RoomClient, backoffDelay, describeError, relayOrigin, relayUrl, type KeyValueStore, type SocketLike } from '../src/net/RoomClient';
import { FakeClock } from './fake-clock';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Array<Record<string, unknown>> = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(): void {
    this.closed = true;
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(frame: unknown): void {
    this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
  }
  drop(code = 1006): void {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

class MemoryStore implements KeyValueStore {
  map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

const TOKEN = 'tok_abcdefghijklmnop1234';

function setup(code?: string, role: 'speaker' | 'tapper' = 'speaker', random: () => number = () => 0.5) {
  const clock = new FakeClock();
  const sockets: FakeSocket[] = [];
  const storage = new MemoryStore();
  const delivered: string[] = [];
  const client = new RoomClient({
    url: 'ws://test/ws',
    role,
    ...(code !== undefined ? { code } : {}),
    socketFactory: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    clock,
    storage,
    random,
    settings: { wpm: 12 },
    onMessage: (m) => delivered.push(m.text),
  });
  client.connect();
  return { clock, sockets, storage, client, delivered, last: () => sockets[sockets.length - 1] as FakeSocket };
}

describe('RoomClient', () => {
  it('creates a room, stores the resume token and syncs settings', () => {
    const { client, last, storage } = setup();
    last().open();
    expect(last().sent[0]).toEqual({ v: 1, type: 'room.create', role: 'speaker' });
    last().receive({ v: 1, type: 'room.created', code: 'ABC234', role: 'speaker', expiresAt: 1, resumeToken: TOKEN });
    expect(client.getSnapshot().status).toBe('joined');
    expect(client.getSnapshot().code).toBe('ABC234');
    expect(storage.getItem('knock-twice.resume.ABC234.speaker')).toBe(TOKEN);
    expect(last().sent[1]).toEqual({ v: 1, type: 'settings.sync', settings: { wpm: 12 } });
  });

  it('drops frames that fail protocol validation', () => {
    const { client, last } = setup('ABC234', 'tapper');
    last().open();
    last().receive('not json');
    last().receive({ v: 2, type: 'pong', t: 1, serverTime: 1 });
    last().receive({ v: 1, type: 'msg.deliver', id: 'x', text: 'HI', morse: '<script>', from: 'speaker', source: 'typed', at: 1 });
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'tapper', peers: ['speaker'], expiresAt: 1, extra: true });
    expect(client.getSnapshot().invalidFrames).toBe(4);
    expect(client.getSnapshot().status).toBe('connecting');
    expect(client.getSnapshot().messages).toHaveLength(0);
  });

  it('delivers messages once even when replayed after a resume', () => {
    const { client, last, delivered } = setup('ABC234', 'tapper');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'tapper', peers: ['speaker', 'tapper'], expiresAt: 1 });
    expect(client.getSnapshot().peerPresent).toBe(true);
    const frame = { v: 1, type: 'msg.deliver', id: 'm1', text: 'ARE U OK', morse: '.- .-. .', from: 'speaker', source: 'speech', at: 5 };
    last().receive(frame);
    last().receive(frame);
    expect(delivered).toEqual(['ARE U OK']);
    expect(client.getSnapshot().messages).toHaveLength(1);
  });

  it('reconnects with backoff and rejoins with the resume token, then flushes the outbox', () => {
    const { client, clock, sockets, last } = setup('ABC234');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1, resumeToken: TOKEN });
    last().drop();
    expect(client.getSnapshot().status).toBe('reconnecting');
    const sent = client.sendText('Dinner is ready', 'typed');
    expect(sockets).toHaveLength(1);
    clock.advance(backoffDelay(1, () => 0.5));
    expect(sockets).toHaveLength(2);
    last().open();
    expect(last().sent[0]).toEqual({ v: 1, type: 'room.join', code: 'ABC234', role: 'speaker', resumeToken: TOKEN });
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1, resumed: true });
    expect(last().sent.some((m) => m.type === 'msg.text' && m.id === sent.id)).toBe(true);
    last().receive({ v: 1, type: 'msg.ack', id: sent.id, at: 9 });
    expect(client.getSnapshot().messages[0]?.acked).toBe(true);
    expect(client.getSnapshot().messages[0]?.text).toBe('Dinner is ready');
  });

  it('shows the speaker the delivered (compressed) form from the ack', () => {
    const { client, last } = setup('ABC234');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker', 'tapper'], expiresAt: 1 });
    const sent = client.sendText('Could you please wait', 'typed');
    last().receive({ v: 1, type: 'msg.ack', id: sent.id, at: 9, text: 'PLS WAIT' });
    expect(client.getSnapshot().messages[0]).toMatchObject({ acked: true, text: 'PLS WAIT', original: 'Could you please wait' });
  });

  it('tracks held messages from waiting to delivered or expired, and never revives an expired one', () => {
    let n = 0;
    const { client, last } = setup('ABC234', 'speaker', () => ((n += 0.137) % 1));
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1 });
    const a = client.sendText('ARE YOU THERE', 'typed');
    const b = client.sendText('CALL ME', 'typed');
    last().receive({ v: 1, type: 'msg.ack', id: a.id, at: 2, text: 'ARE YOU THERE', pending: true });
    last().receive({ v: 1, type: 'msg.ack', id: b.id, at: 2, text: 'CALL ME', pending: true });
    const delivery = (): Array<string | undefined> => client.getSnapshot().messages.map((m) => m.delivery);
    expect(delivery()).toEqual(['waiting', 'waiting']);
    last().receive({ v: 1, type: 'msg.status', updates: [{ id: a.id, status: 'delivered' }] });
    last().receive({ v: 1, type: 'msg.status', updates: [{ id: b.id, status: 'expired' }] });
    expect(delivery()).toEqual(['delivered', 'expired']);
    // A late duplicate ack (outbox resend) must not turn "Not delivered" back into "Delivered".
    last().receive({ v: 1, type: 'msg.ack', id: b.id, at: 3 });
    expect(delivery()).toEqual(['delivered', 'expired']);
  });

  it('marks waiting receipts unknown when the relay freed our own seat while we were away', () => {
    let n = 0;
    const { client, clock, last } = setup('ABC234', 'speaker', () => ((n += 0.137) % 1));
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1, resumeToken: TOKEN });
    const held = client.sendText('ARE YOU THERE', 'typed');
    const done = client.sendText('HI', 'typed');
    last().receive({ v: 1, type: 'msg.ack', id: held.id, at: 2, pending: true });
    last().receive({ v: 1, type: 'msg.ack', id: done.id, at: 2 });
    last().drop();
    clock.advance(backoffDelay(1, () => 0.5));
    last().open();
    // The grace period ran out, so the relay gave us a fresh seat, not our old one.
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1, resumed: false });
    expect(client.getSnapshot().messages.map((m) => m.delivery)).toEqual(['unknown', 'delivered']);
  });

  it('acks to a present reader as delivered', () => {
    const { client, last } = setup('ABC234');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker', 'tapper'], expiresAt: 1 });
    const sent = client.sendText('HI', 'typed');
    last().receive({ v: 1, type: 'msg.ack', id: sent.id, at: 2, text: 'HI' });
    expect(client.getSnapshot().messages[0]?.delivery).toBe('delivered');
  });

  it("forgets the reader's settings when their seat is freed, but not when they only drop", () => {
    const { client, last } = setup('ABC234');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker', 'tapper'], expiresAt: 1 });
    last().receive({ v: 1, type: 'peer.settings', from: 'tapper', settings: { compression: 'off', wpm: 8 } });
    // A dropped connection keeps the seat, and the relay still uses its settings.
    last().receive({ v: 1, type: 'peer.left', role: 'tapper' });
    expect(client.getSnapshot().peerSettings).toEqual({ compression: 'off', wpm: 8 });
    last().receive({ v: 1, type: 'peer.left', role: 'tapper', vacated: true });
    expect(client.getSnapshot()).toMatchObject({ peerPresent: false, peerSettings: null });
  });

  it('backoff grows exponentially and is capped', () => {
    const r = () => 1;
    expect(backoffDelay(1, r)).toBe(400);
    expect(backoffDelay(2, r)).toBe(800);
    expect(backoffDelay(3, r)).toBe(1600);
    expect(backoffDelay(20, r)).toBe(15_000);
    expect(backoffDelay(1, () => 0)).toBe(240);
  });

  it('stops for good on ROOM_NOT_FOUND with a human message', () => {
    const { client, clock, sockets, last } = setup('ZZZ999');
    last().open();
    last().receive({ v: 1, type: 'error', code: 'ROOM_NOT_FOUND', message: 'room not found' });
    expect(client.getSnapshot().status).toBe('failed');
    expect(client.getSnapshot().error?.message).toBe(describeError('ROOM_NOT_FOUND', ''));
    clock.advance(60_000);
    expect(sockets).toHaveLength(1);
  });

  it('typing indicator and peer presence', () => {
    const { client, last } = setup('ABC234');
    last().open();
    last().receive({ v: 1, type: 'room.joined', code: 'ABC234', role: 'speaker', peers: ['speaker'], expiresAt: 1 });
    last().receive({ v: 1, type: 'peer.joined', role: 'tapper' });
    last().receive({ v: 1, type: 'peer.tapping', from: 'tapper', active: true });
    expect(client.getSnapshot().peerTapping).toBe(true);
    last().receive({ v: 1, type: 'peer.left', role: 'tapper' });
    expect(client.getSnapshot()).toMatchObject({ peerPresent: false, peerTapping: false });
    client.setTapping(true);
    client.setTapping(true);
    expect(last().sent.filter((m) => m.type === 'msg.tapping')).toHaveLength(1);
  });

  it('builds the relay URL from the page origin', () => {
    expect(relayUrl({ protocol: 'https:', host: 'kt.example' })).toBe('wss://kt.example/ws');
    expect(relayUrl({ protocol: 'http:', host: 'localhost:8787' })).toBe('ws://localhost:8787/ws');
  });

  it('uses a configured relay origin, and ignores a malformed or unsafe one', () => {
    const page = { protocol: 'https:', host: 'site.example' };
    expect(relayUrl(page, 'https://relay.example')).toBe('wss://relay.example/ws');
    expect(relayUrl(page, 'http://localhost:8787/')).toBe('ws://localhost:8787/ws');
    expect(relayOrigin(page, 'https://relay.example/some/path')).toBe('https://relay.example');
    expect(relayOrigin(page, '')).toBe('https://site.example');
    expect(relayOrigin(page, 'not a url')).toBe('https://site.example');
    expect(relayOrigin(page, 'javascript:alert(1)')).toBe('https://site.example');
  });
});
