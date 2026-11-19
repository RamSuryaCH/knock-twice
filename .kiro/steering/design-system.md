---
inclusion: fileMatch
fileMatchPattern: ["apps/web/src/styles/**/*.css", "apps/web/src/visuals/**/*.tsx", "apps/web/src/components/**/*.tsx", "apps/web/src/screens/**/*.tsx"]
description: The Kiroween night visual language (moonlit sky, haunted skyline, seance table), tokens, type, and motion rules.
---

# Design system: Kiroween night

The look is a Halloween night over the Hydesville house where the 1848
knocking began: a full moon, fog, bats, telegraph wire on crooked poles, a
graveyard of dead technologies, and a seance table with a spirit board and a
brass telegraph key. Haunted and warm, never gory, and never in the reader's
way.

## Tokens

All colour, type, spacing, radius and motion values live in
`apps/web/src/styles/tokens.css`. Components use tokens only; colours with
alpha use the `--*-rgb` channel tokens, for example
`rgb(var(--brass-rgb) / 0.4)`. Two themes:

- `seance` (default, "Kiroween night" in Settings): violet-black surfaces
  (`--ink-0` to `--ink-4`), bone text (`--parchment`, 16.6:1), pumpkin fire for
  actions (`--brass`, 8.6:1), spectral green for live signal (`--ecto`,
  `--verdigris`), witch violet for eyebrows and charms (`--hex`, 9.2:1).
- `contrast`: maximum contrast palette for low vision. It hides the sky,
  skyline, bats, cobwebs and lantern effect.

The spirit board, candles and telegraph key keep their real material colours
(wood, wax, brass). Minimum touch target is `--tap-target: 44px`.

## Type (self-hosted, SIL OFL 1.1)

- Grenze Gotisch (variable) for `.display`, `.h1`, `.h2` and the wordmark.
- Fraunces italic for the accent words inside those headings, and Fraunces
  roman for `.h3`, `.h4` and spirit board letters.
- Archivo variable for body and controls.
- JetBrains Mono variable for Morse, telegram tape, eyebrows and room codes.

Blackletter is for headings only, never for body text or small labels.

## Signature pieces (`apps/web/src/visuals/`)

- `NightSky.tsx`: one WebGL fragment shader for stars, moon, clouds and fog.
  Modes: `moon` (landing), `night` (other pages), `still` (any screen with a
  tap pad: draws one frame and stops). Half resolution, 30 fps cap, paused on
  hidden tabs, CSS gradient fallback.
- `HauntedSkyline.tsx`: house, poles, wire, crows, trees, graves and nested
  `Pumpkin` lanterns. Its `keyed` prop comes from `lib/haunt.ts`, which the
  landing `Apparatus` publishes, so the window, wire and pumpkins key Morse on
  the scheduler clock.
- `SpiritBoard.tsx`, `TelegraphKey.tsx`, `TelegramTape.tsx`, `Candle.tsx`,
  `Ectoplasm.tsx`, `Apparatus.tsx`: the seance table.
- `Bats.tsx`, `LanternWall.tsx`, `TarotEmblem.tsx`, `Pumpkin.tsx`.

## Motion rules

- One clock drives sound, vibration, flash and visuals
  (`output/Scheduler.ts`), so the planchette, key, window and pulse stay in sync.
- Animate transform and opacity only. No layout animation in the tap path.
- Keyed scenery changes brightness gently. It never flashes and never crosses
  the 3 per second flash limit, which is reserved for the opt-in flash channel.
- Motion tokens collapse to zero under reduced motion; bats are removed and
  the sky draws one still frame.
- Nothing decorative moves while the reader is tapping.

## Copy voice

Short, warm, a little spooky. "Let the spirits answer for me" is the simulated
tapper. The 404 page is "The spirits say no". Never joke about disability.
