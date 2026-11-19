import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_MESSAGE_TYPES,
  COMPRESSION_MODES,
  ERROR_CODES,
  MAX_TEXT_LENGTH,
  MESSAGE_SOURCES,
  ROLES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  SERVER_MESSAGE_TYPES,
  isRoomCode,
  parseClientMessage,
  parseServerMessage,
  roomCodeFromBytes,
  serializeMessage,
  utf8ByteLength,
} from '../../src/index.js';
import type { ClientMessage, ServerMessage } from '../../src/index.js';

const RUNS = { numRuns: 300 };

const idChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-'.split('');
const idArb = fc.array(fc.constantFrom(...idChars), { minLength: 1, maxLength: 64 }).map((c) => c.join(''));
const roomCodeArb = fc
  .array(fc.constantFrom(...ROOM_CODE_ALPHABET.split('')), { minLength: ROOM_CODE_LENGTH, maxLength: ROOM_CODE_LENGTH })
  .map((c) => c.join(''));
const roleArb = fc.constantFrom(...ROLES);
const textArb = fc
  .string({ unit: 'binary', minLength: 1, maxLength: MAX_TEXT_LENGTH })
  .filter((s) => s.length <= MAX_TEXT_LENGTH && s.trim().length > 0);
const timeArb = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });
const morseArb = fc
  .array(fc.constantFrom('.', '-', ' ', '/'), { maxLength: 200 })
  .map((c) => c.join(''));
const settingsPatchArb = fc.record(
  {
    wpm: fc.integer({ min: 5, max: 40 }),
    farnsworthWpm: fc.integer({ min: 3, max: 40 }),
    haptics: fc.boolean(),
    audio: fc.boolean(),
    flash: fc.boolean(),
    compression: fc.constantFrom(...COMPRESSION_MODES),
    qCodes: fc.boolean(),
  },
  { requiredKeys: [] },
);
/** Adds the shared envelope fields, with reqId present or absent. */
const tokenArb = fc.stringMatching(/^[A-Za-z0-9_-]{16,128}$/);

function withBase<T extends object>(arb: fc.Arbitrary<T>): fc.Arbitrary<T & { v: 1; reqId?: string }> {
  return fc.tuple(arb, fc.option(idArb, { nil: undefined })).map(([m, reqId]) =>
    reqId === undefined ? { v: 1 as const, ...m } : { v: 1 as const, reqId, ...m },
  );
}

const clientArb: fc.Arbitrary<ClientMessage> = fc.oneof(
  withBase(fc.record({ type: fc.constant('room.create' as const), role: roleArb })),
  withBase(
    fc.record(
      { type: fc.constant('room.join' as const), code: roomCodeArb, role: roleArb, resumeToken: tokenArb },
      { requiredKeys: ['type', 'code', 'role'] },
    ),
  ),
  withBase(fc.record({ type: fc.constant('room.leave' as const) })),
  withBase(
    fc.record({
      type: fc.constant('msg.text' as const),
      id: idArb,
      text: textArb,
      source: fc.constantFrom(...MESSAGE_SOURCES),
    }),
  ),
  withBase(fc.record({ type: fc.constant('msg.tapping' as const), active: fc.boolean() })),
  withBase(fc.record({ type: fc.constant('settings.sync' as const), settings: settingsPatchArb })),
  withBase(fc.record({ type: fc.constant('ping' as const), t: timeArb })),
);

const serverArb: fc.Arbitrary<ServerMessage> = fc.oneof(
  withBase(
    fc.record(
      {
        type: fc.constant('room.created' as const),
        code: roomCodeArb,
        role: roleArb,
        expiresAt: timeArb,
        resumeToken: tokenArb,
      },
      { requiredKeys: ['type', 'code', 'role', 'expiresAt'] },
    ),
  ),
  withBase(
    fc.record(
      {
        type: fc.constant('room.joined' as const),
        code: roomCodeArb,
        role: roleArb,
        peers: fc.array(roleArb, { maxLength: 2 }),
        expiresAt: timeArb,
        resumeToken: tokenArb,
        resumed: fc.boolean(),
      },
      { requiredKeys: ['type', 'code', 'role', 'peers', 'expiresAt'] },
    ),
  ),
  withBase(fc.record({ type: fc.constant('peer.joined' as const), role: roleArb })),
  withBase(
    fc.record({ type: fc.constant('peer.left' as const), role: roleArb, vacated: fc.boolean() }, { requiredKeys: ['type', 'role'] }),
  ),
  withBase(fc.record({ type: fc.constant('peer.tapping' as const), from: roleArb, active: fc.boolean() })),
  withBase(fc.record({ type: fc.constant('peer.settings' as const), from: roleArb, settings: settingsPatchArb })),
  withBase(
    fc.record(
      {
        type: fc.constant('msg.deliver' as const),
        id: idArb,
        text: textArb,
        morse: morseArb,
        original: textArb,
        from: roleArb,
        source: fc.constantFrom(...MESSAGE_SOURCES),
        at: timeArb,
      },
      { requiredKeys: ['type', 'id', 'text', 'morse', 'from', 'source', 'at'] },
    ),
  ),
  withBase(
    fc.record(
      { type: fc.constant('msg.ack' as const), id: idArb, at: timeArb, text: textArb, pending: fc.boolean() },
      { requiredKeys: ['type', 'id', 'at'] },
    ),
  ),
  withBase(
    fc.record({
      type: fc.constant('msg.status' as const),
      updates: fc.array(fc.record({ id: idArb, status: fc.constantFrom('delivered' as const, 'expired' as const) }), {
        minLength: 1,
        maxLength: 5,
      }),
    }),
  ),
  withBase(
    fc.record({
      type: fc.constant('error' as const),
      code: fc.constantFrom(...ERROR_CODES),
      message: fc.string({ minLength: 1, maxLength: 300 }),
    }),
  ),
  withBase(fc.record({ type: fc.constant('pong' as const), t: timeArb, serverTime: timeArb })),
);

