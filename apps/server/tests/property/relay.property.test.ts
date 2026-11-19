import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { MESSAGE_SOURCES, ROLES, ROOM_CODE_ALPHABET, parseServerMessage } from '@knock-twice/protocol';
import type { ClientMessage, ServerMessage } from '@knock-twice/protocol';
import { FallbackProvider } from '../../src/ai/FallbackProvider.js';
import { ResilientProvider } from '../../src/ai/Provider.js';
import { startServer } from '../../src/app.js';
import { silentLogger } from '../../src/logger.js';
import { MemoryRoomStore } from '../../src/rooms/RoomStore.js';
import { RelayHub } from '../../src/ws/handler.js';
import type { Transport } from '../../src/ws/handler.js';
import { testConfig } from '../helpers.js';

const idChars = 'abcXYZ019_-';
const idArb = fc
  .array(fc.constantFrom(...idChars), { minLength: 1, maxLength: 12 })
  .map((c) => c.join(''));
const roleArb = fc.constantFrom(...ROLES);
const codeArb = fc
  .array(fc.constantFrom(...ROOM_CODE_ALPHABET), { minLength: 6, maxLength: 6 })
  .map((c) => c.join(''));
const textArb = fc.string({ minLength: 1, maxLength: 120 }).filter((s) => s.trim().length > 0);

const validArb: fc.Arbitrary<ClientMessage> = fc.oneof(
  fc.record({ v: fc.constant(1 as const), type: fc.constant('room.create' as const), role: roleArb }),
  fc.record({ v: fc.constant(1 as const), type: fc.constant('room.join' as const), code: codeArb, role: roleArb }),
  fc.record({ v: fc.constant(1 as const), type: fc.constant('room.leave' as const) }),
  fc.record({
    v: fc.constant(1 as const),
    type: fc.constant('msg.text' as const),
    id: idArb,
    text: textArb,
    source: fc.constantFrom(...MESSAGE_SOURCES),
  }),
  fc.record({ v: fc.constant(1 as const), type: fc.constant('msg.tapping' as const), active: fc.boolean() }),
  fc.record({
    v: fc.constant(1 as const),
    type: fc.constant('settings.sync' as const),
    settings: fc.record(
      {
        wpm: fc.integer({ min: 5, max: 40 }),
        compression: fc.constantFrom('off' as const, 'standard' as const, 'telegraphese' as const),
        qCodes: fc.boolean(),
      },
      { requiredKeys: [] },
    ),
  }),
  fc.record({ v: fc.constant(1 as const), type: fc.constant('ping' as const), t: fc.nat() }),
);

/** Any frame a client could send: valid, near-valid, or garbage. */
const frameArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 4, arbitrary: validArb.map((m) => JSON.stringify(m)) },
  {
    weight: 2,
    arbitrary: fc
      .tuple(validArb, fc.string({ maxLength: 8 }), fc.jsonValue())
      .map(([m, k, v]) => JSON.stringify({ ...m, [k]: v })),
  },
  { weight: 1, arbitrary: fc.jsonValue().map((v) => JSON.stringify(v)) },
  { weight: 1, arbitrary: fc.string({ maxLength: 200 }) },
  { weight: 1, arbitrary: fc.string({ minLength: 4097, maxLength: 4200 }) },
);

class RecordingTransport implements Transport {
  frames: string[] = [];
  closedWith: number | null = null;
  send(data: string): void {
    this.frames.push(data);
  }
  close(code: number): void {
    this.closedWith = code;
  }
}

function makeHub(): RelayHub {
  const fallback = new FallbackProvider();
  return new RelayHub({
    store: new MemoryRoomStore({ ttlMs: 60 * 60_000, maxRooms: 50 }),
    ai: new ResilientProvider(null, fallback, { timeoutMs: 100 }, silentLogger),
    logger: silentLogger,
    rate: { capacity: 10_000, refillPerSecond: 10_000 },
  });
}

