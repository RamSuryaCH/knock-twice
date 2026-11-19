import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { createAiService } from './ai/createProvider.js';
import type { Provider, ResilientProvider } from './ai/Provider.js';
import type { ServerConfig } from './config.js';
import { apiError, errorResponse } from './http/errors.js';
import { registerApiRoutes } from './http/routes.js';
import { createStaticSite } from './http/static.js';
import type { StaticSite } from './http/static.js';
import type { AppEnv } from './http/types.js';
import type { Logger } from './logger.js';
import { MemoryRoomStore } from './rooms/RoomStore.js';
import type { RoomStore } from './rooms/RoomStore.js';
import { clientIp } from './security/client-ip.js';
import { securityHeaders } from './security/headers.js';
import { KeyedRateLimiter } from './security/rate-limit.js';
import { RelayHub } from './ws/handler.js';
import { attachWebSocket } from './ws/server.js';
import type { WsServerHandle } from './ws/server.js';

/** Largest accepted REST body. Messages are at most 500 characters. */
export const MAX_BODY_BYTES = 16 * 1024;

export interface AppOverrides {
  store?: RoomStore;
  /** Replace the primary AI provider (null forces the fallback). */
  primaryProvider?: Provider | null;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Directory of the built web app; null disables static serving. */
  webDistDir?: string | null;
  heartbeatMs?: number;
  sweepMs?: number;
  wsRate?: { capacity: number; refillPerSecond: number };
  /**
   * `compress` is the shared model budget: POST /api/compress and every relay
   * message that reaches the model draw from the same per-IP bucket.
   */
  httpRate?: Partial<Record<'global' | 'compress' | 'predict', { capacity: number; refillPerSecond: number }>>;
}

export interface BuiltApp {
  app: Hono<AppEnv>;
  hub: RelayHub;
  store: RoomStore;
  ai: ResilientProvider;
  site: StaticSite;
}

/** Default location of the web build relative to the bundled server (apps/server/dist). */
export function defaultWebDist(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '../../web/dist');
}

const DEFAULT_HTTP_RATES = {
  global: { capacity: 120, refillPerSecond: 4 },
  compress: { capacity: 20, refillPerSecond: 0.5 },
  predict: { capacity: 60, refillPerSecond: 5 },
};

