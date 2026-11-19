---
name: design-haptic-pattern
description: Turn text into Morse vibration, tone and flash patterns a person can reliably feel. Use when calling navigator.vibrate, choosing WPM or Farnsworth timing, chunking long patterns, or adding a flash channel.
---

# Design a haptic Morse pattern

## Step 1: Pick the timing

- One unit is `1200 / wpm` ms (PARIS). Dot 1, dash 3, element gap 1,
  letter gap 3, word gap 7 units.
- New readers: character speed 18 to 20 WPM with Farnsworth effective speed
  8 to 12 WPM. Characters keep their shape; only gaps grow. Learning at slow
  character speed teaches people to count dots, which they must unlearn later.
- Phone motors need a few tens of ms to spin up, so very short dots blur. At
  30 WPM the dot is 40 ms; feel-test anything faster on a real device.

## Step 2: Build the pattern

- `navigator.vibrate` takes `[on, off, on, ...]`. Start with on, use positive
  integers only, and never end with an off.
- Pulse weight: to make dots feel stronger without changing rhythm, lengthen
  the on part and shorten the following off by the same amount. Total duration
  must not change, or the reader's sense of speed breaks.
- In Knock Twice: `patternFromText(text, { wpm, farnsworthWpm })` and
  `timelineFromSymbols` in `packages/morse-core/src/timing.ts`.

## Step 3: Respect browser limits

- Browsers cap pattern length and total time. Split into chunks of at most 99
  entries and 10 seconds, at word gaps, and schedule each chunk from one clock.
  `vibrationChunks` does this; a property test proves the chunks reassemble.
- iOS Safari has no vibration API. Detect it and offer tone and flash, and say
  so in the UI rather than failing silently.

## Step 4: Sync every channel to one clock

Drive vibration, the sine tone (with 5 ms gain ramps to avoid clicks), flash
and any visuals from one scheduler. Separate `setTimeout` chains drift apart
within a sentence.

## Step 5: Make flash safe

Flash is off by default and needs an acknowledged warning. Merge adjacent
flashes so no 1000 ms window has more than 3 onsets (WCAG 2.3.1). At normal
speeds this turns a letter into one longer glow, which is still readable.

## Step 6: Verify

- Property: the pattern sums to `estimateDurationMs`, alternates, is positive.
- Property: chunks respect the limits and reassemble exactly.
- Real device: feel "SOS" and "E T E T" at your chosen speed before shipping.
