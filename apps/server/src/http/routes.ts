import type { Context, Hono } from 'hono';
import type { z } from 'zod';
import { encode, estimateDurationMs, normalizeText } from '@knock-twice/morse-core';
import {
  CompressRequestSchema,
  CompressResponseSchema,
  DEFAULT_SETTINGS,
  MAX_MORSE_LENGTH,
  MAX_TEXT_LENGTH,
  PredictRequestSchema,
  PredictResponseSchema,
} from '@knock-twice/protocol';
import type { CompressResponse, CreateRoomResponse, HealthResponse, PredictResponse } from '@knock-twice/protocol';
import type { ResilientProvider } from '../ai/Provider.js';
import type { Logger } from '../logger.js';
import type { RoomStore } from '../rooms/RoomStore.js';
import type { KeyedRateLimiter } from '../security/rate-limit.js';
import { SERVER_VERSION } from '../version.js';
import { apiError, errorResponse, validationErrors } from './errors.js';
import type { AppEnv } from './types.js';

export interface RouteDeps {
  store: RoomStore;
  ai: ResilientProvider;
  logger: Logger;
  connections: () => number;
  startedAt: number;
  now: () => number;
  limits: {
    compress: KeyedRateLimiter;
    predict: KeyedRateLimiter;
    rooms: KeyedRateLimiter;
  };
}

type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

async function readJson<T>(c: Context<AppEnv>, schema: z.ZodType<T>, allowEmpty = false): Promise<Parsed<T>> {
  const type = c.req.header('content-type') ?? '';
  const raw = await c.req.text();
  if (allowEmpty && raw.trim() === '') {
    const empty = schema.safeParse({});
    if (empty.success) return { ok: true, data: empty.data };
  }
  if (!/^application\/json\b/i.test(type)) {
    return {
      ok: false,
      response: errorResponse(c, 415, [apiError('BAD_REQUEST', 'content-type must be application/json')]),
    };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, response: errorResponse(c, 400, [apiError('BAD_REQUEST', 'body is not valid JSON')]) };
  }
  const result = schema.safeParse(value);
  if (!result.success) return { ok: false, response: errorResponse(c, 400, validationErrors(result.error)) };
  return { ok: true, data: result.data };
}

function limited(c: Context<AppEnv>, limiter: KeyedRateLimiter): Response | null {
  const r = limiter.take(c.get('ip'));
  c.header('RateLimit-Limit', String(limiter.limit));
  c.header('RateLimit-Remaining', String(r.remaining));
  if (r.ok) return null;
  const seconds = Math.max(1, Math.ceil(r.retryAfterMs / 1000));
  return errorResponse(c, 429, [apiError('RATE_LIMITED', `too many requests; retry in ${seconds}s`)], {
    'Retry-After': String(seconds),
  });
}

export function registerApiRoutes(app: Hono<AppEnv>, deps: RouteDeps): void {
  app.get('/api/health', async (c) => {
    const stats = await deps.store.stats();
    const data: HealthResponse = {
      status: 'ok',
      version: SERVER_VERSION,
      uptimeS: Math.round((deps.now() - deps.startedAt) / 100) / 10,
      ai: deps.ai.active,
      rooms: stats.rooms,
      connections: deps.connections(),
    };
    c.header('Cache-Control', 'no-store');
    return c.json({ data });
  });

  app.post('/api/compress', async (c) => {
    const blocked = limited(c, deps.limits.compress);
    if (blocked !== null) return blocked;
    const parsed = await readJson(c, CompressRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { text: input, mode = 'standard', qCodes = false, wpm = DEFAULT_SETTINGS.wpm } = parsed.data;

    const { value, provider } = await deps.ai.compress(input, { mode, qCodes });
    const original = normalizeText(input).slice(0, MAX_TEXT_LENGTH);
    const text = value.text.slice(0, MAX_TEXT_LENGTH);
    const data: CompressResponse = {
      text,
      original,
      morse: encode(text).morse.slice(0, MAX_MORSE_LENGTH).trim(),
      savedChars: Math.max(0, original.length - text.length),
      estimatedMs: estimateDurationMs(text, { wpm }),
      originalEstimatedMs: estimateDurationMs(original, { wpm }),
      provider,
      applied: value.applied.slice(0, 100),
    };
    const checked = CompressResponseSchema.safeParse(data);
    if (!checked.success) {
      deps.logger.error('compress produced an invalid response', { provider });
      return errorResponse(c, 500, [apiError('INTERNAL', 'could not compress that text')]);
    }
    return c.json({ data: checked.data });
  });

  app.post('/api/predict', async (c) => {
    const blocked = limited(c, deps.limits.predict);
    if (blocked !== null) return blocked;
    const parsed = await readJson(c, PredictRequestSchema);
    if (!parsed.ok) return parsed.response;
    const { prefix, context = '', limit = 5 } = parsed.data;
    const { value } = await deps.ai.predict(prefix, context, limit);
    const data: PredictResponse = { words: value.words.slice(0, limit), phrases: value.phrases.slice(0, limit) };
    const checked = PredictResponseSchema.safeParse(data);
    if (!checked.success) return errorResponse(c, 500, [apiError('INTERNAL', 'could not predict')]);
    return c.json({ data: checked.data });
  });

  app.post('/api/rooms', async (c) => {
    const blocked = limited(c, deps.limits.rooms);
    if (blocked !== null) return blocked;
    const room = await deps.store.create(deps.now());
    if (room === null) {
      return errorResponse(c, 503, [apiError('UNAVAILABLE', 'the server is at room capacity; try again shortly')], {
        'Retry-After': '30',
      });
    }
    const data: CreateRoomResponse = { code: room.code, expiresAt: room.expiresAt };
    c.header('Cache-Control', 'no-store');
    return c.json({ data }, 201);
  });

  app.all('/api/*', (c) => errorResponse(c, 404, [apiError('NOT_FOUND', `no route for ${c.req.method} ${c.req.path}`)]));
}
