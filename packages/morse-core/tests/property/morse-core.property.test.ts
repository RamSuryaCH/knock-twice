import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_CHARACTERS } from '../../src/alphabet.js';
import { decode, encode, isElement, normalizeText, symbolsFromMorse, toMorseString } from '../../src/codec.js';
import {
  durationOfSymbols,
  patternFromSymbols,
  timelineFromSymbols,
  timingModel,
  vibrationChunks,
} from '../../src/timing.js';
import { AdaptiveDecoder, decodeTaps } from '../../src/adaptive-decoder.js';
import {
  ABBREVIATION_RULES,
  FILLER_RULES,
  Q_CODE_RULES,
  TELEGRAPHESE_RULES,
  compress,
} from '../../src/compress.js';
import { createPredictor, normalizePrefix, predictWords } from '../../src/predict.js';
import { seededJitter, synthesizeTaps } from '../helpers/taps.js';

const RUNS = { numRuns: 250 };

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const charArb = fc.constantFrom(...SUPPORTED_CHARACTERS, ...LOWER.split(''), ' ', ' ', '\n', '\t');
/** Any string over the supported alphabet, including lowercase and messy whitespace. */
const alphabetText = fc.array(charArb, { minLength: 0, maxLength: 40 }).map((cs) => cs.join(''));
const nonEmptyText = alphabetText.filter((s) => normalizeText(s) !== '');
const wpmArb = fc.double({ min: 5, max: 40, noNaN: true });

describe('codec properties', () => {
  it('decode(encode(x)) equals the normalized input for any supported text', () => {
    fc.assert(
      fc.property(alphabetText, (s) => {
        const encoded = encode(s);
        expect(encoded.normalized).toBe(normalizeText(s));
        expect(encoded.dropped).toEqual([]);
        expect(decode(encoded.morse).text).toBe(normalizeText(s));
      }),
      RUNS,
    );
  });

  it('symbol streams are well formed: elements and gaps alternate, no edge gaps', () => {
    fc.assert(
      fc.property(alphabetText, (s) => {
        const { symbols, morse } = encode(s);
        if (symbols.length === 0) return;
        expect(isElement(symbols[0] ?? 'gap')).toBe(true);
        expect(isElement(symbols[symbols.length - 1] ?? 'gap')).toBe(true);
        for (let i = 1; i < symbols.length; i += 1) {
          expect(isElement(symbols[i] ?? 'gap')).not.toBe(isElement(symbols[i - 1] ?? 'gap'));
        }
        expect(toMorseString(symbols)).toBe(morse);
        expect(symbolsFromMorse(morse)).toEqual(symbols);
      }),
      RUNS,
    );
  });

  it('normalization is idempotent and never lengthens text', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), (s) => {
        const n = normalizeText(s);
        expect(normalizeText(n)).toBe(n);
        expect(n.length).toBeLessThanOrEqual(s.length);
      }),
      RUNS,
    );
  });
});

