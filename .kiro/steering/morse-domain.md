---
inclusion: fileMatch
fileMatchPattern: ["packages/morse-core/**/*.ts", "apps/web/src/input/**/*.ts", "apps/web/src/output/**/*.ts"]
description: Morse timing, the adaptive decoder, shortcuts, and telegram compression rules. Load when touching encoding, decoding or output timing.
---

# Morse domain rules

## Timing (`packages/morse-core/src/timing.ts`)

- PARIS standard: one unit is `1200 / wpm` ms. Dot 1 unit, dash 3, gap between
  elements 1, between letters 3, between words 7.
- Farnsworth (ARRL): characters are sent at the character speed, and only the
  letter and word gaps are stretched to reach the slower effective speed.
- `navigator.vibrate` patterns alternate on and off, start with on, and contain
  only positive integers. Browsers cap length, so `vibrationChunks` splits at
  word gaps into chunks of at most 99 entries and 10 s.

## Alphabet (`alphabet.ts`)

ITU table (54 characters), prosigns AR, SK, BT, SOS, and reader shortcuts
written in text as `<YES>`, `<NO>`, `<HELP>`, `<WATER>`, `<LOVE>`, `<PAIN>`,
`<REPEAT>`. Eight or more dots in one letter is the error prosign and erases the previous
character.
Shortcut codes must never collide with an ITU letter or prosign; the alphabet
unit tests enforce this.

## Adaptive decoder (`adaptive-decoder.ts`)

- The reader is never asked to keep a fixed speed. The decoder estimates the
  unit from press and gap durations and keeps learning (`learnedUnit`).
- Long hold of at least `max(1200 ms, 7 units)` sends the message.
- Corrections are events (`correction` with reason `backspace` or
  `recalibration`), never silent rewrites, so the UI can show what changed.
- Known limit: a message made only of dots or only of dashes is ambiguous at an
  unknown speed (I at speed u equals TT at 3u). The decoder uses the learned
  speed for these; tests cover it after a PARIS calibration message.

## Compression (`compress.ts`)

- Goal: fewer Morse units, never more. Compression may not lengthen text, may
  not increase `estimatedMs`, must be idempotent, and the output must be fully
  encodable. These are fast-check properties.
- `standard` drops fillers and uses PLS, THX, U, R, CUL, TU, B4, &.
  `telegraphese` is stronger. Q-codes are optional because many readers do not
  know them.
- Text the reader typed with taps is never compressed again.

## When changing any of this

Run `pnpm exec vitest run --project morse-core`. The property tests run 250
cases each; do not lower `numRuns` to make a test pass.