describe('protocol round-trip properties', () => {
  it('any valid client message survives serialize then parse unchanged', () => {
    fc.assert(
      fc.property(clientArb, (m) => {
        expect(parseClientMessage(serializeMessage(m), 1 << 20)).toEqual({ ok: true, message: m });
      }),
      RUNS,
    );
  });

  it('any valid server message survives serialize then parse unchanged', () => {
    fc.assert(
      fc.property(serverArb, (m) => {
        expect(parseServerMessage(serializeMessage(m), 1 << 20)).toEqual({ ok: true, message: m });
      }),
      RUNS,
    );
  });

  it('client and server unions never accept each other', () => {
    fc.assert(
      fc.property(clientArb, serverArb, (c, s) => {
        expect(parseServerMessage(c).ok).toBe(false);
        expect(parseClientMessage(s).ok).toBe(false);
      }),
      RUNS,
    );
  });
});

describe('protocol rejection properties', () => {
  it('rejects any message with a wrong version', () => {
    fc.assert(
      fc.property(
        clientArb,
        fc.oneof(fc.integer().filter((n) => n !== 1), fc.string(), fc.constant(null), fc.constant(undefined)),
        (m, v) => {
          const r = parseClientMessage({ ...m, v });
          expect(r).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_VERSION' } });
        },
      ),
      RUNS,
    );
  });

  it('rejects any message with an extra field', () => {
    fc.assert(
      fc.property(
        clientArb,
        fc.string({ minLength: 1, maxLength: 12 }).filter((k) => !['v', 'type', 'reqId', 'role', 'code', 'id', 'text', 'source', 'active', 'settings', 't', '__proto__'].includes(k)),
        fc.jsonValue(),
        (m, key, value) => {
          expect(parseClientMessage({ ...m, [key]: value }).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('rejects unknown message types', () => {
    fc.assert(
      fc.property(
        fc.string().filter((t) => !(CLIENT_MESSAGE_TYPES as readonly string[]).includes(t)),
        (type) => {
          expect(parseClientMessage({ v: 1, type }).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('rejects over-long or blank text', () => {
    fc.assert(
      fc.property(
        idArb,
        fc.oneof(
          fc.string({ minLength: MAX_TEXT_LENGTH + 1, maxLength: MAX_TEXT_LENGTH + 50 }),
          fc.array(fc.constantFrom(' ', '\n', '\t'), { maxLength: 10 }).map((c) => c.join('')),
        ),
        (id, text) => {
          const r = parseClientMessage({ v: 1, type: 'msg.text', id, text, source: 'typed' }, 1 << 20);
          expect(r.ok).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('rejects malformed room codes', () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 10 }).filter((c) => !isRoomCode(c)),
        roleArb,
        (code, role) => {
          expect(parseClientMessage({ v: 1, type: 'room.join', code, role }).ok).toBe(false);
        },
      ),
      RUNS,
    );
  });

  it('never throws on arbitrary input', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.jsonValue(), fc.json()), (raw) => {
        const c = parseClientMessage(raw);
        const s = parseServerMessage(raw);
        if (c.ok) expect(c.message.v).toBe(1);
        if (s.ok) expect(s.message.v).toBe(1);
      }),
      RUNS,
    );
  });

  it('server message types and client message types are disjoint', () => {
    for (const t of SERVER_MESSAGE_TYPES) expect((CLIENT_MESSAGE_TYPES as readonly string[]).includes(t)).toBe(false);
  });
});

describe('helper properties', () => {
  it('roomCodeFromBytes always yields a valid code', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: ROOM_CODE_LENGTH, maxLength: 16 }), (bytes) => {
        expect(isRoomCode(roomCodeFromBytes(bytes))).toBe(true);
      }),
      RUNS,
    );
  });

  it('utf8ByteLength matches Buffer.byteLength for well-formed strings', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (s) => {
        expect(utf8ByteLength(s)).toBe(Buffer.byteLength(s, 'utf8'));
      }),
      RUNS,
    );
  });
});
