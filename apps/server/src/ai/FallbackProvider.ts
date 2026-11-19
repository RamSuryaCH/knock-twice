import { compress, normalizeText, predictPhrases, predictWords } from '@knock-twice/morse-core';
import type { CompressOptions, CompressOutput, PredictOutput, Provider } from './Provider.js';

/**
 * Deterministic provider built on morse-core: rule-based compression and
 * word-list prediction. No network, no cost, same answer every time. It is
 * the default, and the safety net behind Bedrock.
 */
export class FallbackProvider implements Provider {
  readonly name = 'fallback' as const;

  async compress(text: string, options: CompressOptions): Promise<CompressOutput> {
    const result = compress(text, { mode: options.mode, qCodes: options.qCodes });
    if (result.text.trim() === '') {
      // Everything was filler ("um, uh"): deliver the words rather than nothing.
      return { text: normalizeText(text), applied: [] };
    }
    return { text: result.text, applied: result.applied };
  }

  async predict(prefix: string, context: string, limit: number): Promise<PredictOutput> {
    const words = predictWords(prefix, { limit });
    const phraseStart = `${context} ${prefix}`.trim();
    const phrases = predictPhrases(phraseStart, { limit });
    return { words, phrases };
  }
}
