/**
 * Token-bucket rate limiting, used for HTTP routes (keyed by client IP) and
 * for every WebSocket connection (one bucket per socket).
 *
 * A bucket holds up to `capacity` tokens and refills continuously at
 * `refillPerSecond`. Each request takes one token; when the bucket is empty
 * the caller learns how long to wait before the next token arrives.
 */

export type Clock = () => number;

export interface BucketOptions {
  capacity: number;
  refillPerSecond: number;
}

export interface TakeResult {
  ok: boolean;
  /** Tokens left after this call (floored). */
  remaining: number;
  /** When `ok` is false: milliseconds until one token is available. */
  retryAfterMs: number;
}

export class TokenBucket {
  private tokens: number;
  private last: number;
  readonly capacity: number;
  readonly refillPerSecond: number;

  constructor(
    options: BucketOptions,
    private readonly now: Clock = Date.now,
  ) {
    if (!(options.capacity >= 1) || !(options.refillPerSecond > 0)) {
      throw new RangeError('capacity must be >= 1 and refillPerSecond > 0');
    }
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
    this.tokens = options.capacity;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    const elapsed = Math.max(0, t - this.last);
    this.last = t;
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.refillPerSecond);
  }

  take(cost = 1): TakeResult {
    this.refill();
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return { ok: true, remaining: Math.floor(this.tokens), retryAfterMs: 0 };
    }
    const missing = cost - this.tokens;
    return { ok: false, remaining: 0, retryAfterMs: Math.ceil((missing / this.refillPerSecond) * 1000) };
  }

  /** True when the bucket has refilled completely (safe to forget). */
  isFull(): boolean {
    this.refill();
    return this.tokens >= this.capacity;
  }
}

export interface KeyedLimiterOptions extends BucketOptions {
  /** Upper bound on tracked keys; the oldest key is evicted beyond it. */
  maxKeys?: number;
}

/**
 * One bucket per key (for example per client IP), with bounded memory:
 * at most `maxKeys` buckets, oldest-inserted evicted first, and full buckets
 * removed by `sweep()`.
 */
export class KeyedRateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();
  private readonly maxKeys: number;

  constructor(
    private readonly options: KeyedLimiterOptions,
    private readonly now: Clock = Date.now,
  ) {
    this.maxKeys = options.maxKeys ?? 10_000;
  }

  take(key: string, cost = 1): TakeResult {
    let bucket = this.buckets.get(key);
    if (bucket === undefined) {
      if (this.buckets.size >= this.maxKeys) {
        const oldest = this.buckets.keys().next();
        if (oldest.done !== true) this.buckets.delete(oldest.value);
      }
      bucket = new TokenBucket(this.options, this.now);
      this.buckets.set(key, bucket);
    }
    return bucket.take(cost);
  }

  /** Forget keys whose buckets have refilled. Returns how many were dropped. */
  sweep(): number {
    let dropped = 0;
    for (const [key, bucket] of this.buckets) {
      if (bucket.isFull()) {
        this.buckets.delete(key);
        dropped += 1;
      }
    }
    return dropped;
  }

  get size(): number {
    return this.buckets.size;
  }

  get limit(): number {
    return this.options.capacity;
  }
}
