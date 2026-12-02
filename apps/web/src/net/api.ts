import { compress, predictWords } from '@knock-twice/morse-core';
import { configuredRelayOrigin, relayOrigin } from './RoomClient';
import { CompressEnvelopeSchema, HealthEnvelopeSchema, type CompressResponse, type HealthResponse } from '@knock-twice/protocol';

export interface CompressOutcome {
  text: string;
  original: string;
  savedChars: number;
  estimatedMs: number;
  originalEstimatedMs: number;
  /** Where the result came from: the relay's AI provider, or this device. */
  provider: CompressResponse['provider'] | 'device';
}

function apiUrl(path: string): string {
  return typeof window === 'undefined' ? path : `${relayOrigin(window.location, configuredRelayOrigin())}${path}`;
}

async function postJson(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(apiUrl(path), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

/** Compress for Morse via the relay (AI when configured); falls back to the on-device engine. */
export async function compressForMorse(
  text: string,
  options: { mode: 'standard' | 'telegraphese'; qCodes: boolean; wpm: number },
): Promise<CompressOutcome> {
  const local = (): CompressOutcome => {
    const r = compress(text, { mode: options.mode, qCodes: options.qCodes, timing: { wpm: options.wpm } });
    return { ...r, provider: 'device' };
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return local();
  try {
    const raw = await postJson('/api/compress', { text, mode: options.mode, qCodes: options.qCodes, wpm: options.wpm }, 3500);
    const parsed = CompressEnvelopeSchema.safeParse(raw);
    if (!parsed.success) return local();
    const d = parsed.data.data;
    return {
      text: d.text,
      original: d.original,
      savedChars: d.savedChars,
      estimatedMs: d.estimatedMs,
      originalEstimatedMs: d.originalEstimatedMs,
      provider: d.provider,
    };
  } catch {
    return local();
  }
}

export async function fetchHealth(): Promise<HealthResponse | null> {
  try {
    const res = await fetch(apiUrl('/api/health'), { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = HealthEnvelopeSchema.safeParse(await res.json());
    return parsed.success ? parsed.data.data : null;
  } catch {
    return null;
  }
}

export { predictWords };
