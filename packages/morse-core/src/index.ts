export {
  MORSE_TABLE,
  PROSIGNS,
  SHORTCUTS,
  ERROR_MIN_DOTS,
  SUPPORTED_CHARACTERS,
  REVERSE_TABLE,
  REVERSE_PROSIGNS,
  REVERSE_SHORTCUTS,
  isSupportedCharacter,
  isErrorCode,
  lookupCode,
} from './alphabet.js';
export type { CodeMeaning } from './alphabet.js';

export {
  ELEMENT_SYMBOLS,
  GAP_SYMBOLS,
  isElement,
  normalizeText,
  normalizeTextDetailed,
  encode,
  decode,
  toMorseString,
  symbolsFromMorse,
  codeFor,
} from './codec.js';
export type { MorseSymbol, NormalizeResult, EncodeResult, DecodeOptions, DecodeResult } from './codec.js';

export {
  MIN_WPM,
  MAX_WPM,
  DEFAULT_VIBRATION_LIMITS,
  unitMsForWpm,
  wpmForUnitMs,
  timingModel,
  symbolDuration,
  timelineFromSymbols,
  patternFromSymbols,
  patternFromText,
  durationOfSymbols,
  estimateDurationMs,
  vibrationChunks,
} from './timing.js';
export type { TimingOptions, TimingModel, TimelineEntry, VibrationLimits, VibrationChunk } from './timing.js';

export { AdaptiveDecoder, decodeTaps } from './adaptive-decoder.js';
export type { AdaptiveDecoderOptions, DecoderEvent, Tap } from './adaptive-decoder.js';

export { WORD_LIST, QUICK_PHRASES } from './wordlist.js';
export { createPredictor, predictWords, predictPhrases, normalizePrefix, currentWordPrefix } from './predict.js';
export type { Predictor, PredictOptions, PredictorOptions } from './predict.js';

export {
  compress,
  FILLER_RULES,
  ABBREVIATION_RULES,
  Q_CODE_RULES,
  TELEGRAPHESE_RULES,
} from './compress.js';
export type { CompressionMode, CompressOptions, CompressResult, CompressionRule } from './compress.js';
