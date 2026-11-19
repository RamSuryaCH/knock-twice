import type { IncomingMessage } from 'node:http';

/**
 * Client IP for rate limiting. Proxy headers are trusted only when
 * TRUST_PROXY is set (Render, Fly and Railway all sit behind a proxy);
 * otherwise anyone could pick their own rate-limit key.
 */

const MAX_IP_LENGTH = 64;

function firstForwarded(value: string | string[] | null | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined || raw === null) return undefined;
  const first = raw.split(',')[0]?.trim();
  return first === undefined || first === '' ? undefined : first.slice(0, MAX_IP_LENGTH);
}

export function clientIp(
  headers: { get(name: string): string | null | undefined },
  remoteAddress: string | undefined,
  trustProxy: boolean,
): string {
  if (trustProxy) {
    const fly = headers.get('fly-client-ip');
    if (fly !== null && fly !== undefined && fly !== '') return fly.slice(0, MAX_IP_LENGTH);
    const forwarded = firstForwarded(headers.get('x-forwarded-for'));
    if (forwarded !== undefined) return forwarded;
  }
  return (remoteAddress ?? 'unknown').slice(0, MAX_IP_LENGTH);
}

export function clientIpFromRequest(req: IncomingMessage, trustProxy: boolean): string {
  return clientIp(
    {
      get: (name) => {
        const v = req.headers[name];
        return Array.isArray(v) ? v.join(',') : v;
      },
    },
    req.socket.remoteAddress,
    trustProxy,
  );
}
