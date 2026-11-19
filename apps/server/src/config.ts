import { z } from 'zod';
import type { ProxyTrust, TrustProxyMode } from './security/client-ip.js';

/**
 * Server configuration, parsed once from the environment with zod.
 *
 * Secrets (AWS keys, the Bedrock API key) are kept in `secrets` and never
 * appear in `describeConfig`, which is what gets logged at startup.
 */

const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

function intFromEnv(def: number, min: number, max: number): z.ZodType<number> {
  return z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === '') return def;
      if (!/^\d+$/.test(v.trim())) {
        ctx.addIssue({ code: 'custom', message: 'must be a whole number' });
        return z.NEVER;
      }
      return Number(v.trim());
    })
    .pipe(z.number().int().min(min).max(max));
}

/**
 * Which proxy header to trust for the client IP. `true` keeps working and
 * means `xff` (rightmost X-Forwarded-For hop); `fly` trusts only Fly-Client-IP.
 */
const trustProxyFromEnv = z
  .enum(['true', 'false', '1', '0', 'yes', 'no', 'none', 'xff', 'fly', ''])
  .optional()
  .transform((v): TrustProxyMode => {
    if (v === 'fly') return 'fly';
    if (v === 'true' || v === '1' || v === 'yes' || v === 'xff') return 'xff';
    return 'none';
  });

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v.trim()));

/** Comma-separated list of exact origins like `https://knock.example`. */
const originList = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (v === undefined || v.trim() === '') return [] as string[];
    const out: string[] = [];
    for (const raw of v.split(',')) {
      const item = raw.trim();
      if (item === '') continue;
      let url: URL;
      try {
        url = new URL(item);
      } catch {
        ctx.addIssue({ code: 'custom', message: `"${item.slice(0, 80)}" is not a URL origin` });
        return z.NEVER;
      }
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin !== item.replace(/\/$/, '')) {
        ctx.addIssue({ code: 'custom', message: `"${item.slice(0, 80)}" must be an origin like https://host[:port]` });
        return z.NEVER;
      }
      out.push(url.origin);
    }
    return out;
  });

const EnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .optional()
    .transform((v) => v ?? 'development'),
  PORT: intFromEnv(8787, 0, 65535),
  HOST: optionalString.transform((v) => v ?? '0.0.0.0'),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  AI_PROVIDER: z
    .enum(['bedrock', 'fallback'])
    .optional()
    .transform((v) => v ?? 'fallback'),
  AI_TIMEOUT_MS: intFromEnv(2500, 100, 30000),
  AWS_REGION: optionalString
    .transform((v) => v ?? 'us-east-1')
    .pipe(z.string().regex(/^[a-z]{2}(-[a-z]+)+-\d$/, { message: 'must look like us-east-1' })),
  BEDROCK_MODEL_ID: optionalString
    .transform((v) => v ?? 'amazon.nova-micro-v1:0')
    .pipe(z.string().regex(/^[A-Za-z0-9._:/-]{3,200}$/, { message: 'contains unsupported characters' })),
  ALLOWED_ORIGINS: originList,
  TRUST_PROXY: trustProxyFromEnv,
  TRUST_PROXY_HOPS: intFromEnv(1, 1, 10),
  PUBLIC_URL: originList,
  RENDER_EXTERNAL_URL: originList,
  FLY_APP_NAME: optionalString.pipe(
    z
      .string()
      .regex(/^[a-z0-9-]{1,63}$/, { message: 'must be a Fly app name' })
      .optional(),
  ),
  ROOM_TTL_MINUTES: intFromEnv(60, 1, 1440),
  MAX_ROOMS: intFromEnv(1000, 1, 100000),
  MAX_CONNECTIONS_PER_IP: intFromEnv(20, 1, 1000),
  WEB_DIST_DIR: optionalString,
  AWS_BEARER_TOKEN_BEDROCK: optionalString,
  AWS_ACCESS_KEY_ID: optionalString,
  AWS_SECRET_ACCESS_KEY: optionalString,
  AWS_SESSION_TOKEN: optionalString,
});

export interface AwsKeyCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export type BedrockAuth =
  | { kind: 'bearer'; token: string }
  | { kind: 'sigv4'; credentials: AwsKeyCredentials }
  | { kind: 'none' };

