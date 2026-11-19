---
inclusion: fileMatch
fileMatchPattern: ["apps/web/src/styles/**/*.css", "apps/web/src/visuals/**/*.tsx", "apps/web/src/components/**/*.tsx", "apps/web/src/screens/**/*.tsx"]
description: The candlelit seance-telegraph visual language, tokens, type, and motion rules.
---

# Design system: candlelight telegraph

The look is a Victorian seance table lit by candles, with a brass telegraph key
and a spirit board. It should feel haunted and warm, never gory, and never get
in the way of the reader.

## Tokens

All colour, type, spacing, radius and motion values live in
`apps/web/src/styles/tokens.css`. Components use tokens only; no raw hex in
`app.css` or components. Two themes:

- `seance` (default, "Candlelight" in Settings): ink surfaces (`--ink-0` to
  `--ink-4`), parchment text (`--parchment`, 15.9:1), brass accent
  (`--brass`), ectoplasm (`--ecto`) for live signal, ember for warnings.
- `contrast`: maximum contrast palette for low vision.

Minimum touch target is `--tap-target: 44px`.

## Type (self-hosted, SIL OFL 1.1)

- Fraunces (144 optical size, roman and italic) for display headings and spirit
  board letters.
- Archivo variable for body and controls.
- JetBrains Mono variable for Morse, telegram tape and room codes.

## Signature pieces (`apps/web/src/visuals/`)

- `SpiritBoard.tsx`: SVG board; the planchette glides to each letter with a
  380 ms ease while Morse plays, and the lens redraws the active letter.
- `TelegraphKey.tsx`: brass key that presses with each element.
- `TelegramTape.tsx`: the decoded text printed like a paper telegram.
- `Candle.tsx`: CSS flicker. `Ectoplasm.tsx`: seeded canvas particles, DPR
  aware, paused on hidden tabs.
- `Apparatus.tsx`: composes the above on the landing page.

## Motion rules

- One clock drives sound, vibration, flash and visuals
  (`output/Scheduler.ts`), so the planchette, key and pulse stay in sync.
- Animate transform and opacity only. No layout animation in the tap path.
- Motion tokens collapse to zero under reduced motion.
- Nothing decorative moves while the reader is tapping.

## Copy voice

Short, warm, a little spooky. "Let the spirits knock" is the simulated tapper.
The 404 page is "The spirits say no". Never joke about disability.
