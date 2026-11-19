import type { z } from 'zod';
import { MAX_FRAME_BYTES, PROTOCOL_VERSION } from './common.js';
import type { ErrorCode } from './common.js';
import { ClientMessageSchema } from './client.js';
import type { ClientMessage } from './client.js';
import { ServerMessageSchema } from './server.js';
import type { ServerMessage } from './server.js';

export interface WireError {
  code: Extract<ErrorCode, 'BAD_REQUEST' | 'UNSUPPORTED_VERSION' | 'PAYLOAD_TOO_LARGE'>;
  message: string;
}

export type ParseResult<T> = { ok: true; message: T } | { ok: false; error: WireError };

/** UTF-8 byte length of a string, without relying on TextEncoder. */
export function utf8ByteLength(s: string): number {
  let bytes = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return 'invalid message';
  const path = issue.path.map(String).join('.');
  const text = path === '' ? issue.message : `${path}: ${issue.message}`;
  return text.slice(0, 300);
}

function parseWith<T>(schema: z.ZodType<T>, raw: unknown, maxBytes: number): ParseResult<T> {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (utf8ByteLength(raw) > maxBytes) {
      return { ok: false, error: { code: 'PAYLOAD_TOO_LARGE', message: `frame exceeds ${maxBytes} bytes` } };
    }
    try {
      value = JSON.parse(raw) as unknown;
    } catch {
      return { ok: false, error: { code: 'BAD_REQUEST', message: 'frame is not valid JSON' } };
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: { code: 'BAD_REQUEST', message: 'message must be a JSON object' } };
  }
  const v = (value as { v?: unknown }).v;
  if (v !== PROTOCOL_VERSION) {
    return {
      ok: false,
      error: { code: 'UNSUPPORTED_VERSION', message: `expected protocol version ${PROTOCOL_VERSION}` },
    };
  }
  const result = schema.safeParse(value);
  if (!result.success) return { ok: false, error: { code: 'BAD_REQUEST', message: describeIssue(result.error) } };
  return { ok: true, message: result.data };
}

/**
 * Parse a frame from a client. Accepts the raw text frame or an already
 * decoded value. Never throws.
 */
export function parseClientMessage(raw: unknown, maxBytes: number = MAX_FRAME_BYTES): ParseResult<ClientMessage> {
  return parseWith(ClientMessageSchema, raw, maxBytes);
}

/** Parse a frame from the server. Never throws. */
export function parseServerMessage(raw: unknown, maxBytes: number = MAX_FRAME_BYTES): ParseResult<ServerMessage> {
  return parseWith(ServerMessageSchema, raw, maxBytes);
}

/** Serialize a message for the wire. */
export function serializeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}
