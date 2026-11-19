import { z } from 'zod';

/** Wire protocol version. Every message carries `v: 1`. */
export const PROTOCOL_VERSION = 1 as const;

/**
 * Room codes use 32 characters that cannot be confused by eye, by ear or by
 * touch: no I/1, no O/0. 32 divides 256, so mapping random bytes is unbiased.
 */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

/** Maximum length of a conversation message, in UTF-16 code units. */
export const MAX_TEXT_LENGTH = 500;

/** Maximum size of one raw WebSocket frame, in UTF-8 bytes. */
export const MAX_FRAME_BYTES = 8192;

/** Maximum length of a Morse rendering of a message ('.', '-', ' ', '/'). */
export const MAX_MORSE_LENGTH = 6000;

export const ROLES = ['speaker', 'tapper'] as const;
export const MESSAGE_SOURCES = ['speech', 'typed', 'tap', 'phrase'] as const;
export const COMPRESSION_MODES = ['off', 'standard', 'telegraphese'] as const;
export const AI_PROVIDERS = ['bedrock', 'fallback'] as const;

export const ERROR_CODES = [
  'BAD_REQUEST',
  'UNSUPPORTED_VERSION',
  'PAYLOAD_TOO_LARGE',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'ROLE_TAKEN',
  'NOT_IN_ROOM',
  'RATE_LIMITED',
  'NOT_FOUND',
  'UNAVAILABLE',
  'INTERNAL',
] as const;

const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export const VersionSchema = z.literal(PROTOCOL_VERSION);

export const RoomCodeSchema = z.string().regex(ROOM_CODE_PATTERN, {
  message: `room code must be ${ROOM_CODE_LENGTH} characters from ${ROOM_CODE_ALPHABET}`,
});

/** A speaker talks or types; a tapper feels Morse and answers by tapping. */
export const RoleSchema = z.enum(ROLES);

export const MessageSourceSchema = z.enum(MESSAGE_SOURCES);

export const CompressionModeSchema = z.enum(COMPRESSION_MODES);

export const AiProviderSchema = z.enum(AI_PROVIDERS);

export const ErrorCodeSchema = z.enum(ERROR_CODES);

/** Conversation text: 1 to 500 characters, not only whitespace. */
export const MessageTextSchema = z
  .string()
  .min(1)
  .max(MAX_TEXT_LENGTH)
  .refine((s) => s.trim().length > 0, { message: 'text must not be blank' });

/** Client-generated message id (for acks and de-duplication). */
export const MessageIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, {
  message: 'id must be 1-64 characters of A-Z, a-z, 0-9, _ or -',
});

/** Optional request id the server echoes back in its reply. */
export const RequestIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/**
 * Opaque secret the server hands each participant so a dropped connection can
 * reclaim its seat (and receive missed messages) without anyone else being
 * able to take it.
 */
export const ResumeTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, {
  message: 'resumeToken must be 16-128 characters of A-Z, a-z, 0-9, _ or -',
});

/** Milliseconds since the Unix epoch (or a monotonic client clock for ping). */
export const TimestampSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const MorseStringSchema = z
  .string()
  .max(MAX_MORSE_LENGTH)
  .regex(/^[.\- /]*$/, { message: 'morse may only contain ".", "-", " " and "/"' });

export const WpmSchema = z.number().int().min(5).max(40);

/** Delivery preferences a participant shares with the room. */
export const SettingsSchema = z.strictObject({
  wpm: WpmSchema,
  farnsworthWpm: z.number().int().min(3).max(40).optional(),
  haptics: z.boolean(),
  audio: z.boolean(),
  flash: z.boolean(),
  compression: CompressionModeSchema,
  qCodes: z.boolean(),
});

export const SettingsPatchSchema = SettingsSchema.partial();

export type Role = z.infer<typeof RoleSchema>;
export type MessageSource = z.infer<typeof MessageSourceSchema>;
export type CompressionMode = z.infer<typeof CompressionModeSchema>;
export type AiProvider = z.infer<typeof AiProviderSchema>;
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsPatch = z.infer<typeof SettingsPatchSchema>;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  wpm: 12,
  haptics: true,
  audio: true,
  flash: true,
  compression: 'standard',
  qCodes: false,
});

/** True when `code` is a well-formed room code. */
export function isRoomCode(code: string): boolean {
  return ROOM_CODE_PATTERN.test(code);
}

/**
 * Normalize what a person typed or said into a room code: uppercase, with
 * spaces and dashes removed. Returns null when the result is not a valid
 * room code (for example when it contains the excluded I, O, 0 or 1).
 */
export function normalizeRoomCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  return isRoomCode(code) ? code : null;
}

/** Map random bytes to a room code without bias (32 divides 256). */
export function roomCodeFromBytes(bytes: ArrayLike<number>): string {
  if (bytes.length < ROOM_CODE_LENGTH) {
    throw new RangeError(`need at least ${ROOM_CODE_LENGTH} random bytes`);
  }
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const byte = bytes[i] ?? 0;
    code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
  }
  return code;
}