describe('relay robustness properties', () => {
  it('any sequence of frames yields only valid server messages and never closes or crashes the connection', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.boolean(), frameArb), { minLength: 1, maxLength: 25 }),
        async (steps) => {
          const hub = makeHub();
          const a = new RecordingTransport();
          const b = new RecordingTransport();
          const sa = hub.attach(a);
          const sb = hub.attach(b);
          // Put both sessions in one room so relay paths run too.
          await sa.receive(JSON.stringify({ v: 1, type: 'room.create', role: 'speaker' }));
          const created = JSON.parse(a.frames[0] ?? '{}') as { code?: string };
          await sb.receive(JSON.stringify({ v: 1, type: 'room.join', code: created.code, role: 'tapper' }));

          for (const [toA, frame] of steps) {
            await (toA ? sa : sb).receive(frame);
          }
          for (const t of [a, b]) {
            expect(t.closedWith).toBeNull();
            for (const f of t.frames) {
              const parsed = parseServerMessage(f, 1 << 20);
              expect(parsed.ok).toBe(true);
            }
          }
          // Every valid client frame got an observable outcome or was a silent
          // fire-and-forget type; the connection still answers ping.
          await sa.receive(JSON.stringify({ v: 1, type: 'ping', t: 99 }));
          const last = JSON.parse(a.frames[a.frames.length - 1] ?? '{}') as ServerMessage;
          expect(last).toMatchObject({ type: 'pong', t: 99 });
          await sa.closed();
          await sb.closed();
          expect(hub.connectionCount).toBe(0);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('every msg.text a seated participant sends is acked exactly once', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(idArb, textArb, fc.constantFrom(...MESSAGE_SOURCES)), { minLength: 1, maxLength: 15 }),
        async (messages) => {
          const hub = makeHub();
          const a = new RecordingTransport();
          const b = new RecordingTransport();
          const sa = hub.attach(a);
          const sb = hub.attach(b);
          await sa.receive(JSON.stringify({ v: 1, type: 'room.create', role: 'speaker' }));
          const { code } = JSON.parse(a.frames[0] ?? '{}') as { code: string };
          await sb.receive(JSON.stringify({ v: 1, type: 'room.join', code, role: 'tapper' }));
          for (const [id, text, source] of messages) {
            await sa.receive(JSON.stringify({ v: 1, type: 'msg.text', id, text, source }));
          }
          const acks = a.frames.map((f) => JSON.parse(f) as ServerMessage).filter((m) => m.type === 'msg.ack');
          expect(acks).toHaveLength(messages.length);
          const delivered = b.frames.map((f) => JSON.parse(f) as ServerMessage).filter((m) => m.type === 'msg.deliver');
          expect(delivered.map((m) => (m.type === 'msg.deliver' ? m.id : ''))).toEqual([
            ...new Set(messages.map(([id]) => id)),
          ]);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('a real socket survives arbitrary frames and still answers ping', async () => {
    const server = await startServer(testConfig(), silentLogger, {
      webDistDir: null,
      wsRate: { capacity: 10_000, refillPerSecond: 10_000 },
    });
    const ws = new WebSocket(`ws://127.0.0.1:${server.address.port}/ws`);
    const frames: string[] = [];
    let wake: (() => void) | null = null;
    ws.on('message', (d) => {
      frames.push(d.toString());
      wake?.();
    });
    await new Promise((resolve) => ws.once('open', resolve));
    try {
      await fc.assert(
        fc.asyncProperty(fc.array(frameArb, { minLength: 1, maxLength: 10 }), fc.nat(), async (batch, t) => {
          for (const f of batch) ws.send(f);
          ws.send(JSON.stringify({ v: 1, type: 'ping', t }));
          const pong = await new Promise<ServerMessage>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('no pong')), 3000);
            const check = (): void => {
              for (const f of frames) {
                const p = parseServerMessage(f, 1 << 20);
                expect(p.ok).toBe(true);
                if (p.ok && p.message.type === 'pong' && p.message.t === t) {
                  clearTimeout(timer);
                  wake = null;
                  resolve(p.message);
                  return;
                }
              }
              wake = check;
            };
            check();
          });
          expect(pong.type).toBe('pong');
          frames.length = 0;
          expect(ws.readyState).toBe(WebSocket.OPEN);
        }),
        { numRuns: 60 },
      );
    } finally {
      ws.terminate();
      await server.stop();
    }
  });
});
