import { describe, expect, it } from 'vitest';
import {
  ApiErrorBodySchema,
  ClientMessageSchema,
  CompressEnvelopeSchema,
  CompressRequestSchema,
  DEFAULT_SETTINGS,
  HealthResponseSchema,
  MAX_TEXT_LENGTH,
  PredictRequestSchema,
  ROOM_CODE_ALPHABET,
  ServerMessageSchema,
  SettingsSchema,
  isRoomCode,
  normalizeRoomCode,
  parseClientMessage,
  parseServerMessage,
  roomCodeFromBytes,
  serializeMessage,
  utf8ByteLength,
} from '../../src/index.js';
import type { ClientMessage, ServerMessage } from '../../src/index.js';

describe('room codes', () => {
  it('uses a 32 character alphabet without look-alikes', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    for (const ch of 'IO01') expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(false);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
  });

  it('validates and normalizes codes', () => {
    expect(isRoomCode('K7WX2B')).toBe(true);
    expect(isRoomCode('k7wx2b')).toBe(false);
    expect(isRoomCode('K7WX2')).toBe(false);
    expect(isRoomCode('K7WXOB')).toBe(false);
    expect(normalizeRoomCode(' k7w-x2b ')).toBe('K7WX2B');
    expect(normalizeRoomCode('HELLO1')).toBeNull();
  });

  it('maps random bytes to codes without bias', () => {
    expect(roomCodeFromBytes([0, 31, 32, 255, 64, 1])).toBe('A9A9AB');
    expect(() => roomCodeFromBytes([1, 2, 3])).toThrow(RangeError);
  });
});

describe('client messages', () => {
  it('parses every client message type', () => {
    const messages: ClientMessage[] = [
      { v: 1, type: 'room.create', role: 'speaker', reqId: 'r1' },
      { v: 1, type: 'room.join', code: 'K7WX2B', role: 'tapper' },
      { v: 1, type: 'room.leave' },
      { v: 1, type: 'msg.text', id: 'm-1', text: 'Hello there', source: 'speech' },
      { v: 1, type: 'msg.tapping', active: true },
      { v: 1, type: 'settings.sync', settings: { wpm: 10, haptics: false } },
      { v: 1, type: 'ping', t: 1234 },
    ];
    for (const m of messages) {
      expect(parseClientMessage(serializeMessage(m))).toEqual({ ok: true, message: m });
    }
  });

  it('rejects malformed JSON, non-objects and wrong versions with specific codes', () => {
    expect(parseClientMessage('{nope')).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(parseClientMessage('[1,2]')).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(parseClientMessage('null')).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(parseClientMessage('{"v":2,"type":"ping","t":1}')).toMatchObject({
      ok: false,
      error: { code: 'UNSUPPORTED_VERSION' },
    });
  });

  it('rejects oversized frames before parsing', () => {
    const huge = JSON.stringify({ v: 1, type: 'ping', t: 1, pad: 'x'.repeat(9000) });
    expect(parseClientMessage(huge)).toMatchObject({ ok: false, error: { code: 'PAYLOAD_TOO_LARGE' } });
  });

  it('enforces text limits', () => {
    const msg = (text: string): unknown => ({ v: 1, type: 'msg.text', id: 'a', text, source: 'typed' });
    expect(ClientMessageSchema.safeParse(msg('x'.repeat(MAX_TEXT_LENGTH))).success).toBe(true);
    expect(ClientMessageSchema.safeParse(msg('x'.repeat(MAX_TEXT_LENGTH + 1))).success).toBe(false);
    expect(ClientMessageSchema.safeParse(msg('')).success).toBe(false);
    expect(ClientMessageSchema.safeParse(msg('   \n ')).success).toBe(false);
  });

  it('rejects unknown types, unknown fields and bad room codes', () => {
    expect(ClientMessageSchema.safeParse({ v: 1, type: 'room.nuke' }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ v: 1, type: 'ping', t: 1, admin: true }).success).toBe(false);
    expect(ClientMessageSchema.safeParse({ v: 1, type: 'room.join', code: 'ABC', role: 'tapper' }).success).toBe(
      false,
    );
    expect(ClientMessageSchema.safeParse({ v: 1, type: 'room.join', code: 'K7WX2B', role: 'ghost' }).success).toBe(
      false,
    );
  });

  it('reports the failing field in the error message', () => {
    const r = parseClientMessage({ v: 1, type: 'msg.text', id: 'a', text: 'hi', source: 'telepathy' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/^source/);
  });
});

describe('resume tokens', () => {
  it('accepts an optional resume token on room.join and rejects malformed ones', () => {
    const token = 'abcdefghijklmnop_-123';
    expect(parseClientMessage({ v: 1, type: 'room.join', code: 'K7WX2B', role: 'tapper', resumeToken: token }).ok).toBe(
      true,
    );
    expect(parseClientMessage({ v: 1, type: 'room.join', code: 'K7WX2B', role: 'tapper', resumeToken: 'short' }).ok).toBe(
      false,
    );
    expect(
      parseClientMessage({ v: 1, type: 'room.join', code: 'K7WX2B', role: 'tapper', resumeToken: 'has spaces in it!!' })
        .ok,
    ).toBe(false);
  });

  it('carries the token and resumed flag on room.joined', () => {
    const r = parseServerMessage({
      v: 1,
      type: 'room.joined',
      code: 'K7WX2B',
      role: 'tapper',
      peers: ['speaker'],
      expiresAt: 1,
      resumeToken: 'abcdefghijklmnopqrstuvwx',
      resumed: true,
    });
    expect(r.ok).toBe(true);
  });
});

