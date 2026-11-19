import type { ServerConfig } from '../config.js';
import type { Logger } from '../logger.js';
import { BedrockProvider } from './BedrockProvider.js';
import { FallbackProvider } from './FallbackProvider.js';
import { ResilientProvider } from './Provider.js';
import type { Provider } from './Provider.js';

/**
 * Build the AI service from configuration and log which provider is active.
 * AI_PROVIDER=bedrock without credentials degrades to the fallback with a
 * warning instead of failing to start.
 */
export function createAiService(
  config: ServerConfig,
  logger: Logger,
  overrides: { primary?: Provider | null; fetchImpl?: typeof fetch } = {},
): ResilientProvider {
  const fallback = new FallbackProvider();
  let primary: Provider | null = null;

  if (overrides.primary !== undefined) {
    primary = overrides.primary;
  } else if (config.ai.provider === 'bedrock') {
    if (config.secrets.bedrock.kind === 'none') {
      logger.warn('AI_PROVIDER=bedrock but no AWS credentials or Bedrock API key; using deterministic fallback');
    } else {
      const options = {
        region: config.ai.region,
        modelId: config.ai.modelId,
        auth: config.secrets.bedrock,
        ...(overrides.fetchImpl === undefined ? {} : { fetchImpl: overrides.fetchImpl }),
      };
      primary = new BedrockProvider(options);
    }
  }

  const service = new ResilientProvider(primary, fallback, { timeoutMs: config.ai.timeoutMs }, logger);
  logger.info('ai provider selected', {
    provider: service.active,
    requested: config.ai.provider,
    model: primary === null ? undefined : config.ai.modelId,
    auth: primary === null ? undefined : config.secrets.bedrock.kind,
  });
  return service;
}
