import {
  encode,
  lookupCode,
  timelineFromSymbols,
  type MorseSymbol,
  type TimelineEntry,
  type TimingOptions,
} from '@knock-twice/morse-core';

/** One printed character of a message, with its place in the timeline. */
export interface PlannedChar {
  /** Display label: a letter, a digit, or a shortcut/prosign name. */
  label: string;
  code: string;
  startMs: number;
  /** Index into `timeline` of the first element of this character. */
  firstEntry: number;
  /** A word starts here (not the first word). */
  newWord: boolean;
}

export interface PlaybackPlan {
  text: string;
  normalized: string;
  morse: string;
  symbols: MorseSymbol[];
  timeline: TimelineEntry[];
  chars: PlannedChar[];
  totalMs: number;
  timing: TimingOptions;
}

/** Turn text into everything the channels and visuals need to play it. */
export function planPlayback(text: string, timing: TimingOptions): PlaybackPlan {
  const encoded = encode(text);
  const timeline = timelineFromSymbols(encoded.symbols, timing);
  const chars: PlannedChar[] = [];
  let code = '';
  let current: PlannedChar | null = null;
  let pendingWord = false;

  const close = (): void => {
    if (current === null) return;
    const meaning = lookupCode(code);
    current.code = code;
    current.label =
      meaning.kind === 'char' || meaning.kind === 'prosign' || meaning.kind === 'shortcut' ? meaning.value : '?';
    chars.push(current);
    current = null;
    code = '';
  };

  timeline.forEach((entry, index) => {
    if (entry.symbol === 'dot' || entry.symbol === 'dash') {
      if (current === null) {
        current = { label: '', code: '', startMs: entry.startMs, firstEntry: index, newWord: pendingWord };
        pendingWord = false;
      }
      code += entry.symbol === 'dot' ? '.' : '-';
    } else if (entry.symbol === 'charGap' || entry.symbol === 'wordGap') {
      close();
      if (entry.symbol === 'wordGap') pendingWord = true;
    }
  });
  close();

  const last = timeline[timeline.length - 1];
  return {
    text,
    normalized: encoded.normalized,
    morse: encoded.morse,
    symbols: encoded.symbols,
    timeline,
    chars,
    totalMs: last === undefined ? 0 : last.startMs + last.ms,
    timing,
  };
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms / 100) / 10)} s`;
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}
