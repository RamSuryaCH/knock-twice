import { startServer } from './app.js';
import { ConfigError, describeConfig, loadConfig } from './config.js';
import { createLogger } from './logger.js';
import { SERVER_VERSION } from './version.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    const issues = err instanceof ConfigError ? err.issues : [String(err)];
    process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'invalid configuration', issues })}\n`);
    process.exit(1);
  }

  const logger = createLogger(config.logLevel, undefined, { service: 'knock-twice', version: SERVER_VERSION });
  logger.info('starting', describeConfig(config));

  const running = await startServer(config, logger);
  logger.info('listening', { host: config.host, port: running.address.port });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutting down', { signal });
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    running
      .stop()
      .then(() => {
        logger.info('stopped');
        process.exit(0);
      })
      .catch(() => process.exit(1));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => logger.error('unhandled rejection', { error: reason }));
}

main().catch((err: unknown) => {
  process.stderr.write(
    `${JSON.stringify({ level: 'error', msg: 'failed to start', error: err instanceof Error ? err.message : String(err) })}\n`,
  );
  process.exit(1);
});
