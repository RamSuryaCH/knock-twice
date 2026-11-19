import { describe, expect, it } from 'vitest';
import { createLogger, maskCode, redact } from '../../src/logger.js';
import { KeyedRateLimiter, TokenBucket } from '../../src/security/rate-limit.js';
import { ManualClock } from '../helpers.js';

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then refuses with a retry hint', () => {
    const clock = new ManualClock();
    const b = new TokenBucket({ capacity: 3, refillPerSecond: 1 }, clock.now);
    expect(b.take().ok).toBe(true);
    expect(b.take().ok).toBe(true);
    expect(b.take()).toEqual({ ok: true, remaining: 0, retryAfterMs: 0 });
    const denied = b.take();
    expect(denied.ok).toBe(false);
    expect(denied.retryAfterMs).toBe(1000);
  });

  it('refills continuously and never above capacity', () => {
    const clock = new ManualClock();
    const b = new TokenBucket({ capacity: 2, refillPerSecond: 10 }, clock.now);
    b.take();
    b.take();
    expect(b.take().ok).toBe(false);
    clock.advance(100);
    expect(b.take().ok).toBe(true);
    clock.advance(60_000);
    expect(b.isFull()).toBe(true);
    expect(b.take().remaining).toBe(1);
  });

  it('rejects nonsense options', () => {
    expect(() => new TokenBucket({ capacity: 0, refillPerSecond: 1 })).toThrow(RangeError);
    expect(() => new TokenBucket({ capacity: 1, refillPerSecond: 0 })).toThrow(RangeError);
  });
});

describe('KeyedRateLimiter', () => {
  it('keeps independent buckets per key', () => {
    const clock = new ManualClock();
    const l = new KeyedRateLimiter({ capacity: 1, refillPerSecond: 1 }, clock.now);
    expect(l.take('a').ok).toBe(true);
    expect(l.take('a').ok).toBe(false);
    expect(l.take('b').ok).toBe(true);
  });

  it('bounds memory by evicting the oldest key and sweeping full buckets', () => {
    const clock = new ManualClock();
    const l = new KeyedRateLimiter({ capacity: 1, refillPerSecond: 1, maxKeys: 2 }, clock.now);
    l.take('a');
    l.take('b');
    l.take('c');
    expect(l.size).toBe(2);
    clock.advance(5000);
    expect(l.sweep()).toBe(2);
    expect(l.size).toBe(0);
  });
});

describe('logger', () => {
  it('writes one JSON object per line with level filtering', () => {
    const lines: string[] = [];
    const log = createLogger('info', (l) => lines.push(l), { service: 'test' });
    log.debug('hidden');
    log.info('shown', { n: 1 });
    log.child({ component: 'ws' }).warn('child');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(first).toMatchObject({ level: 'info', msg: 'shown', service: 'test', n: 1 });
    expect(JSON.parse(lines[1] ?? '{}')).toMatchObject({ component: 'ws', level: 'warn' });
  });

  it('redacts conversation text and credentials at any depth', () => {
    const out = JSON.stringify(
      redact({ text: 'I love you', nested: { authorization: 'Bearer abc', list: [{ resumeToken: 'x' }] }, ok: 1 }),
    );
    expect(out).not.toMatch(/I love you|Bearer abc|"x"/);
    expect(out).toMatch(/"ok":1/);
  });

  it('masks room codes', () => {
    expect(maskCode('K7WX2B')).toBe('K7****');
  });

  it('silent level writes nothing', () => {
    const lines: string[] = [];
    createLogger('silent', (l) => lines.push(l)).error('nope');
    expect(lines).toEqual([]);
  });
});
