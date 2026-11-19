import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { encode } from '@knock-twice/morse-core';
import { parseServerMessage } from '@knock-twice/protocol';
import type { ClientMessage, ServerMessage } from '@knock-twice/protocol';
import type { CompressOptions, CompressOutput, Provider } from '../../src/ai/Provider.js';
import { startServer } from '../../src/app.js';
import type { AppOverrides, RunningServer } from '../../src/app.js';
import { silentLogger } from '../../src/logger.js';
import { MemoryRoomStore } from '../../src/rooms/RoomStore.js';
import { testConfig } from '../helpers.js';

interface Client {
  ws: WebSocket;
  send(m: ClientMessage | string): void;
  next<T extends ServerMessage['type']>(type?: T, timeoutMs?: number): Promise<Extract<ServerMessage, { type: T }>>;
  received: ServerMessage[];
  closed: Promise<number>;
}

const servers: RunningServer[] = [];
const clients: WebSocket[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.terminate();
  for (const s of servers.splice(0)) await s.stop();
});

async function start(env: Record<string, string> = {}, overrides: AppOverrides = {}): Promise<RunningServer> {
  const s = await startServer(testConfig(env), silentLogger, { webDistDir: null, ...overrides });
  servers.push(s);
  return s;
}

function connect(server: RunningServer, headers: Record<string, string> = {}): Promise<Client> {
  const ws = new WebSocket(`ws://127.0.0.1:${server.address.port}/ws`, { headers });
  clients.push(ws);
  const received: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  let cursor = 0;
  ws.on('message', (data) => {
    const parsed = parseServerMessage(data.toString());
    if (!parsed.ok) throw new Error(`server sent an invalid frame: ${data.toString()}`);
    received.push(parsed.message);
    for (const w of waiters.splice(0)) w();
  });
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));

  const client: Client = {
    ws,
    received,
    closed,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    next: (type, timeoutMs = 3000) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type ?? 'a message'}`)), timeoutMs);
        const check = (): void => {
          while (cursor < received.length) {
            const m = received[cursor];
            cursor += 1;
            if (m !== undefined && (type === undefined || m.type === type)) {
              clearTimeout(timer);
              resolve(m as Extract<ServerMessage, { type: NonNullable<typeof type> }>);
              return;
            }
          }
          waiters.push(check);
        };
        check();
      }),
  };
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(client));
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => reject(new Error(`upgrade refused: ${res.statusCode}`)));
  });
}

async function pair(server: RunningServer): Promise<{ speaker: Client; tapper: Client; code: string }> {
  const speaker = await connect(server);
  speaker.send({ v: 1, type: 'room.create', role: 'speaker', reqId: 'c1' });
  const created = await speaker.next('room.created');
  const tapper = await connect(server);
  tapper.send({ v: 1, type: 'room.join', code: created.code, role: 'tapper' });
  const joined = await tapper.next('room.joined');
  expect(joined.peers).toEqual(['speaker']);
  await speaker.next('peer.joined');
  return { speaker, tapper, code: created.code };
}

/** A stand-in model that counts calls and returns a fixed short form. */
function countingModel(text = 'PLS WAIT'): { provider: Provider; calls: () => number } {
  let calls = 0;
  const provider: Provider = {
    name: 'bedrock',
    compress: async (_t: string, _o: CompressOptions): Promise<CompressOutput> => {
      calls += 1;
      return { text, applied: ['ai:test'] };
    },
    predict: async () => ({ words: [], phrases: [] }),
  };
  return { provider, calls: () => calls };
}

describe('WebSocket relay', () => {
  it('pairs two clients by room code and delivers messages with Morse attached', async () => {
    const server = await start();
    const { speaker, tapper } = await pair(server);

    tapper.send({ v: 1, type: 'settings.sync', settings: { compression: 'off', wpm: 10 } });
    expect((await speaker.next('peer.settings')).settings).toEqual({ compression: 'off', wpm: 10 });

    speaker.send({ v: 1, type: 'msg.text', id: 'm1', text: 'SOS', source: 'typed', reqId: 'r9' });
    const deliver = await tapper.next('msg.deliver');
    expect(deliver).toMatchObject({ id: 'm1', text: 'SOS', morse: '... --- ...', from: 'speaker', source: 'typed' });
    expect(deliver.original).toBeUndefined();
    const ack = await speaker.next('msg.ack');
    expect(ack).toMatchObject({ id: 'm1', reqId: 'r9', text: 'SOS' });

    tapper.send({ v: 1, type: 'msg.text', id: 't1', text: 'YES', source: 'tap' });
    const back = await speaker.next('msg.deliver');
    expect(back.morse).toBe(encode('YES').morse);
    expect(back.from).toBe('tapper');
  });

  it('compresses speech for the tapper using their delivery settings', async () => {
    const server = await start();
    const { speaker, tapper } = await pair(server);
    speaker.send({ v: 1, type: 'msg.text', id: 'm2', text: 'Um, could you please wait, thank you', source: 'speech' });
    const deliver = await tapper.next('msg.deliver');
    expect(deliver.original).toBe('Um, could you please wait, thank you');
    expect(deliver.text).toContain('PLS');
    expect(deliver.text.length).toBeLessThan(deliver.original?.length ?? 0);
    expect(deliver.morse).toBe(encode(deliver.text).morse);
    // The speaker's ack carries exactly what the reader received.
    expect((await speaker.next('msg.ack')).text).toBe(deliver.text);
  });

  it('never calls the model twice for a resent message id', async () => {
    const model = countingModel();
    const server = await start({}, { primaryProvider: model.provider });
    const { speaker, tapper } = await pair(server);
    const frame: ClientMessage = { v: 1, type: 'msg.text', id: 'dup', text: 'could you please wait', source: 'typed' };
    speaker.send(frame);
    expect((await tapper.next('msg.deliver')).text).toBe('PLS WAIT');
    expect((await speaker.next('msg.ack')).text).toBe('PLS WAIT');
    speaker.send(frame);
    expect(await speaker.next('msg.ack')).toMatchObject({ id: 'dup', text: 'PLS WAIT' });
    expect(model.calls()).toBe(1);
    expect(tapper.received.filter((m) => m.type === 'msg.deliver')).toHaveLength(1);
  });

  it('charges relay compression to the same per-IP model budget as POST /api/compress', async () => {
    const model = countingModel();
    const server = await start({}, { primaryProvider: model.provider, httpRate: { compress: { capacity: 2, refillPerSecond: 0.001 } } });
    const { speaker, tapper } = await pair(server);
    // Different texts, so the compression cache cannot answer for the model.
    const texts = ['here', 'there', 'now', 'outside'].map((w) => `could you please wait ${w}, thank you`);
    for (const [i, text] of texts.entries()) {
      speaker.send({ v: 1, type: 'msg.text', id: `b${i}`, text, source: 'typed' });
      await tapper.next('msg.deliver');
    }
    // Two messages used the model; the rest were shortened by the free rules.
    expect(model.calls()).toBe(2);
    const delivered = tapper.received.filter((m) => m.type === 'msg.deliver');
    expect(delivered.map((m) => m.text).slice(0, 2)).toEqual(['PLS WAIT', 'PLS WAIT']);
    for (const m of delivered.slice(2)) expect(m.text).toContain('PLS');
    // The REST preview now shares the empty bucket.
    const res = await fetch(`http://127.0.0.1:${server.address.port}/api/compress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'please wait' }),
    });
    expect(res.status).toBe(429);
  });

  it('delivers the compression the speaker previewed, without spending a second model call', async () => {
    const model = countingModel('WAIT PLS');
    const server = await start({}, { primaryProvider: model.provider, httpRate: { compress: { capacity: 1, refillPerSecond: 0.001 } } });
    const { speaker, tapper } = await pair(server);
    const text = 'could you please wait for me';
    // The Composer previews with the reader's settings (here the defaults).
    const res = await fetch(`http://127.0.0.1:${server.address.port}/api/compress`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, mode: 'standard', qCodes: false }),
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: { text: string } }).data.text).toBe('WAIT PLS');
    // The preview took the last token, yet the delivery is the previewed text.
    speaker.send({ v: 1, type: 'msg.text', id: 'p1', text, source: 'typed' });
    expect((await tapper.next('msg.deliver')).text).toBe('WAIT PLS');
    expect((await speaker.next('msg.ack')).text).toBe('WAIT PLS');
    expect(model.calls()).toBe(1);
  });

  it('acks a message for an absent reader as pending, then reports delivery when they resume', async () => {
    const server = await start();
    const { speaker, tapper, code } = await pair(server);
    const joined = tapper.received.find((m) => m.type === 'room.joined');
    const token = joined?.type === 'room.joined' ? joined.resumeToken : undefined;
    tapper.ws.close();
    await tapper.closed;
    expect(await speaker.next('peer.left')).toEqual({ v: 1, type: 'peer.left', role: 'tapper' });

    speaker.send({ v: 1, type: 'msg.text', id: 'held', text: 'BACK SOON', source: 'typed' });
    expect(await speaker.next('msg.ack')).toMatchObject({ id: 'held', pending: true });
    // A resend while still held stays pending.
    speaker.send({ v: 1, type: 'msg.text', id: 'held', text: 'BACK SOON', source: 'typed' });
    expect(await speaker.next('msg.ack')).toMatchObject({ id: 'held', pending: true });

    const again = await connect(server);
    again.send({ v: 1, type: 'room.join', code, role: 'tapper', resumeToken: token ?? '' });
    expect((await again.next('msg.deliver')).id).toBe('held');
    expect(await speaker.next('msg.status')).toMatchObject({ updates: [{ id: 'held', status: 'delivered' }] });

    // With the reader present, acks are not pending and no status follows.
    speaker.send({ v: 1, type: 'msg.text', id: 'live', text: 'HI', source: 'typed' });
    const live = await speaker.next('msg.ack');
    expect(live.pending).toBeUndefined();
    expect(speaker.received.filter((m) => m.type === 'msg.status')).toHaveLength(1);
  });

  it('tells the speaker which held messages were deleted when the reader\'s grace runs out', async () => {
    const store = new MemoryRoomStore({ ttlMs: 60_000, maxRooms: 10, reconnectGraceMs: 40 });
    const server = await start({}, { store, sweepMs: 60_000 });
    const { speaker, tapper, code } = await pair(server);
    speaker.send({ v: 1, type: 'msg.text', id: 'felt', text: 'HELLO', source: 'typed' });
    await tapper.next('msg.deliver');
    tapper.ws.close();
    await tapper.closed;
    await speaker.next('peer.left');
    speaker.send({ v: 1, type: 'msg.text', id: 'lost-1', text: 'ARE YOU THERE', source: 'typed' });
    speaker.send({ v: 1, type: 'msg.text', id: 'lost-2', text: 'CALL ME', source: 'typed' });
    expect((await speaker.next('msg.ack')).pending).toBe(true);
    expect((await speaker.next('msg.ack')).pending).toBe(true);

    await new Promise((r) => setTimeout(r, 60));
    await server.hub.sweep();
    const status = await speaker.next('msg.status');
    expect(status.updates).toEqual([
      { id: 'lost-1', status: 'expired' },
      { id: 'lost-2', status: 'expired' },
    ]);
    expect(await speaker.next('peer.left')).toMatchObject({ role: 'tapper', vacated: true });

    // The returning reader starts empty, and the speaker is not told twice.
    const back = await connect(server);
    back.send({ v: 1, type: 'room.join', code, role: 'tapper' });
    expect((await back.next('room.joined')).resumed).toBe(false);
    await speaker.next('peer.joined');
    await server.hub.sweep();
    expect(back.received.some((m) => m.type === 'msg.deliver')).toBe(false);
    expect(speaker.received.filter((m) => m.type === 'msg.status')).toHaveLength(1);
  });

  it('gives a stranger who takes a freed seat none of the earlier conversation', async () => {
    const server = await start();
    const { speaker, tapper, code } = await pair(server);
    speaker.send({ v: 1, type: 'msg.text', id: 'secret', text: 'MY PIN IS 4821', source: 'typed' });
    await tapper.next('msg.deliver');
    tapper.send({ v: 1, type: 'room.leave' });
    // An explicit leave frees the seat, so the speaker drops the reader's settings.
    expect(await speaker.next('peer.left')).toMatchObject({ role: 'tapper', vacated: true });

    const stranger = await connect(server);
    stranger.send({ v: 1, type: 'room.join', code, role: 'tapper' });
    expect((await stranger.next('room.joined')).resumed).toBe(false);
    stranger.send({ v: 1, type: 'ping', t: 1 });
    await stranger.next('pong');
    expect(stranger.received.some((m) => m.type === 'msg.deliver')).toBe(false);
  });

  it('relays typing indicators and answers ping', async () => {
    const server = await start();
    const { speaker, tapper } = await pair(server);
    tapper.send({ v: 1, type: 'msg.tapping', active: true });
    expect(await speaker.next('peer.tapping')).toMatchObject({ from: 'tapper', active: true });
    speaker.send({ v: 1, type: 'ping', t: 42 });
    expect(await speaker.next('pong')).toMatchObject({ t: 42 });
  });

  it('rejects a third participant with ROOM_FULL', async () => {
    const server = await start();
    const { code } = await pair(server);
    const third = await connect(server);
    third.send({ v: 1, type: 'room.join', code, role: 'tapper', reqId: 'x' });
    expect(await third.next('error')).toMatchObject({ code: 'ROOM_FULL', reqId: 'x' });
    third.send({ v: 1, type: 'room.join', code: 'ZZZZZZ', role: 'tapper' });
    expect((await third.next('error')).code).toBe('ROOM_NOT_FOUND');
  });

  it('answers invalid, oversized and binary frames with typed errors and stays open', async () => {
    const server = await start();
    const c = await connect(server);
    c.send('not json');
    expect((await c.next('error')).code).toBe('BAD_REQUEST');
    c.send(JSON.stringify({ v: 2, type: 'ping', t: 1 }));
    expect((await c.next('error')).code).toBe('UNSUPPORTED_VERSION');
    c.send(JSON.stringify({ v: 1, type: 'ping', t: 1, extra: true }));
    expect((await c.next('error')).code).toBe('BAD_REQUEST');
    c.send(JSON.stringify({ v: 1, type: 'msg.text', id: 'a', text: 'x'.repeat(5000), source: 'typed' }));
    expect((await c.next('error')).code).toBe('PAYLOAD_TOO_LARGE');
    c.ws.send(Buffer.from([1, 2, 3]));
    expect((await c.next('error')).code).toBe('BAD_REQUEST');
    c.send({ v: 1, type: 'msg.text', id: 'a', text: 'hi', source: 'typed' });
    expect((await c.next('error')).code).toBe('NOT_IN_ROOM');
    c.send({ v: 1, type: 'ping', t: 7 });
    expect((await c.next('pong')).t).toBe(7);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('rate limits a flooding connection with RATE_LIMITED, without crashing it', async () => {
    const server = await start({}, { wsRate: { capacity: 5, refillPerSecond: 1 } });
    const c = await connect(server);
    for (let i = 0; i < 12; i += 1) c.send({ v: 1, type: 'ping', t: i });
    const err = await c.next('error');
    expect(err.code).toBe('RATE_LIMITED');
    const pongs = c.received.filter((m) => m.type === 'pong');
    expect(pongs.length).toBeLessThanOrEqual(5);
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('lets a dropped participant resume and receive missed messages', async () => {
    const server = await start();
    const { speaker, tapper, code } = await pair(server);
    const joined = tapper.received.find((m) => m.type === 'room.joined');
    const token = joined?.type === 'room.joined' ? joined.resumeToken : undefined;
    expect(token).toBeDefined();

    tapper.ws.close();
    await tapper.closed;
    expect((await speaker.next('peer.left')).role).toBe('tapper');
    speaker.send({ v: 1, type: 'msg.text', id: 'while-away', text: 'BACK SOON', source: 'typed' });
    await speaker.next('msg.ack');

    const stranger = await connect(server);
    stranger.send({ v: 1, type: 'room.join', code, role: 'tapper' });
    // The away seat is still held for its owner, so the room counts as full.
    expect((await stranger.next('error')).code).toBe('ROOM_FULL');

    const again = await connect(server);
    again.send({ v: 1, type: 'room.join', code, role: 'tapper', resumeToken: token ?? '' });
    const rejoined = await again.next('room.joined');
    expect(rejoined.resumed).toBe(true);
    expect((await again.next('msg.deliver')).id).toBe('while-away');
    expect((await speaker.next('peer.joined')).role).toBe('tapper');
  });

  it('delivers messages sent before the other person joins', async () => {
    const server = await start();
    const speaker = await connect(server);
    speaker.send({ v: 1, type: 'room.create', role: 'speaker' });
    const { code } = await speaker.next('room.created');
    speaker.send({ v: 1, type: 'msg.text', id: 'early', text: 'HELLO', source: 'typed' });
    await speaker.next('msg.ack');
    const tapper = await connect(server);
    tapper.send({ v: 1, type: 'room.join', code, role: 'tapper' });
    await tapper.next('room.joined');
    expect((await tapper.next('msg.deliver')).id).toBe('early');
  });

  it('enforces the origin allow-list in production', async () => {
    const server = await start({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://knock.example' });
    await expect(connect(server, { origin: 'https://evil.example' })).rejects.toThrow(/403/);
    const ok = await connect(server, { origin: 'https://knock.example' });
    expect(ok.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('only upgrades on /ws and reports connections in health', async () => {
    const server = await start();
    const bad = new WebSocket(`ws://127.0.0.1:${server.address.port}/other`);
    clients.push(bad);
    await expect(
      new Promise((resolve, reject) => {
        bad.once('open', resolve);
        bad.once('error', reject);
      }),
    ).rejects.toThrow();
    await connect(server);
    const res = await fetch(`http://127.0.0.1:${server.address.port}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { connections: number } };
    expect(body.data.connections).toBe(1);
  });
});