describe('timing properties', () => {
  it('vibration patterns are non-empty, positive integers, alternating, and sum to the timing model', () => {
    fc.assert(
      fc.property(nonEmptyText, wpmArb, fc.option(fc.double({ min: 3, max: 40, noNaN: true }), { nil: undefined }), (s, wpm, fwpm) => {
        const opts = fwpm === undefined ? { wpm } : { wpm, farnsworthWpm: fwpm };
        const { symbols } = encode(s);
        const model = timingModel(opts);
        const pattern = patternFromSymbols(symbols, opts);
        expect(pattern.length).toBeGreaterThan(0);
        // Starts and ends with "on", so the length is odd and entries alternate on/off.
        expect(pattern.length % 2).toBe(1);
        for (const v of pattern) {
          expect(Number.isInteger(v)).toBe(true);
          expect(v).toBeGreaterThan(0);
        }
        const expected = symbols.reduce((sum, sym) => sum + model[sym], 0);
        expect(pattern.reduce((a, b) => a + b, 0)).toBe(expected);
        expect(durationOfSymbols(symbols, opts)).toBe(expected);
        // "On" entries are exactly the elements, in order.
        const ons = pattern.filter((_, i) => i % 2 === 0);
        expect(ons).toEqual(symbols.filter(isElement).map((sym) => model[sym]));
      }),
      RUNS,
    );
  });

  it('timeline offsets are contiguous and match the pattern total', () => {
    fc.assert(
      fc.property(nonEmptyText, wpmArb, (s, wpm) => {
        const tl = timelineFromSymbols(encode(s).symbols, { wpm });
        let t = 0;
        for (const e of tl) {
          expect(e.startMs).toBe(t);
          t += e.ms;
        }
        expect(t).toBe(patternFromSymbols(encode(s).symbols, { wpm }).reduce((a, b) => a + b, 0));
      }),
      RUNS,
    );
  });

  it('vibration chunks respect limits and reassemble into the full pattern', () => {
    fc.assert(
      fc.property(nonEmptyText, wpmArb, fc.integer({ min: 1, max: 99 }), (s, wpm, maxEntries) => {
        const { symbols } = encode(s);
        const chunks = vibrationChunks(symbols, { wpm }, { maxEntries, maxEntryMs: 10_000 });
        const rebuilt: number[] = [];
        chunks.forEach((c, i) => {
          expect(c.pattern.length).toBeGreaterThan(0);
          expect(c.pattern.length).toBeLessThanOrEqual(maxEntries);
          expect(c.pattern.length % 2).toBe(1);
          rebuilt.push(...c.pattern);
          if (i < chunks.length - 1) {
            expect(c.pauseAfterMs).toBeGreaterThan(0);
            rebuilt.push(c.pauseAfterMs);
          } else {
            expect(c.pauseAfterMs).toBe(0);
          }
        });
        expect(rebuilt).toEqual(patternFromSymbols(symbols, { wpm }));
      }),
      RUNS,
    );
  });
});

describe('adaptive decoder properties', () => {
  // A message whose presses contain at least one dot and one dash. Messages
  // made only of dots (or only of dashes) are timing-ambiguous at an unknown
  // speed ("I" at 10 WPM feels exactly like "TT" at 30 WPM), so those rely on
  // the learned speed instead; see the next property.
  const mixedText = nonEmptyText.filter((s) => {
    const { symbols } = encode(s);
    return symbols.includes('dot') && symbols.includes('dash');
  });

  it('recovers the original text from tap streams at 5-30 WPM with +-20% jitter', () => {
    fc.assert(
      fc.property(
        mixedText,
        fc.double({ min: 5, max: 30, noNaN: true }),
        fc.double({ min: 0, max: 0.2, noNaN: true }),
        fc.integer(),
        fc.integer({ min: 5, max: 30 }),
        (s, wpm, jitterAmount, seed, initialWpm) => {
          const taps = synthesizeTaps(s, wpm, { jitterAmount, jitter: seededJitter(seed) });
          expect(decodeTaps(taps, { initialWpm })).toBe(normalizeText(s));
        },
      ),
      RUNS,
    );
  });

  it('estimates the unit within the jitter band', () => {
    fc.assert(
      fc.property(mixedText, fc.double({ min: 5, max: 30, noNaN: true }), fc.integer(), (s, wpm, seed) => {
        const decoder = new AdaptiveDecoder({ initialWpm: 15 });
        for (const tap of synthesizeTaps(s, wpm, { jitterAmount: 0.2, jitter: seededJitter(seed) })) {
          decoder.press(tap.down);
          decoder.release(tap.up);
        }
        const unit = 1200 / wpm;
        expect(decoder.unitMs).toBeGreaterThanOrEqual(unit * 0.8 - 1e-9);
        expect(decoder.unitMs).toBeLessThanOrEqual(unit * 1.2 + 1e-9);
      }),
      RUNS,
    );
  });

  it('after one calibrated message, decodes any following message at the same speed', () => {
    fc.assert(
      fc.property(nonEmptyText, fc.double({ min: 5, max: 30, noNaN: true }), fc.integer(), (s, wpm, seed) => {
        const decoder = new AdaptiveDecoder({ initialWpm: 15 });
        const jitter = seededJitter(seed);
        for (const tap of synthesizeTaps('PARIS', wpm, { jitterAmount: 0.05, jitter })) {
          decoder.press(tap.down);
          decoder.release(tap.up);
        }
        decoder.endMessage();
        for (const tap of synthesizeTaps(s, wpm, { jitterAmount: 0.05, jitter, startMs: 1e7 })) {
          decoder.press(tap.down);
          decoder.release(tap.up);
        }
        const end = decoder.endMessage().find((e) => e.type === 'end');
        expect(end !== undefined && end.type === 'end' ? end.text : null).toBe(normalizeText(s));
      }),
      RUNS,
    );
  });

  it('streamed letter events never disagree with the final text', () => {
    fc.assert(
      fc.property(mixedText, fc.double({ min: 5, max: 30, noNaN: true }), fc.integer(), (s, wpm, seed) => {
        const decoder = new AdaptiveDecoder({ initialWpm: 15 });
        let view = '';
        const apply = (events: ReturnType<AdaptiveDecoder['press']>): void => {
          for (const e of events) {
            if (e.type === 'letter') view += e.char;
            else if (e.type === 'word') view += ' ';
            else if (e.type === 'correction') view = e.after;
          }
        };
        for (const tap of synthesizeTaps(s, wpm, { jitterAmount: 0.2, jitter: seededJitter(seed) })) {
          apply(decoder.press(tap.down));
          apply(decoder.release(tap.up));
        }
        const events = decoder.endMessage();
        apply(events);
        const end = events.find((e) => e.type === 'end');
        expect(view.trim()).toBe(end !== undefined && end.type === 'end' ? end.text : '');
      }),
      RUNS,
    );
  });
});

