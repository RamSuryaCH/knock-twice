import { describe, expect, it } from 'vitest';
import {
  ApiErrorBodySchema,
  CompressEnvelopeSchema,
  HealthEnvelopeSchema,
  PredictEnvelopeSchema,
} from '@knock-twice/protocol';
import { buildApp } from '../../src/app.js';
import type { AppOverrides } from '../../src/app.js';
import { silentLogger } from '../../src/logger.js';
import { testConfig } from '../helpers.js';

function app(env: Record<string, string> = {}, overrides: AppOverrides = {}) {
  return buildApp(testConfig(env), silentLogger, { webDistDir: null, ...overrides }).app;
}

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('GET /api/health', () => {
  it('returns 200 with the envelope and security headers', async () => {
    const res = await app().request('/api/health');
    expect(res.status).toBe(200);
    const body = HealthEnvelopeSchema.parse(await res.json());
    expect(body.data).toMatchObject({ status: 'ok', ai: 'fallback', rooms: 0, connections: 0 });
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toMatch(/frame-ancestors 'none'/);
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });

  it('adds HSTS in production', async () => {
    const res = await app({ NODE_ENV: 'production' }).request('/api/health');
    expect(res.headers.get('strict-transport-security')).toMatch(/max-age=31536000/);
  });
});

