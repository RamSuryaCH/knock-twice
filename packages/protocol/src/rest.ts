import { z } from 'zod';
import {
  AiProviderSchema,
  ErrorCodeSchema,
  MAX_TEXT_LENGTH,
  MessageTextSchema,
  MorseStringSchema,
  RoomCodeSchema,
  TimestampSchema,
  WpmSchema,
} from './common.js';

/**
 * REST API. Successful responses are wrapped as `{ "data": ... }` and errors
 * as `{ "errors": [ { code, message, field? } ] }`, per the workspace API
 * conventions.
 */

/** POST /api/compress: shorten text for Morse delivery. */
export const CompressRequestSchema = z.strictObject({
  text: MessageTextSchema,
  mode: z.enum(['standard', 'telegraphese']).optional(),
  qCodes: z.boolean().optional(),
  wpm: WpmSchema.optional(),
});

export const CompressResponseSchema = z.strictObject({
  text: z.string().max(MAX_TEXT_LENGTH),
  original: z.string().max(MAX_TEXT_LENGTH),
  morse: MorseStringSchema,
  savedChars: z.number().int().min(0),
  estimatedMs: z.number().int().min(0),
  originalEstimatedMs: z.number().int().min(0),
  provider: AiProviderSchema,
  applied: z.array(z.string().max(100)).max(100),
});

/** POST /api/predict: word and phrase completions for what is being keyed. */
export const PredictRequestSchema = z.strictObject({
  prefix: z.string().max(64),
  context: z.string().max(MAX_TEXT_LENGTH).optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export const PredictResponseSchema = z.strictObject({
  words: z.array(z.string().max(64)).max(20),
  phrases: z.array(z.string().max(MAX_TEXT_LENGTH)).max(20),
});

/**
 * POST /api/rooms: reserve a room before anyone connects (for QR pairing).
 * The body is empty; both participants then join over the WebSocket.
 */
export const CreateRoomResponseSchema = z.strictObject({
  code: RoomCodeSchema,
  expiresAt: TimestampSchema,
});

/** GET /api/health */
export const HealthResponseSchema = z.strictObject({
  status: z.literal('ok'),
  version: z.string().min(1).max(32),
  uptimeS: z.number().min(0),
  ai: AiProviderSchema,
  rooms: z.number().int().min(0),
  connections: z.number().int().min(0),
});

export const ApiErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: z.string().min(1).max(300),
  field: z.string().max(100).optional(),
});

export const ApiErrorBodySchema = z.strictObject({
  errors: z.array(ApiErrorSchema).min(1),
});

/** Wrap a payload schema in the `{ data }` success envelope. */
export function dataEnvelope<T extends z.ZodType>(schema: T): z.ZodObject<{ data: T }, z.core.$strict> {
  return z.strictObject({ data: schema });
}

export const CompressEnvelopeSchema = dataEnvelope(CompressResponseSchema);
export const PredictEnvelopeSchema = dataEnvelope(PredictResponseSchema);
export const HealthEnvelopeSchema = dataEnvelope(HealthResponseSchema);
export const CreateRoomEnvelopeSchema = dataEnvelope(CreateRoomResponseSchema);

export type CompressRequest = z.infer<typeof CompressRequestSchema>;
export type CompressResponse = z.infer<typeof CompressResponseSchema>;
export type PredictRequest = z.infer<typeof PredictRequestSchema>;
export type PredictResponse = z.infer<typeof PredictResponseSchema>;
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
export interface ApiSuccess<T> {
  data: T;
}