describe('server messages', () => {
  it('parses every server message type', () => {
    const messages: ServerMessage[] = [
      { v: 1, type: 'room.created', code: 'K7WX2B', role: 'speaker', expiresAt: 1_800_000_000_000 },
      { v: 1, type: 'room.joined', code: 'K7WX2B', role: 'tapper', peers: ['speaker'], expiresAt: 1 },
      { v: 1, type: 'peer.joined', role: 'tapper' },
      { v: 1, type: 'peer.left', role: 'speaker' },
      { v: 1, type: 'peer.tapping', from: 'tapper', active: false },
      { v: 1, type: 'peer.settings', from: 'tapper', settings: { wpm: 8 } },
      {
        v: 1,
        type: 'msg.deliver',
        id: 'm1',
        text: 'PLS WAIT',
        original: 'Please wait',
        morse: '.--. .-.. ... / .-- .- .. -',
        from: 'speaker',
        source: 'speech',
        at: 5,
      },
      { v: 1, type: 'msg.ack', id: 'm1', at: 6 },
      { v: 1, type: 'msg.ack', id: 'm1', at: 6, text: 'PLS WAIT' },
      { v: 1, type: 'msg.ack', id: 'm1', at: 6, text: 'PLS WAIT', pending: true },
      { v: 1, type: 'msg.status', updates: [{ id: 'm1', status: 'expired' }] },
      { v: 1, type: 'peer.left', role: 'tapper', vacated: true },
      { v: 1, type: 'error', code: 'ROOM_FULL', message: 'room already has two people', reqId: 'r2' },
      { v: 1, type: 'pong', t: 1, serverTime: 2 },
    ];
    for (const m of messages) {
      expect(parseServerMessage(serializeMessage(m))).toEqual({ ok: true, message: m });
    }
  });

  it('rejects an empty or unknown msg.status', () => {
    expect(ServerMessageSchema.safeParse({ v: 1, type: 'msg.status', updates: [] }).success).toBe(false);
    expect(
      ServerMessageSchema.safeParse({ v: 1, type: 'msg.status', updates: [{ id: 'm1', status: 'read' }] }).success,
    ).toBe(false);
  });

  it('rejects morse strings with other characters', () => {
    const r = ServerMessageSchema.safeParse({
      v: 1,
      type: 'msg.deliver',
      id: 'm1',
      text: 'HI',
      morse: '.... <script>',
      from: 'speaker',
      source: 'typed',
      at: 1,
    });
    expect(r.success).toBe(false);
  });
});

describe('REST schemas', () => {
  it('validates compress requests', () => {
    expect(CompressRequestSchema.safeParse({ text: 'please wait', mode: 'telegraphese', wpm: 12 }).success).toBe(true);
    expect(CompressRequestSchema.safeParse({ text: 'x', wpm: 100 }).success).toBe(false);
    expect(CompressRequestSchema.safeParse({ text: 'x', mode: 'off' }).success).toBe(false);
  });

  it('validates predict requests', () => {
    expect(PredictRequestSchema.safeParse({ prefix: 'wa', limit: 5 }).success).toBe(true);
    expect(PredictRequestSchema.safeParse({ prefix: 'x'.repeat(65) }).success).toBe(false);
    expect(PredictRequestSchema.safeParse({ prefix: 'wa', limit: 0 }).success).toBe(false);
  });

  it('validates health and envelopes', () => {
    expect(
      HealthResponseSchema.safeParse({
        status: 'ok',
        version: '0.1.0',
        uptimeS: 3.2,
        ai: 'fallback',
        rooms: 0,
        connections: 0,
      }).success,
    ).toBe(true);
    expect(
      CompressEnvelopeSchema.safeParse({
        data: {
          text: 'PLS WAIT',
          original: 'PLEASE WAIT',
          morse: '.--. .-.. ... / .-- .- .. -',
          savedChars: 3,
          estimatedMs: 4000,
          originalEstimatedMs: 6000,
          provider: 'fallback',
          applied: ['PLEASE->PLS'],
        },
      }).success,
    ).toBe(true);
    expect(ApiErrorBodySchema.safeParse({ errors: [] }).success).toBe(false);
    expect(
      ApiErrorBodySchema.safeParse({ errors: [{ code: 'BAD_REQUEST', message: 'text is required', field: 'text' }] })
        .success,
    ).toBe(true);
  });
});

describe('settings and helpers', () => {
  it('ships valid default settings', () => {
    expect(SettingsSchema.parse(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });

  it('measures UTF-8 byte length', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('\u00e9')).toBe(2);
    expect(utf8ByteLength('\u0915')).toBe(3);
    expect(utf8ByteLength('\u{1F47B}')).toBe(4);
    expect(utf8ByteLength('\ud800')).toBe(3);
  });
});
