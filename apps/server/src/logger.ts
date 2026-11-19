import type { LogLevel } from './config.js';

/**
 * Structured JSON-lines logger. One object per line on stdout, so Render,
 * Fly and CloudWatch can index fields without a parser.
 *
 * Privacy rule: conversation text and credentials never reach a log line.
 * Any field whose name looks sensitive is replaced with "[redacted]", at any
 * depth, before serialization.
 */

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  child(fields: LogFields): Logger;
}

export type LogSink = (line: string) => void;

const LEVEL_RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

const SENSITIVE_KEY =
  /^(authorization|cookie|set-cookie|password|secret|token|resumetoken|apikey|api_key|text|original|prefix|context|body|accesskeyid|secretaccesskey|sessiontoken|x-amz-security-token)$/i;

const MAX_DEPTH = 5;

export function redact(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[truncated]';
  if (value instanceof Error) {
    return { name: value.name, message: value.message.slice(0, 500) };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 1000) return `${value.slice(0, 1000)}...`;
  return value;
}

/** Show only the first two characters of a room code in logs. */
export function maskCode(code: string): string {
  return `${code.slice(0, 2)}****`;
}

export function createLogger(
  level: LogLevel,
  sink: LogSink = (line) => process.stdout.write(`${line}\n`),
  bound: LogFields = {},
): Logger {
  const threshold = LEVEL_RANK[level];

  function write(lvl: Exclude<LogLevel, 'silent'>, msg: string, fields?: LogFields): void {
    if (LEVEL_RANK[lvl] < threshold) return;
    const record = {
      time: new Date().toISOString(),
      level: lvl,
      msg,
      ...(redact(bound) as LogFields),
      ...(fields === undefined ? {} : (redact(fields) as LogFields)),
    };
    let line: string;
    try {
      line = JSON.stringify(record);
    } catch {
      line = JSON.stringify({ time: record.time, level: lvl, msg, note: 'unserializable fields dropped' });
    }
    sink(line);
  }

  return {
    debug: (msg, fields) => write('debug', msg, fields),
    info: (msg, fields) => write('info', msg, fields),
    warn: (msg, fields) => write('warn', msg, fields),
    error: (msg, fields) => write('error', msg, fields),
    child: (fields) => createLogger(level, sink, { ...bound, ...fields }),
  };
}

/** A logger that drops everything (handy default for tests). */
export const silentLogger: Logger = createLogger('silent', () => undefined);
