---
name: tune-adaptive-decoder
description: Decode human Morse taps that drift in speed. Use when building or tuning a tap or key decoder, choosing thresholds between dot and dash or letter and word gaps, or writing property tests for tap timing.
---

# Tune an adaptive tap decoder

## Step 1: Measure, do not assume

People tap at their own speed and drift within a message. Estimate the unit
from the reader's own presses and gaps, and keep updating it. Knock Twice's
`AdaptiveDecoder` (`packages/morse-core/src/adaptive-decoder.ts`) exposes
`press(t)`, `release(t)`, `tick(t)`, `endMessage()` and `learnedUnit`.

## Step 2: Classify with ratios, not fixed ms

Use geometric means between the ideal lengths, measured in learned units:

- Press under sqrt(1 x 3), about 1.73 units: dot. Longer: dash.
- Gap under sqrt(1 x 3), about 1.73 units: element gap. Under sqrt(3 x 7),
  about 4.58 units: letter gap. Above: word gap.
- Geometric means split the error evenly in ratio terms, which matches how
  human timing errors scale with speed.
- Ignore presses under 8 ms (contact bounce).
- Feed the decoder on key-up only. A swipe is a gesture, never a tap.

## Step 3: Know the ambiguity

At an unknown speed, an all-dot or all-dash message is ambiguous: `I` at unit
u is identical to `TT` at 3u. Calibrate with a message that has both dots and
dashes (PARIS works), then reuse the learned unit.

## Step 4: Give the reader control

- Long hold of `max(1200 ms, 7 units)` sends. It must be longer than any dash.
- Eight or more dots in one letter erases the previous character.
- Emit corrections as events so the UI can show and announce them.
- Confirm each letter with a short haptic tick.

## Step 5: Test with generated humans

Write a fast-check property that generates text, a WPM between 5 and 30, and
plus or minus 20 percent jitter per element, turns it into tap timestamps, and
asserts the decoder returns the text. Add a second property: after one
calibration message, any following message at the same speed decodes. Use at
least 250 runs. In Knock Twice these live in
`packages/morse-core/tests/property/morse-core.property.test.ts`, with the tap
generator in `packages/morse-core/tests/helpers/taps.ts`.
