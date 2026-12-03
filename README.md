# Knock Twice

**Knock twice if you can hear me.** A two-way conversation bridge for deafblind
people, built from a dead technology: the telegraph.

Speech goes in. Morse comes out as vibration. Taps come back as a voice.

- Demo video (2:58): [watch it on GitHub](https://github.com/RamSuryaCH/knock-twice/blob/main/docs/demo/knock-twice-demo.mp4)
  or download the full quality file from the
  [release](https://github.com/RamSuryaCH/knock-twice/releases/tag/demo-video).
  A YouTube link is `[YOUTUBE_URL]` (placeholder until uploaded).
- Live app: [https://d1y693lh5lbejs.cloudfront.net](https://d1y693lh5lbejs.cloudfront.net) on AWS (EC2 behind CloudFront, HTTPS and WebSockets). Two phones
  pair by room code or QR on this address. How it is deployed: [docs/deploy.md](docs/deploy.md).
- Deploy your own copy in one click:
  [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/RamSuryaCH/knock-twice)
- Built for Kiroween 2026, category **Resurrection**, by Ram Surya Chelluboyina
  ([@RamSuryaCH](https://github.com/RamSuryaCH)), a solo student entrant from India.

![Landing page: a full moon over a haunted house on a hill, with the title Knock twice if you can hear me](docs/screenshots/01-landing.png)

## Demo video

[![Knock Twice demo video, 2 minutes 58 seconds: the telegraph raised from the dead for deafblind people. Click to play.](docs/demo/poster.jpg)](https://github.com/RamSuryaCH/knock-twice/blob/main/docs/demo/knock-twice-demo.mp4)

Two real devices paired by room code, a message felt as Morse, a reply tapped back and spoken
aloud, a dropped connection with honest receipts, and how Kiro built it: the property test
that changed the spec, the reviewer agent that found a privacy bug, 387 tests. Captions are
burned in. Music: Sascha Ende, ende.app (CC BY 4.0).

## Why

Deafblind people talk through touch: tactile sign, letters printed on the palm,
and for some, Morse code tapped onto the hand. Each of these only works when
the other person is in the room and knows the code. Phones can vibrate, listen
and speak, yet almost nothing uses them to carry touch-based conversation.

India sent its last telegram on 14 July 2013 after 163 years. Knock Twice brings
the telegraph back for the people who never stopped needing it, and dresses it
as a Kiroween night: a full moon over the Hydesville house where the knocking
began, a graveyard of dead technologies, a spirit board and a telegraph key,
because the seance was always a story about knocking to be heard. In 1848 the Fox sisters claimed spirits rapped answers to their
questions. The spirits were a hoax. The need to be heard was real.

### Pair two phones (live)

1. On a laptop or phone, open [the live app](https://d1y693lh5lbejs.cloudfront.net/pair) and choose **Start a room**.
2. Scan the QR code with the other phone's camera, or open `/join` there and type the six character code.
3. One side is the speaker, the other the reader. The relay checks itself: `GET /api/health`.

Pairing is tested against the live site in Chrome (Android), Safari (iPhone) and Firefox, including a
dropped connection that catches up on reconnect:
`node apps/web/e2e/pairing-cross-browser.mjs https://d1y693lh5lbejs.cloudfront.net`.

## What it does

| The speaker | The reader |
|-------------|------------|
| Talks (English or Hindi) or types | Feels each letter as vibration, with optional tone and flash |
| Sees the sentence shortened to telegram style, "Are you okay?" becomes "R U OK?" | Gets the message in about half the time |
| Hears the reply spoken aloud | Taps anywhere on the screen, at their own rhythm |

- **Adaptive tap decoder.** No fixed speed. It learns the reader's unit from
  their own taps and keeps adapting from 5 to 30 WPM with 20 percent jitter
  (proved by property tests). Long hold sends, 8 dots erase, swipe right accepts
  a suggested word, swipe left erases.
- **Reader shortcuts.** One code each for YES, NO, HELP, WATER, LOVE, PAIN and
  REPEAT.
- **AI telegram compression** with Amazon Bedrock (Nova Micro via the Converse
  API) and a deterministic on-device fallback that is always available. The
  model output is validated: it must be shorter, non-blank, fully encodable,
  and have exactly the negations (NOT, NO, DON'T) and exactly the numbers of
  the input, none dropped and none added, or the fallback is used. Relay
  compression shares one per-IP model budget with `/api/compress`, and accepted
  model results are cached for 10 minutes, so the message the speaker previewed
  is the message the reader feels, without a second model call.
- **Honest delivery receipts.** The speaker's thread shows the exact form the
  reader felt, and "Delivered" only once the reader really received it. A
  message sent while the reader is offline reads "Waiting for the reader" until
  they reconnect, and "Not delivered: the reader was away too long" if their
  seat is freed first, because a freed seat's messages are deleted unread. If
  the speaker's own seat is freed while they are away, waiting messages read
  "Delivery unknown" instead of waiting forever.
- **Paired reader that never misses a message.** Incoming messages are queued
  and felt one after another with a pause between them, including the missed
  messages replayed after a reconnect. The screen shows the message being felt
  (not the newest arrival), and "Feel it again" replays that one, once. The
  reader's screen stays awake, a
  keyboard-reachable Leave room control frees the seat, and a freed seat starts
  empty: the next person to take it never receives the earlier conversation.
- **Six ways to use it:** a 60 second judge tour, a five lesson tutorial, face
  to face on one phone, two phones paired by room code or QR, the Ghost hunt
  practice game, and haunted telegrams.
- **Ghost hunt** (`/hunt`). A Morse practice game. Ghosts drift down a
  hallway, each carrying a letter, and you knock the letter to send them home.
  The pace adapts to the speed the decoder learns from your taps. Calm mode never
  takes a candle, and "Feel each ghost" plays every letter as touch so it can
  be played without sight. The rules are a pure, seeded reducer with property tests.
- **Haunted telegrams** (`/telegram`). Seal a short message in a link. The
  words live only in the URL hash and never reach the server. The recipient
  breaks a wax seal and feels the message as vibration and tone. Incoming links
  are untrusted: size-capped, strictly decoded, validated with zod, and stripped
  of anything Morse cannot carry.
- **Works offline** (service worker) except pairing. No account. No tracking.
- **Accessible by design:** WCAG 2.2 AA with zero axe-core violations on every
  route in both themes, full keyboard tap pad, reduced motion, high contrast,
  and a seizure-safe flash limiter (at most 3 flashes per second, off by default).

## The haunting

Every Halloween element is tied to the product, not pasted on top of it.

| Element | What it does |
|---------|--------------|
| Night sky | One WebGL fragment shader: stars, a full moon behind drifting clouds, and ground fog. It runs at half resolution and 30 frames per second, pauses on hidden tabs, and freezes into one still frame on every screen with a tap pad. |
| Haunted skyline | The Hydesville house, telegraph poles, crows, dead trees, a graveyard and jack-o'-lanterns, hand-drawn in SVG. While Morse plays, the upstairs window, the wire and the pumpkins key the same code on the same clock as the spirit board. |
| Knock on the door | Two synthesized door knocks and two short vibrations, then the spirits answer YES in Morse. It shows the whole product in one click. |
| Graveyard of dead tech | The history is told as four headstones: 1844, 1848, 2013, and a 2026 stone that has risen and glows. |
| Ritual candles | The four steps of a conversation are candles that light one by one as you scroll. |
| Lantern wall | The seven reader shortcut words are written in ghost ink. A lantern follows the mouse to reveal them. Touch, keyboard, screen reader and reduced motion users get the whole wall lit, and the words are always real text. |
| 3D seance table | A three.js scene: a walnut spirit board on velvet, wax candles that cast real soft shadows, and a lacquered planchette with a brass rim. A critically damped spring glides it to each letter, and its lens glows while the key is down. Everything is procedural and loads as a separate chunk. It pauses off screen, draws still frames under reduced motion, and falls back to the SVG table without WebGL or in high contrast. |
| Tarot cards | The six modes are cards: The Judge, The Student, The Table, The Wire, The Hunter and The Messenger. |
| Ghost hunt hallway | A one-point-perspective corridor with watching portraits and a sconce. Sheet ghosts grow as they approach and dissolve into ectoplasm when banished. |
| Wax-sealed telegram | A parchment envelope with a red wax seal. Break it and a Kiroween Telegraph Co. form prints the message letter by letter as it knocks. |
| Summoning circle | The tap pad sits inside an etched circle that brightens on press and never moves. |

High contrast mode removes all of it, and reduced motion stops all of it.

## Screenshots

| | |
|---|---|
| ![Judge tour feeling R U OK](docs/screenshots/03-tour-feel.png) | ![Tour complete with the spoken reply](docs/screenshots/04-tour-done.png) |
| ![Tutorial lesson](docs/screenshots/02-tutorial.png) | ![Face to face mode on one device](docs/screenshots/05-face-to-face.png) |
| ![Paired speaker view](docs/screenshots/08-paired-speaker.png) | ![Paired tapper view on a phone](docs/screenshots/09-paired-tapper.png) |
| ![Settings](docs/screenshots/06-settings.png) | ![High contrast theme](docs/screenshots/10-high-contrast.png) |
| ![An opened haunted telegram](docs/screenshots/11-telegram.png) | ![Ghost hunt in play](docs/screenshots/12-ghost-hunt.png) |

## Try it in 60 seconds

1. Open `/tour`. A voice says "Are you okay?".
2. Watch it shrink to "R U OK?" and feel it (or hear it) keyed at 16 WPM.
3. Tap `YES` with the Space bar, or press "Let the spirits answer for me".
4. Hear the reply spoken back.

Then try `/tutorial` (E, T, SOS, HI, YES) or `/face` on a phone.

## Architecture

```mermaid
flowchart LR
  subgraph Browser [apps/web: React 19 PWA]
    Speech[SpeechInput] --> Composer
    Composer --> RoomClient
    TapPad --> TapController --> Decoder[morse-core AdaptiveDecoder]
    RoomClient --> Scheduler
    Scheduler --> Haptic & Audio & Flash & Board[Spirit board]
  end
  subgraph Server [apps/server: one Node container]
    Static[Static web app]
    REST["/api/health, /api/compress, /api/predict"]
    WS["/ws RelayHub"] --> Rooms[(MemoryRoomStore)]
    REST --> AI[ResilientProvider]
    WS --> AI
    AI --> Fallback[morse-core compress]
  end
  AI -. optional .-> Bedrock[Amazon Bedrock Converse]
  RoomClient <-->|WSS| WS
  Composer -->|HTTPS| REST
```

| Workspace | What it is |
|-----------|-----------|
| `packages/morse-core` | Pure TypeScript Morse engine: alphabet, codec, timing, adaptive decoder, prediction, compression. Zero dependencies. |
| `packages/protocol` | zod schemas for every WebSocket frame and REST body, plus never-throwing parsers. |
| `apps/server` | Hono and ws relay, REST API, AI providers with SigV4, rate limits, security headers, static hosting. Bundled to one file by esbuild. |
| `apps/web` | React 19 and Vite PWA: tap pad, one-clock output scheduler, spirit board visuals, tutorial, tour, pairing. |

The full design, with C4 and sequence diagrams, is in
[`.kiro/specs/knock-twice-core/design.md`](.kiro/specs/knock-twice-core/design.md).

## Quick start

Requirements: Node 22 and pnpm 10 (`corepack enable`). Every dependency is
pinned to an exact version and locked in `pnpm-lock.yaml`.

```bash
git clone https://github.com/RamSuryaCH/knock-twice.git
cd knock-twice
pnpm install            # standard setup from the npm registry
pnpm -r build           # builds morse-core and protocol first
pnpm dev                # server on http://localhost:8787, web on http://localhost:5173
```

Open http://localhost:5173. Vite proxies `/api` and `/ws` to the server.

Production on one port:

```bash
pnpm -r build
NODE_ENV=production node apps/server/dist/index.js
# open http://localhost:8787 and check http://localhost:8787/api/health
```

## Tests

```bash
pnpm -r typecheck
pnpm test                                    # 387 tests in 27 files
pnpm exec vitest run --project morse-core    # or protocol, server, web
```

| Project | Tests | Highlights |
|---------|-------|-----------|
| morse-core | 84 | 15 fast-check properties at 250 runs each: round trip, vibration patterns, chunk reassembly, decoder recovers text at 5 to 30 WPM with 20 percent jitter, compression never longer, never slower, idempotent |
| protocol | 31 | 12 properties at 300 runs: round trips, disjoint unions, strictness, never throws |
| server | 112 | SigV4 against AWS test vectors, Bedrock fallback on timeout, errors and expired credentials, model output that drops or adds a NOT or a number rejected, shared model budget, preview and delivery share one cached model call, held messages reported delivered or expired, real socket pairing, resume and replay, freed seats start empty, spoofed proxy headers ignored, 3 relay properties over random frame sequences |
| web | 160 | QR encoder, scheduler queue, replay and flash safety, delivery receipts, tap controller with a fake clock (timed from input event timestamps), room client backoff and resume, screen landmarks and labels, the 3D table's spring and board mapping, telegram links (round trip, hostile payloads, bad UTF-8, 4 properties), Ghost hunt rules (seeded determinism, candles and score invariants, calm mode) |

Browser smoke test with axe-core (25 checks, including two pages pairing and
talking, a telegram sealed and opened, and a Ghost hunt round):

```bash
pnpm -r build
NODE_ENV=production PORT=8799 node apps/server/dist/index.js &
BASE_URL=http://localhost:8799 node apps/web/e2e/smoke.mjs
```

On macOS sandboxes where headless Chromium cannot spawn child processes, add
`KT_PW_SINGLE_PROCESS=1`.

## Environment variables

All optional. Validated in `apps/server/src/config.ts`. See `.env.example`.

| Variable | Default | Meaning |
|----------|---------|---------|
| `NODE_ENV` | `development` | `production` enables HSTS and strict origin checks |
| `PORT` | `8787` | HTTP and WebSocket port |
| `HOST` | `0.0.0.0` | Bind address |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error`, `silent` |
| `ALLOWED_ORIGINS` | empty | Comma-separated exact origins allowed cross-origin. Empty: same origin in production, any in development |
| `TRUST_PROXY` | `none` | Proxy header for the client IP: `fly` (Fly-Client-IP only), `xff` (rightmost X-Forwarded-For hop, Render), `none`. `true` means `xff` |
| `TRUST_PROXY_HOPS` | `1` | `xff` mode: trusted proxies that append to X-Forwarded-For |
| `PUBLIC_URL` | empty | Public origin for absolute link-preview images (falls back to `RENDER_EXTERNAL_URL` or `FLY_APP_NAME`) |
| `ROOM_TTL_MINUTES` | `60` | Sliding room lifetime |
| `MAX_ROOMS` | `1000` | Room cap, then `UNAVAILABLE` on `room.create` |
| `MAX_CONNECTIONS_PER_IP` | `20` | Socket cap per IP, then 429 |
| `WEB_DIST_DIR` | `apps/web/dist` | Built web app directory (`/app/web` in Docker) |
| `AI_PROVIDER` | `fallback` | `fallback` (on-device rules, free) or `bedrock` |
| `AI_TIMEOUT_MS` | `2500` | Bedrock timeout before fallback |
| `AWS_REGION` | `us-east-1` | Bedrock region |
| `BEDROCK_MODEL_ID` | `amazon.nova-micro-v1:0` | Converse model id |
| `AWS_BEARER_TOKEN_BEDROCK` | empty | Bedrock API key (used first if set) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | empty | IAM credentials for SigV4 |

With `AI_PROVIDER=bedrock` and no credentials, the server logs a warning and
uses the fallback. Shared config profiles and instance roles are not read; use
environment keys or a Bedrock API key.

## Deploy

Knock Twice is one container: the server serves the web app, the REST API and
the WebSocket relay. Rooms live in memory, so run **exactly one instance**.
Serverless and static hosts cannot hold WebSocket connections, so a server is
required for pairing. The live app runs on AWS (EC2 behind CloudFront): run
`scripts/deploy-aws.sh`, see [docs/deploy.md](docs/deploy.md).

**Docker** (any host):

```bash
docker build -t knock-twice .
docker run -p 8787:8787 -e NODE_ENV=production knock-twice
```

**Render** (Blueprint in `render.yaml`): push to GitHub, then in Render choose
New, Blueprint, pick the repository, and apply. Health check is `/api/health`.
To enable Bedrock, set `AI_PROVIDER=bedrock` and `AWS_BEARER_TOKEN_BEDROCK` in
the dashboard.

**Fly.io** (`fly.toml`, Mumbai region `bom`):

```bash
fly launch --copy-config --no-deploy
fly deploy
fly scale count 1
# optional: fly secrets set AI_PROVIDER=bedrock AWS_BEARER_TOKEN_BEDROCK=[your-key]
```

Step by step notes, including how to verify a deploy, are in
[`docs/deploy.md`](docs/deploy.md).

## Accessibility statement

The reader may have no sight and no hearing, so accessibility is the product,
not a feature. Every route passes axe-core with WCAG 2.0, 2.1 and 2.2 AA tags
and zero violations in both the default and high contrast themes. The tap pad
works with touch, mouse and keyboard. Focus moves to each page heading, a skip
link comes first, decorative art is hidden from assistive technology, and
motion stops under reduced motion. Flash is off by default, needs an
acknowledged warning, and is limited to 3 flashes per second.

Known limits: iOS Safari has no vibration API, so iPhone readers get tone and
flash only. Speech recognition depends on the browser. The app has not yet been
tested with deafblind users; that is the next step.

## Built with Kiro

Specs, steering, hooks, custom agents, MCP and a custom power live in
[`.kiro/`](.kiro). How each one was used is written up in
[`KIRO_USAGE.md`](KIRO_USAGE.md).

## License and credits

MIT, see [`LICENSE`](LICENSE). Fonts are SIL OFL 1.1 and self-hosted; all art
is hand-written SVG and canvas; all sound is synthesized. Details in
[`docs/CREDITS.md`](docs/CREDITS.md).
