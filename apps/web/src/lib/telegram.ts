import { z } from 'zod';
import { compress, isSupportedCharacter, normalizeTextDetailed, type CompressionMode } from '@knock-twice/morse-core';

/**
 * Haunted telegrams: a short message sealed into a link. The message lives
 * only in the URL hash (`/telegram#m=<payload>`), so it never reaches a
 * server. The payload is base64url of UTF-8 JSON `{ v: 1, t: text, f?: from }`.
 *
 * Everything that reads a hash treats it as untrusted input: size capped,
 * charset checked, decoded in try/catch, validated with zod, and the text is
 * stripped down to characters Morse can carry.
 */

/** Longest message the composer accepts. */
export const MAX_MESSAGE_CHARS = 120;
/** Longest signature the composer accepts. */
export const MAX_FROM_CHARS = 30;
/** Limits accepted from a link (a little looser than the composer). */
export const MAX_PAYLOAD_TEXT = 160;
export const MAX_PAYLOAD_FROM = 40;
/** Longest encoded payload we will even try to decode. */
export const MAX_ENCODED_LENGTH = 1024;

export const TELEGRAM_PATH = '/telegram';

export const TelegramPayloadSchema = z.object({
  v: z.literal(1),
  t: z.string().min(1).max(MAX_PAYLOAD_TEXT),
  f: z.string().max(MAX_PAYLOAD_FROM).optional(),
});

export type TelegramPayload = z.infer<typeof TelegramPayloadSchema>;

/** A sanitized telegram: text only holds characters Morse can encode. */
export interface Telegram {
  text: string;
  from?: string;
}

export interface Sanitized {
  /** Uppercase text with only encodable characters and single spaces. */
  text: string;
  /** Characters that were removed, each listed once, in first-seen order. */
  removed: string[];
}

/** Strip everything morse-core cannot encode. Idempotent. */
export function sanitizeText(input: string): Sanitized {
  const { text, dropped } = normalizeTextDetailed(input);
  return { text, removed: [...new Set(dropped)] };
}

/** True when every character is encodable or a single space. */
export function isEncodableText(text: string): boolean {
  for (const ch of text) if (ch !== ' ' && !isSupportedCharacter(ch)) return false;
  return true;
}

export interface PrepareOptions {
  shorten?: boolean;
  mode?: CompressionMode;
  from?: string;
}

export interface Prepared {
  /** What will be sealed and felt. Empty when nothing encodable remains. */
  telegram: Telegram;
  /** The message after cleaning, before shortening. */
  original: string;
  /** Characters removed from the message or the signature. */
  removed: string[];
  /** Shortening changed the message. */
  shortened: boolean;
}

/** Turn what the sender typed into a telegram ready to seal. */
export function prepareTelegram(message: string, options: PrepareOptions = {}): Prepared {
  const body = sanitizeText(message.slice(0, MAX_MESSAGE_CHARS));
  const sign = sanitizeText((options.from ?? '').slice(0, MAX_FROM_CHARS));
  let text = body.text;
  if (options.shorten === true && text !== '') {
    const short = compress(text, { mode: options.mode ?? 'standard' }).text;
    // Shortening must never empty a message ("um" alone) or add anything.
    if (short !== '' && short.length <= text.length) text = sanitizeText(short).text;
  }
  const telegram: Telegram = sign.text === '' ? { text } : { text, from: sign.text };
  return {
    telegram,
    original: body.text,
    removed: [...new Set([...body.removed, ...sign.removed])],
    shortened: text !== body.text,
  };
}

// ---------------------------------------------------------------- base64url

const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode base64url to a UTF-8 string, or null for anything malformed. */
export function fromBase64Url(encoded: string): string | null {
  if (encoded.length > MAX_ENCODED_LENGTH || !BASE64URL.test(encoded) || encoded.length % 4 === 1) return null;
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (encoded.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- payload

/** Encode a telegram as the `m` payload. */
export function encodeTelegram(telegram: Telegram): string {
  const payload: TelegramPayload = telegram.from === undefined || telegram.from === '' ? { v: 1, t: telegram.text } : { v: 1, t: telegram.text, f: telegram.from };
  return toBase64Url(JSON.stringify(payload));
}

/** Decode and validate an `m` payload. Never throws; null when invalid. */
export function decodeTelegram(encoded: string): Telegram | null {
  const json = fromBase64Url(encoded);
  if (json === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = TelegramPayloadSchema.safeParse(raw);
  if (!parsed.success) return null;
  const text = sanitizeText(parsed.data.t).text;
  if (text === '') return null;
  const from = parsed.data.f === undefined ? '' : sanitizeText(parsed.data.f).text;
  return from === '' ? { text } : { text, from };
}

/** The hash part of a telegram link, including the leading `#`. */
export function telegramHash(telegram: Telegram): string {
  return `#m=${encodeTelegram(telegram)}`;
}

/** A full shareable link. `origin` is e.g. `https://example.org`. */
export function telegramUrl(origin: string, telegram: Telegram): string {
  return `${origin.replace(/\/+$/, '')}${TELEGRAM_PATH}${telegramHash(telegram)}`;
}

export type HashState = { kind: 'none' } | { kind: 'telegram'; telegram: Telegram } | { kind: 'invalid' };

/** Does this hash carry a telegram payload at all (valid or not)? */
export function hasTelegramParam(hash: string): boolean {
  return readParam(hash) !== null;
}

function readParam(hash: string): string | null {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (body === '') return null;
  try {
    return new URLSearchParams(body).get('m');
  } catch {
    return null;
  }
}

/** Read `location.hash`. Never throws. */
export function parseTelegramHash(hash: string): HashState {
  const param = readParam(hash);
  if (param === null) return { kind: 'none' };
  const telegram = decodeTelegram(param);
  return telegram === null ? { kind: 'invalid' } : { kind: 'telegram', telegram };
}
