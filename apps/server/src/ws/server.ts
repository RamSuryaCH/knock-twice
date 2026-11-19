import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { RawData, WebSocket } from 'ws';
import type { Logger } from '../logger.js';
import { clientIpFromRequest } from '../security/client-ip.js';
import type { ProxyTrust } from '../security/client-ip.js';
import type { RelayHub } from './handler.js';

/**
 * Binds the RelayHub to a Node HTTP server at /ws: origin check, per-IP
 * connection cap, frame decoding, and heartbeat cleanup of dead sockets.
 */

export interface WsServerOptions {
  hub: RelayHub;
  logger: Logger;
  allowedOrigins: string[];
  isProduction: boolean;
  trustProxy: ProxyTrust;
  maxConnectionsPerIp: number;
  heartbeatMs?: number;
  path?: string;
}

export interface WsServerHandle {
  close(): void;
}

/** Hard ceiling enforced by ws itself; the relay rejects anything over 4 KB politely. */
const HARD_MAX_PAYLOAD = 64 * 1024;

/**
 * Decide whether a browser Origin may open a socket. Non-browser clients
 * send no Origin and are allowed (cross-site WebSocket hijacking needs a
 * browser). In production an origin must be same-host or listed.
 */
export function isOriginAllowed(
  origin: string | undefined,
  host: string | undefined,
  allowedOrigins: readonly string[],
  isProduction: boolean,
): boolean {
  if (origin === undefined || origin === '') return true;
  if (allowedOrigins.includes(origin)) return true;
  if (!isProduction && allowedOrigins.length === 0) return true;
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}

function reject(socket: Duplex, status: number, text: string): void {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
}

function toText(data: RawData): string {
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.from(data).toString('utf8');
}

export function attachWebSocket(server: Server, options: WsServerOptions): WsServerHandle {
  const path = options.path ?? '/ws';
  const wss = new WebSocketServer({ noServer: true, maxPayload: HARD_MAX_PAYLOAD, perMessageDeflate: false });
  const perIp = new Map<string, number>();
  const alive = new WeakMap<WebSocket, boolean>();

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname: string;
    try {
      pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    } catch {
      return reject(socket, 400, 'Bad Request');
    }
    if (pathname !== path) return reject(socket, 404, 'Not Found');

    const origin = req.headers.origin;
    if (!isOriginAllowed(origin, req.headers.host, options.allowedOrigins, options.isProduction)) {
      options.logger.warn('ws origin rejected', { origin: origin?.slice(0, 100) });
      return reject(socket, 403, 'Forbidden');
    }

    const ip = clientIpFromRequest(req, options.trustProxy);
    const count = perIp.get(ip) ?? 0;
    if (count >= options.maxConnectionsPerIp) {
      options.logger.warn('ws per-ip connection cap reached', { limit: options.maxConnectionsPerIp });
      return reject(socket, 429, 'Too Many Requests');
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
      alive.set(ws, true);
      const session = options.hub.attach({
        ip,
        send: (data) => {
          if (ws.readyState === ws.OPEN) ws.send(data);
        },
        close: (code, reason) => ws.close(code, reason),
      });
      ws.on('pong', () => alive.set(ws, true));
      ws.on('message', (data: RawData, isBinary: boolean) => {
        void session.receive(isBinary ? '' : toText(data), isBinary);
      });
      ws.on('error', (err) => options.logger.debug('ws socket error', { error: err }));
      ws.on('close', () => {
        const left = (perIp.get(ip) ?? 1) - 1;
        if (left <= 0) perIp.delete(ip);
        else perIp.set(ip, left);
        void session.closed();
      });
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (alive.get(ws) === false) {
        ws.terminate();
        continue;
      }
      alive.set(ws, false);
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }
  }, options.heartbeatMs ?? 30_000);
  heartbeat.unref();

  return {
    close: () => {
      clearInterval(heartbeat);
      options.hub.closeAll(1001, 'server shutting down');
      wss.close();
    },
  };
}
