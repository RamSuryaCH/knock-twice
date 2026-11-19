---
inclusion: fileMatch
fileMatchPattern: ["apps/web/src/**/*.tsx", "apps/web/src/**/*.css", "apps/web/index.html"]
description: Accessibility rules for the web app. The reader may be fully deafblind, so these are product requirements, not polish.
---

# Accessibility

Target: WCAG 2.2 AA on every route, verified by axe-core in
`apps/web/e2e/smoke.mjs` (tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa)
with zero violations. Treat a new violation as a failing build.

## The reader surface (TapPad)

- `apps/web/src/input/TapPad.tsx` is one `role="button"` surface with an
  accessible name that stays stable while the reader taps. Visual readouts are
  `aria-hidden` siblings so the name and visible label never disagree.
- It must work with pointer, touch and keyboard: Space or Enter is the key,
  ArrowRight accepts a prediction, Backspace erases. `touch-action: none` and
  pointer capture stop scrolling from stealing taps.
- A decoded letter is announced through a polite live region; the haptic tick
  confirms each symbol, so a deafblind reader gets feedback without a screen
  reader.
- Swipes never count as taps. Only key-up feeds the decoder.

## Everywhere

- One `h1` per route; focus moves to it on route change (`components/Layout.tsx`).
- Skip link first in tab order. Header nav uses `aria-current="page"`.
- Every form control in Settings has a visible `<label>`.
- Decorative art in `apps/web/src/visuals/` is `aria-hidden="true"` and never
  focusable.
- Conversation history is `role="log"` (`components/Thread.tsx`).
- Contrast: body text at least 4.5:1, large text and UI at least 3:1. Ratios
  are noted next to each colour in `apps/web/src/styles/tokens.css`. The high
  contrast theme (`data-theme="contrast"`) and `prefers-contrast: more` must
  both pass.
- Motion: respect `prefers-reduced-motion` and the in-app override
  (`lib/motion.ts`). Under reduced motion the ectoplasm canvas is hidden and
  candles stop flickering.
- Flash: off by default, needs acknowledgement, and `safeFlashIntervals` in
  `output/channels.ts` merges flashes so no 1000 ms window has more than 3 onsets.
- Touch targets at least 44 by 44 CSS pixels (`--tap-target`).
- Never convey state by colour alone.

## Testing

Structural checks run in `apps/web/tests/screens.test.tsx` (landmarks, skip
link, one h1 per route, labels, tap pad keyboard semantics, decorative art
hidden). Real-browser checks run in `apps/web/e2e/smoke.mjs`.
