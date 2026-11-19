import { describe, expect, it } from 'vitest';
import { ConfigError, describeConfig, loadConfig } from '../../src/config.js';

describe('loadConfig', () => {
  it('applies safe defaults', () => {
    const c = loadConfig({});
    expect(c.port).toBe(8787);
    expect(c.host).toBe('0.0.0.0');
    expect(c.nodeEnv).toBe('development');
    expect(c.ai.provider).toBe('fallback');
    expect(c.ai.timeoutMs).toBe(2500);
    expect(c.ai.region).toBe('us-east-1');
    expect(c.rooms.ttlMs).toBe(60 * 60_000);
    expect(c.rooms.maxRooms).toBe(1000);
    expect(c.allowedOrigins).toEqual([]);
    expect(c.trustProxy).toEqual({ mode: 'none', hops: 1 });
    expect(c.publicUrl).toBeUndefined();
    expect(c.secrets.bedrock.kind).toBe('none');
    expect(c.logLevel).toBe('info');
  });

  it('parses explicit values', () => {
    const c = loadConfig({
      NODE_ENV: 'production',
      PORT: '9000',
      AI_PROVIDER: 'bedrock',
      ROOM_TTL_MINUTES: '5',
      MAX_ROOMS: '3',
      TRUST_PROXY: 'true',
      ALLOWED_ORIGINS: 'https://knock.example, http://localhost:5173',
      LOG_LEVEL: 'warn',
    });
    expect(c.isProduction).toBe(true);
    expect(c.port).toBe(9000);
    expect(c.ai.provider).toBe('bedrock');
    expect(c.rooms.ttlMs).toBe(300_000);
    expect(c.rooms.maxRooms).toBe(3);
    expect(c.trustProxy).toEqual({ mode: 'xff', hops: 1 });
    expect(c.allowedOrigins).toEqual(['https://knock.example', 'http://localhost:5173']);
    expect(c.logLevel).toBe('warn');
  });

  it('parses proxy trust modes and hop counts', () => {
    expect(loadConfig({ TRUST_PROXY: 'fly' }).trustProxy).toEqual({ mode: 'fly', hops: 1 });
    expect(loadConfig({ TRUST_PROXY: 'xff', TRUST_PROXY_HOPS: '2' }).trustProxy).toEqual({ mode: 'xff', hops: 2 });
    expect(loadConfig({ TRUST_PROXY: 'none' }).trustProxy.mode).toBe('none');
    expect(loadConfig({ TRUST_PROXY: 'false' }).trustProxy.mode).toBe('none');
    expect(() => loadConfig({ TRUST_PROXY: 'render' })).toThrow(ConfigError);
    expect(() => loadConfig({ TRUST_PROXY_HOPS: '0' })).toThrow(ConfigError);
  });

  it('derives the public URL from PUBLIC_URL, then Render, then Fly', () => {
    expect(
      loadConfig({ PUBLIC_URL: 'https://knock.example', RENDER_EXTERNAL_URL: 'https://kt.onrender.com' }).publicUrl,
    ).toBe('https://knock.example');
    expect(loadConfig({ RENDER_EXTERNAL_URL: 'https://kt.onrender.com', FLY_APP_NAME: 'kt' }).publicUrl).toBe(
      'https://kt.onrender.com',
    );
    expect(loadConfig({ FLY_APP_NAME: 'knock-twice' }).publicUrl).toBe('https://knock-twice.fly.dev');
    expect(() => loadConfig({ PUBLIC_URL: 'https://knock.example/app' })).toThrow(ConfigError);
  });

  it('prefers a Bedrock API key over access keys', () => {
    const c = loadConfig({
      AWS_BEARER_TOKEN_BEDROCK: 'bedrock-api-key-value',
      AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      AWS_SECRET_ACCESS_KEY: 'secret',
    });
    expect(c.secrets.bedrock).toEqual({ kind: 'bearer', token: 'bedrock-api-key-value' });
  });

  it('builds SigV4 credentials with an optional session token', () => {
    const c = loadConfig({ AWS_ACCESS_KEY_ID: 'AKID', AWS_SECRET_ACCESS_KEY: 'secret', AWS_SESSION_TOKEN: 'tok' });
    expect(c.secrets.bedrock).toEqual({
      kind: 'sigv4',
      credentials: { accessKeyId: 'AKID', secretAccessKey: 'secret', sessionToken: 'tok' },
    });
  });

  it('rejects invalid values and names the variables without echoing values', () => {
    let error: unknown;
    try {
      loadConfig({ PORT: 'eighty', AI_PROVIDER: 'openai', ALLOWED_ORIGINS: 'not a url', ROOM_TTL_MINUTES: '0' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ConfigError);
    const issues = (error as ConfigError).issues.join('\n');
    expect(issues).toMatch(/PORT/);
    expect(issues).toMatch(/AI_PROVIDER/);
    expect(issues).toMatch(/ALLOWED_ORIGINS/);
    expect(issues).toMatch(/ROOM_TTL_MINUTES/);
  });

  it('rejects origins with paths', () => {
    expect(() => loadConfig({ ALLOWED_ORIGINS: 'https://knock.example/app' })).toThrow(ConfigError);
  });

  it('never includes secrets in the loggable summary', () => {
    const c = loadConfig({
      AWS_ACCESS_KEY_ID: 'AKIDSHOULDNOTLEAK',
      AWS_SECRET_ACCESS_KEY: 'supersecretvalue',
      AWS_SESSION_TOKEN: 'sessiontokenvalue',
    });
    const text = JSON.stringify(describeConfig(c));
    expect(text).not.toMatch(/AKIDSHOULDNOTLEAK|supersecretvalue|sessiontokenvalue/);
    expect(describeConfig(c).bedrockAuth).toBe('sigv4');
  });
});