describe('compression properties', () => {
  const ruleWords = [...FILLER_RULES, ...ABBREVIATION_RULES, ...Q_CODE_RULES, ...TELEGRAPHESE_RULES].flatMap(
    (r) => r.match,
  );
  const wordArb = fc.oneof(
    fc.constantFrom(...ruleWords),
    fc.constantFrom(',', '.', '?', '!', '(', ')', '3.5', 'um,', 'you?', '"the"'),
    fc.string({ maxLength: 8 }),
  );
  const sentenceArb = fc
    .array(wordArb, { maxLength: 30 })
    .chain((words) => fc.constantFrom(' ', '  ', '\n').map((sep) => words.join(sep)));
  const optionsArb = fc.record({
    mode: fc.constantFrom('standard' as const, 'telegraphese' as const),
    qCodes: fc.boolean(),
  });

  it('never increases length', () => {
    fc.assert(
      fc.property(sentenceArb, optionsArb, (s, opts) => {
        const r = compress(s, opts);
        expect(r.text.length).toBeLessThanOrEqual(s.length);
        expect(r.text.length).toBeLessThanOrEqual(r.original.length);
        expect(r.savedChars).toBeGreaterThanOrEqual(0);
        expect(r.estimatedMs).toBeLessThanOrEqual(r.originalEstimatedMs);
      }),
      RUNS,
    );
  });

  it('is idempotent', () => {
    fc.assert(
      fc.property(sentenceArb, optionsArb, (s, opts) => {
        const once = compress(s, opts).text;
        expect(compress(once, opts).text).toBe(once);
      }),
      RUNS,
    );
  });

  it('always produces Morse-encodable text', () => {
    fc.assert(
      fc.property(sentenceArb, optionsArb, (s, opts) => {
        expect(encode(compress(s, opts).text).dropped).toEqual([]);
      }),
      RUNS,
    );
  });
});

describe('prediction properties', () => {
  const prefixArb = fc
    .array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyzAEIOST'.split('')), { maxLength: 4 })
    .map((cs) => cs.join(''));

  it('every prediction starts with the given prefix, without duplicates, within the limit', () => {
    fc.assert(
      fc.property(prefixArb, fc.integer({ min: 0, max: 60 }), (prefix, limit) => {
        const p = normalizePrefix(prefix);
        const out = predictWords(prefix, { limit });
        expect(out.length).toBeLessThanOrEqual(Math.min(limit, 50));
        expect(new Set(out).size).toBe(out.length);
        for (const w of out) expect(w.startsWith(p)).toBe(true);
      }),
      RUNS,
    );
  });

  it('learning never breaks the prefix guarantee', () => {
    fc.assert(
      fc.property(fc.array(alphabetText, { maxLength: 5 }), prefixArb, (learned, prefix) => {
        const predictor = createPredictor();
        for (const t of learned) predictor.learn(t);
        const p = normalizePrefix(prefix);
        for (const w of predictor.predictWords(prefix, { limit: 10 })) expect(w.startsWith(p)).toBe(true);
      }),
      RUNS,
    );
  });
});
