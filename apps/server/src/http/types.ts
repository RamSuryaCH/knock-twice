import type { HttpBindings } from '@hono/node-server';

/** Hono environment for this server. Bindings are absent under app.request() in tests. */
export interface AppEnv {
  Bindings: Partial<HttpBindings>;
  Variables: {
    ip: string;
    requestId: string;
  };
}