export interface ServerConfig {
  nodeEnv: 'development' | 'production' | 'test';
  isProduction: boolean;
  port: number;
  host: string;
  logLevel: LogLevel;
  ai: {
    provider: 'bedrock' | 'fallback';
    timeoutMs: number;
    region: string;
    modelId: string;
  };
  allowedOrigins: string[];
  trustProxy: ProxyTrust;
  /**
   * Public origin of the deployment (for absolute link-preview URLs). From
   * PUBLIC_URL, else Render's RENDER_EXTERNAL_URL, else the Fly app name.
   */
  publicUrl: string | undefined;
  rooms: {
    ttlMs: number;
    maxRooms: number;
  };
  maxConnectionsPerIp: number;
  /** Directory of the built web app; undefined means "use the default". */
  webDistDir: string | undefined;
  /** Never log this object. */
  secrets: {
    bedrock: BedrockAuth;
  };
}

export class ConfigError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`invalid environment: ${issues.join('; ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/**
 * Parse configuration from an environment object (defaults to process.env).
 * Throws ConfigError listing every invalid variable by name, never by value.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => `${i.path.map(String).join('.')}: ${i.message}`));
  }
  const e = parsed.data;

  let bedrock: BedrockAuth = { kind: 'none' };
  if (e.AWS_BEARER_TOKEN_BEDROCK !== undefined) {
    bedrock = { kind: 'bearer', token: e.AWS_BEARER_TOKEN_BEDROCK };
  } else if (e.AWS_ACCESS_KEY_ID !== undefined && e.AWS_SECRET_ACCESS_KEY !== undefined) {
    const credentials: AwsKeyCredentials = {
      accessKeyId: e.AWS_ACCESS_KEY_ID,
      secretAccessKey: e.AWS_SECRET_ACCESS_KEY,
    };
    if (e.AWS_SESSION_TOKEN !== undefined) credentials.sessionToken = e.AWS_SESSION_TOKEN;
    bedrock = { kind: 'sigv4', credentials };
  }

  const isProduction = e.NODE_ENV === 'production';
  const defaultLevel: LogLevel = e.NODE_ENV === 'test' ? 'silent' : 'info';

  return {
    nodeEnv: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    host: e.HOST,
    logLevel: e.LOG_LEVEL ?? defaultLevel,
    ai: {
      provider: e.AI_PROVIDER,
      timeoutMs: e.AI_TIMEOUT_MS,
      region: e.AWS_REGION,
      modelId: e.BEDROCK_MODEL_ID,
    },
    allowedOrigins: e.ALLOWED_ORIGINS,
    trustProxy: { mode: e.TRUST_PROXY, hops: e.TRUST_PROXY_HOPS },
    publicUrl:
      e.PUBLIC_URL[0] ??
      e.RENDER_EXTERNAL_URL[0] ??
      (e.FLY_APP_NAME === undefined ? undefined : `https://${e.FLY_APP_NAME}.fly.dev`),
    rooms: {
      ttlMs: e.ROOM_TTL_MINUTES * 60_000,
      maxRooms: e.MAX_ROOMS,
    },
    maxConnectionsPerIp: e.MAX_CONNECTIONS_PER_IP,
    webDistDir: e.WEB_DIST_DIR,
    secrets: { bedrock },
  };
}

/** A log-safe summary of the configuration (no secrets, no key ids). */
export function describeConfig(config: ServerConfig): Record<string, unknown> {
  return {
    nodeEnv: config.nodeEnv,
    port: config.port,
    host: config.host,
    logLevel: config.logLevel,
    aiProvider: config.ai.provider,
    aiTimeoutMs: config.ai.timeoutMs,
    awsRegion: config.ai.region,
    bedrockModelId: config.ai.modelId,
    bedrockAuth: config.secrets.bedrock.kind,
    allowedOrigins: config.allowedOrigins,
    trustProxy: config.trustProxy.mode,
    trustProxyHops: config.trustProxy.hops,
    publicUrl: config.publicUrl,
    roomTtlMinutes: config.rooms.ttlMs / 60_000,
    maxRooms: config.rooms.maxRooms,
    maxConnectionsPerIp: config.maxConnectionsPerIp,
  };
}