/** Build the Hono app and the relay without listening (used by tests). */
export function buildApp(config: ServerConfig, logger: Logger, overrides: AppOverrides = {}): BuiltApp {
  const now = overrides.now ?? Date.now;
  const startedAt = now();
  const store =
    overrides.store ?? new MemoryRoomStore({ ttlMs: config.rooms.ttlMs, maxRooms: config.rooms.maxRooms });
  const ai = createAiService(config, logger, {
    ...(overrides.primaryProvider === undefined ? {} : { primary: overrides.primaryProvider }),
    ...(overrides.fetchImpl === undefined ? {} : { fetchImpl: overrides.fetchImpl }),
  });
  const rates = { ...DEFAULT_HTTP_RATES, ...overrides.httpRate };
  const limiter = (r: { capacity: number; refillPerSecond: number }): KeyedRateLimiter => new KeyedRateLimiter(r, now);
  const globalLimiter = limiter(rates.global);
  const limits = { compress: limiter(rates.compress), predict: limiter(rates.predict) };

  const hub = new RelayHub({
    store,
    ai,
    logger: logger.child({ component: 'relay' }),
    now,
    aiBudget: (ip) => limits.compress.take(ip).ok,
    ...(overrides.wsRate === undefined ? {} : { rate: overrides.wsRate }),
  });

  const webDir = overrides.webDistDir === undefined ? (config.webDistDir ?? defaultWebDist()) : overrides.webDistDir;
  const site = createStaticSite(webDir, { publicUrl: config.publicUrl });

  const app = new Hono<AppEnv>();
  const headers = securityHeaders(config.isProduction);
  const httpLog = logger.child({ component: 'http' });

  // Request id, client ip, access log, security headers.
  app.use('*', async (c, next) => {
    const started = performance.now();
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.set('ip', clientIp({ get: (n) => c.req.header(n) }, c.env?.incoming?.socket.remoteAddress, config.trustProxy));
    await next();
    for (const [k, v] of Object.entries(headers)) {
      if (!c.res.headers.has(k)) c.res.headers.set(k, v);
    }
    c.res.headers.set('X-Request-Id', requestId);
    const fields = {
      reqId: requestId,
      method: c.req.method,
      path: c.req.path.slice(0, 200),
      status: c.res.status,
      ms: Math.round((performance.now() - started) * 10) / 10,
    };
    if (c.req.path.startsWith('/api/')) httpLog.info('request', fields);
    else httpLog.debug('request', fields);
  });

  if (config.allowedOrigins.length > 0) {
    app.use(
      '/api/*',
      cors({
        origin: (origin) => (config.allowedOrigins.includes(origin) ? origin : null),
        allowMethods: ['GET', 'POST', 'OPTIONS'],
        allowHeaders: ['Content-Type'],
        maxAge: 600,
      }),
    );
  }

  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => errorResponse(c, 413, [apiError('PAYLOAD_TOO_LARGE', `body exceeds ${MAX_BODY_BYTES} bytes`)]),
    }),
  );

  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next();
    const r = globalLimiter.take(c.get('ip'));
    if (!r.ok) {
      const seconds = Math.max(1, Math.ceil(r.retryAfterMs / 1000));
      return errorResponse(c, 429, [apiError('RATE_LIMITED', `too many requests; retry in ${seconds}s`)], {
        'Retry-After': String(seconds),
      });
    }
    return next();
  });

  registerApiRoutes(app, {
    store,
    ai,
    logger: httpLog,
    connections: () => hub.connectionCount,
    startedAt,
    now,
    limits,
  });

  app.on(['GET', 'HEAD'], '*', async (c) => {
    const res = await site.serve(c.req.path, c.req.method);
    if (res !== null) return res;
    if (!site.available && c.req.path === '/') {
      return c.text('Knock Twice server is running. The web app is not built yet (run pnpm -r build).', 200);
    }
    return c.text('Not Found', 404);
  });

  app.notFound((c) => {
    if (c.req.path.startsWith('/api/')) return errorResponse(c, 404, [apiError('NOT_FOUND', 'no such route')]);
    return c.text('Not Found', 404);
  });

  app.onError((err, c) => {
    httpLog.error('unhandled error', { reqId: c.get('requestId'), error: err });
    return errorResponse(c, 500, [apiError('INTERNAL', 'unexpected server error')]);
  });

  // Keep per-IP buckets bounded over long uptimes.
  const sweepLimiters = (): void => {
    globalLimiter.sweep();
    limits.compress.sweep();
    limits.predict.sweep();
  };
  const limiterTimer = setInterval(sweepLimiters, 60_000);
  limiterTimer.unref();

  return { app, hub, store, ai, site };
}

export interface RunningServer extends BuiltApp {
  server: Server;
  address: AddressInfo;
  stop(): Promise<void>;
}

/** Build the app, attach the WebSocket relay, and listen. */
export async function startServer(
  config: ServerConfig,
  logger: Logger,
  overrides: AppOverrides = {},
): Promise<RunningServer> {
  const built = buildApp(config, logger, overrides);
  const listener = getRequestListener(built.app.fetch);
  const server = createServer((req, res) => {
    void listener(req, res);
  });
  server.headersTimeout = 20_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 65_000;

  const ws: WsServerHandle = attachWebSocket(server, {
    hub: built.hub,
    logger: logger.child({ component: 'ws' }),
    allowedOrigins: config.allowedOrigins,
    isProduction: config.isProduction,
    trustProxy: config.trustProxy,
    maxConnectionsPerIp: config.maxConnectionsPerIp,
    ...(overrides.heartbeatMs === undefined ? {} : { heartbeatMs: overrides.heartbeatMs }),
  });

  const sweeper = setInterval(() => {
    built.hub.sweep().catch((err: unknown) => logger.error('room sweep failed', { error: err }));
  }, overrides.sweepMs ?? 30_000);
  sweeper.unref();

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(config.port, config.host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });
  const address = server.address() as AddressInfo;

  if (!built.site.available) {
    logger.warn('web app build not found; serving API and WebSocket only', { webDistDir: built.site.root });
  }

  let stopping: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    stopping ??= new Promise<void>((resolveStop) => {
      clearInterval(sweeper);
      ws.close();
      server.close(() => resolveStop());
      server.closeIdleConnections();
      // Do not hang shutdown on slow keep-alive clients.
      setTimeout(() => {
        server.closeAllConnections();
        resolveStop();
      }, 5_000).unref();
    });
    return stopping;
  };

  return { ...built, server, address, stop };
}
