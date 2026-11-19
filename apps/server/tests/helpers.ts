import { loadConfig } from '../src/config.js';
import type { ServerConfig } from '../src/config.js';
import { createLogger } from '../src/logger.js';
import type { Logger } from '../src/logger.js';

/** Test config: no network AI, ephemeral port, quiet logs. */
export function testConfig(env: Record<string, string> = {}): ServerConfig {
  return loadConfig({ NODE_ENV: 'test', PORT: '0', HOST: '127.0.0.1', ...env });
}

/** A logger that records lines so tests can assert on them. */
export function memoryLogger(): { logger: Logger; lines: string[]; records: () => Array<Record<string, unknown>> } {
  const lines: string[] = [];
  const logger = createLogger('debug', (line) => lines.push(line));
  return { logger, lines, records: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>) };
}

export class ManualClock {
  constructor(public t = 1_800_000_000_000) {}
  now = (): number => this.t;
  advance(ms: number): void {
    this.t += ms;
  }
}