describe('POST /api/compress', () => {
  it('compresses with the deterministic fallback by default', async () => {
    const res = await app().request(post('/api/compress', { text: 'Could you please come here, thank you', wpm: 15 }));
    expect(res.status).toBe(200);
    const { data } = CompressEnvelopeSchema.parse(await res.json());
    expect(data.provider).toBe('fallback');
    expect(data.text.length).toBeLessThan(data.original.length);
    expect(data.savedChars).toBe(data.original.length - data.text.length);
    expect(data.estimatedMs).toBeLessThan(data.originalEstimatedMs);
    expect(data.morse).toMatch(/^[.\- /]+$/);
  });

  it('still returns 200 via fallback when AI_PROVIDER=bedrock has no credentials', async () => {
    const res = await app({ AI_PROVIDER: 'bedrock' }).request(post('/api/compress', { text: 'please wait' }));
    expect(res.status).toBe(200);
    const { data } = CompressEnvelopeSchema.parse(await res.json());
    expect(data.provider).toBe('fallback');
  });

  it('falls back when Bedrock is configured but the call fails (expired credentials)', async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ message: 'The security token included in the request is expired' }), {
        status: 403,
      })) as unknown as typeof fetch;
    const res = await app(
      { AI_PROVIDER: 'bedrock', AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE', AWS_SECRET_ACCESS_KEY: 'x' },
      { fetchImpl },
    ).request(post('/api/compress', { text: 'please wait' }));
    expect(res.status).toBe(200);
    expect(CompressEnvelopeSchema.parse(await res.json()).data.provider).toBe('fallback');
  });

  it('reports every validation error with its field', async () => {
    const res = await app().request(post('/api/compress', { text: '', mode: 'loud', extra: 1 }));
    expect(res.status).toBe(400);
    const body = ApiErrorBodySchema.parse(await res.json());
    const fields = body.errors.map((e) => e.field);
    expect(fields).toContain('text');
    expect(fields).toContain('mode');
    expect(body.errors.every((e) => e.code === 'BAD_REQUEST')).toBe(true);
  });

  it('rejects malformed JSON, wrong content types and oversized bodies', async () => {
    const a = app();
    expect((await a.request(post('/api/compress', '{nope'))).status).toBe(400);
    expect((await a.request(post('/api/compress', '{}', { 'content-type': 'text/plain' }))).status).toBe(415);
    const big = await a.request(post('/api/compress', { text: 'x'.repeat(20_000) }));
    expect(big.status).toBe(413);
    expect(ApiErrorBodySchema.parse(await big.json()).errors[0]?.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rate limits with 429 and Retry-After', async () => {
    const a = app({}, { httpRate: { compress: { capacity: 2, refillPerSecond: 0.1 } } });
    expect((await a.request(post('/api/compress', { text: 'hi' }))).status).toBe(200);
    expect((await a.request(post('/api/compress', { text: 'hi' }))).status).toBe(200);
    const res = await a.request(post('/api/compress', { text: 'hi' }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    expect(ApiErrorBodySchema.parse(await res.json()).errors[0]?.code).toBe('RATE_LIMITED');
  });

  it('applies a global API limit but never limits health checks', async () => {
    const a = app({}, { httpRate: { global: { capacity: 1, refillPerSecond: 0.01 } } });
    expect((await a.request(post('/api/predict', { prefix: 'a' }))).status).toBe(200);
    expect((await a.request(post('/api/predict', { prefix: 'a' }))).status).toBe(429);
    for (let i = 0; i < 5; i += 1) expect((await a.request('/api/health')).status).toBe(200);
  });
});

describe('POST /api/predict', () => {
  it('returns words that start with the prefix', async () => {
    const res = await app().request(post('/api/predict', { prefix: 'he', limit: 3 }));
    expect(res.status).toBe(200);
    const { data } = PredictEnvelopeSchema.parse(await res.json());
    expect(data.words.length).toBeGreaterThan(0);
    expect(data.words.length).toBeLessThanOrEqual(3);
    for (const w of data.words) expect(w.startsWith('HE')).toBe(true);
  });
});

describe('room creation', () => {
  it('has no REST endpoint that reserves empty rooms', async () => {
    const a = app({ MAX_ROOMS: '1' });
    for (let i = 0; i < 3; i += 1) {
      const res = await a.request(new Request('http://localhost/api/rooms', { method: 'POST' }));
      expect(res.status).toBe(404);
    }
    const health = HealthEnvelopeSchema.parse(await (await a.request('/api/health')).json());
    expect(health.data.rooms).toBe(0);
  });
});

describe('client ip behind proxies', () => {
  const limitedApp = (env: Record<string, string>) =>
    app(env, { httpRate: { global: { capacity: 1, refillPerSecond: 0.001 } } });
  const call = (a: ReturnType<typeof app>, headers: Record<string, string>) =>
    a.request(post('/api/predict', { prefix: 'a' }, headers));

  it('ignores a client-chosen Fly-Client-IP unless TRUST_PROXY=fly', async () => {
    const a = limitedApp({ TRUST_PROXY: 'xff' });
    expect((await call(a, { 'x-forwarded-for': '203.0.113.9', 'fly-client-ip': '1.1.1.1' })).status).toBe(200);
    expect((await call(a, { 'x-forwarded-for': '203.0.113.9', 'fly-client-ip': '2.2.2.2' })).status).toBe(429);
  });

  it('keys on the rightmost X-Forwarded-For hop, so spoofed left entries do not reset the limit', async () => {
    const a = limitedApp({ TRUST_PROXY: 'xff' });
    expect((await call(a, { 'x-forwarded-for': '9.9.9.1, 203.0.113.9' })).status).toBe(200);
    expect((await call(a, { 'x-forwarded-for': '9.9.9.2, 203.0.113.9' })).status).toBe(429);
  });

  it('trusts Fly-Client-IP on Fly and ignores X-Forwarded-For there', async () => {
    const a = limitedApp({ TRUST_PROXY: 'fly' });
    expect((await call(a, { 'fly-client-ip': '203.0.113.9', 'x-forwarded-for': '9.9.9.1' })).status).toBe(200);
    expect((await call(a, { 'fly-client-ip': '203.0.113.9', 'x-forwarded-for': '9.9.9.2' })).status).toBe(429);
    expect((await call(a, { 'fly-client-ip': '203.0.113.10' })).status).toBe(200);
  });
});

describe('fallbacks', () => {
  it('returns a JSON 404 for unknown API routes', async () => {
    const res = await app().request('/api/nope');
    expect(res.status).toBe(404);
    expect(ApiErrorBodySchema.parse(await res.json()).errors[0]?.code).toBe('NOT_FOUND');
  });

  it('starts without a web build and says so at /', async () => {
    const res = await app().request('/');
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/web app is not built/);
    expect((await app().request('/some/route')).status).toBe(404);
  });
});
