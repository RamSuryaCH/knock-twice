# Credits and licenses

Knock Twice is MIT licensed (see `LICENSE`). Everything shipped in the web app is
either written for this project or used under a permissive or font license.

## Fonts (SIL Open Font License 1.1)

Self-hosted from `apps/web/public/fonts/`, each with its license file next to it.
Originally served by Google Fonts.

| Font | Use | License file |
|------|-----|--------------|
| Fraunces (The Fraunces Project Authors) | Display headings, spirit board letters | `Fraunces-OFL.txt` |
| Archivo (The Archivo Project Authors) | Body text and controls | `Archivo-OFL.txt` |
| JetBrains Mono (The JetBrains Mono Project Authors) | Morse, telegram tape, codes | `JetBrainsMono-OFL.txt` |

## Art, sound and code written for this project

- Spirit board, planchette, telegraph key, candles, sigil, app icons and the
  social card are hand-written SVG (`apps/web/src/visuals`, `apps/web/public/icons`).
  PNG icons and `og-image.png` are rendered from that SVG by
  `apps/web/scripts/render-assets.mjs`.
- Ectoplasm particles are drawn live on a canvas. The paper grain is an SVG
  `feTurbulence` filter.
- Every sound is a sine tone synthesized with the Web Audio API. There are no
  audio samples.
- The QR code encoder (`apps/web/src/lib/qr.ts`) is written in-house. It was
  checked module by module against the MIT-licensed `qrcode` npm package for
  all eight mask patterns during development.

## Runtime libraries

| Package | License |
|---------|---------|
| react, react-dom | MIT |
| zod | MIT |
| hono, @hono/node-server | MIT |
| ws | MIT |

Development only: vite (MIT), vitest (MIT), typescript (Apache-2.0),
fast-check (MIT), axe-core (MPL-2.0, used only in the browser smoke test),
playwright (Apache-2.0).

## History

The dates in the landing page story are 24 May 1844 (Morse's "What hath God
wrought"), 31 March 1848 (the Fox sisters' rappings in Hydesville, New York,
with Margaret Fox's 1888 confession), and 14 July 2013 (India's last telegram,
sent the day before BSNL closed the service).
