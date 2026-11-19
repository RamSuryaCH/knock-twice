import type { IncomingMessage } from 'node:http';

/**
 * Client IP for rate limiting.
 *
 * Proxy headers are client-controlled unless a proxy we trust overwrites or
 * appends them, so each deployment names exactly which header to believe:
 *
 *  - `none`: ignore proxy headers and use the socket address (local, Docker).
 *  - `fly`: read `Fly-Client-IP`, which Fly's edge proxy always overwrites.
 *    Nothing else is trusted, so a spoofed `X-Forwarded-For` is ignored.
 *  - `xff`: read `X-Forwarded-For` from the right. Each trusted proxy
 *    appends the address it saw, so with `hops` trusted proxies the client
 *    is the entry `hops` places from the end. Entries further left were
 *    written by the client and are never used. `Fly-Client-IP` is ignored,
 *    because a non-Fly proxy (Render, Railway) passes it through untouched.
 */

const MAX_IP_LENGTH = 64;

export type TrustProxyMode = 'none' | 'fly' | 'xff';

export interface ProxyTrust {
  mode: TrustProxyMode;
  /** Trusted proxies that append to X-Forwarded-For (xff mode). */
  hops: number;
}

export const NO_PROXY: ProxyTrust = { mode: 'none', hops: 1 };

function clean(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, MAX_IP_LENGTH);
}

/** The X-Forwarded-For entry written by the outermost trusted proxy. */
export function forwardedClient(value: string | null | undefined, hops: number): string | undefined {
  if (value === null || value === undefined) return undefined;
  const entries = value
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e !== '');
  if (entries.length === 0) return undefined;
  // Fewer entries than trusted hops: every entry came from a trusted proxy,
  // so the leftmost one is the client.
  const index = Math.max(0, entries.length - Math.max(1, hops));
  return clean(entries[index]);
}

export function clientIp(
  headers: { get(name: string): string | null | undefined },
  remoteAddress: string | undefined,
  trust: ProxyTrust,
): string {
  if (trust.mode === 'fly') {
    const fly = clean(headers.get('fly-client-ip'));
    if (fly !== undefined) return fly;
  } else if (trust.mode === 'xff') {
    const forwarded = forwardedClient(headers.get('x-forwarded-for'), trust.hops);
    if (forwarded !== undefined) return forwarded;
  }
  return (remoteAddress ?? 'unknown').slice(0, MAX_IP_LENGTH);
}

export function clientIpFromRequest(req: IncomingMessage, trust: ProxyTrust): string {
  return clientIp(
    {
      get: (name) => {
        const v = req.headers[name];
        // Node joins repeated X-Forwarded-For headers in arrival order.
        return Array.isArray(v) ? v.join(',') : v;
      },
    },
    req.socket.remoteAddress,
    trust,
  );
}
