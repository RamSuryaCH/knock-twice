# Design: Knock Twice core

## Overview

Knock Twice is a pnpm monorepo with two pure packages and two apps:

- `packages/morse-core`: dependency-free Morse engine (codec, timing, adaptive
  decoder, prediction, compression). Used by both the browser and the server.
- `packages/protocol`: zod schemas for every WebSocket frame and REST body.
- `apps/server`: one Node process (Hono + ws) that serves the web app, the REST
  API and the `/ws` relay, and talks to Amazon Bedrock with a deterministic
  fallback.
- `apps/web`: React 19 + Vite PWA. Everything except pairing runs on-device.

The key decision is that the Morse engine lives in a shared pure package. That
lets the web app work offline, lets the server attach exact Morse to every
delivered message, and lets fast-check test the engine with no browser.

## Architecture

### System context (C4 level 1)

```mermaid
C4Context
  title Knock Twice - System Context
  Person(reader, "Reader", "Deafblind user. Feels Morse, taps replies.")
  Person(speaker, "Speaker", "Hearing, sighted partner. Talks or types.")
  System(kt, "Knock Twice", "PWA plus relay server. Speech to vibration, taps to speech.")
  System_Ext(bedrock, "Amazon Bedrock", "Converse API, amazon.nova-micro-v1:0. Optional.")
  System_Ext(speech, "Browser speech services", "Web Speech recognition and speechSynthesis.")
  Rel(speaker, kt, "Speaks or types", "HTTPS, WSS")
  Rel(kt, reader, "Delivers Morse", "Vibration, tone, flash")
  Rel(reader, kt, "Taps replies", "Touch, keyboard")
  Rel(kt, bedrock, "Compresses text", "HTTPS, SigV4 or API key")
  Rel(kt, speech, "Transcribes and speaks", "Browser API")
```

### Containers (C4 level 2)

```mermaid
C4Container
  title Knock Twice - Containers
  Person(reader, "Reader")
  Person(speaker, "Speaker")
  System_Boundary(kt, "Knock Twice (one Docker container)") {
    Container(web, "Web app", "React 19, Vite, service worker", "Tap pad, output scheduler, tutorial, tour, settings")
    Container(server, "Relay server", "Node 22, Hono, ws", "Static hosting, /api/*, /ws relay, rate limits")
    ContainerDb(rooms, "Room store", "In-memory MemoryRoomStore", "Two seats per room, 50 message ring buffer, resume tokens")
  }
  System_Ext(bedrock, "Amazon Bedrock", "Converse API")
  Rel(speaker, web, "Uses", "HTTPS")
  Rel(reader, web, "Uses", "Touch, vibration")
  Rel(web, server, "REST /api/compress, /api/predict", "HTTPS JSON")
  Rel(web, server, "Room frames", "WSS /ws")
  Rel(server, rooms, "Reads and writes", "In process")
  Rel(server, bedrock, "Converse", "HTTPS")
```

### Web app components (C4 level 3)

```mermaid
flowchart LR
  subgraph input [apps/web/src/input]
    TapPad --> TapController
    TapController --> Decoder[AdaptiveDecoder from morse-core]
    SpeechInput
  end
  subgraph output [apps/web/src/output]
    plan[planPlayback] --> Scheduler
    Scheduler --> Haptic[HapticChannel]
    Scheduler --> Audio[AudioChannel]
    Scheduler --> Flash[FlashChannel]
    Scheduler --> Visuals[SpiritBoard, TelegraphKey, TelegramTape]
  end
  subgraph net [apps/web/src/net]
    RoomClient
    api[api.ts]
  end
  Composer --> api
  Composer --> RoomClient
  RoomClient --> plan
  TapController --> RoomClient
```

## Key flows

### Speak to vibrate (paired)

```mermaid
sequenceDiagram
  participant S as Speaker (web)
  participant R as Relay server
  participant AI as ResilientProvider
  participant T as Reader (web)
  S->>S: SpeechInput transcribes "Are you okay?"
  S->>R: msg.text {id, text, source: "speech"}
  R->>R: parseClientMessage, rate limit, de-dup by from:id
  alt reader compression is not off
    R->>AI: compress(text, reader settings)
    AI-->>R: "R U OK?" (Bedrock or fallback, validated)
  end
  R->>R: morse = encode(text) from morse-core
  R-->>S: msg.ack {id, text, pending?} (the delivered form; pending while the reader is away)
  R-->>T: msg.deliver {id, text, morse, original, from, at}
  T->>T: Scheduler.enqueue: messages play in order, 1.5 s apart, never cut off
```

### Tap to speech (paired)

```mermaid
sequenceDiagram
  participant T as Reader (web)
  participant R as Relay server
  participant S as Speaker (web)
  T->>R: msg.tapping {active: true}
  R-->>S: peer.tapping
  loop each press and release
    T->>T: TapController feeds AdaptiveDecoder on key-up
    T->>T: haptic tick, live region announces letter
  end
  T->>T: long hold >= max(1200 ms, 7 units) ends message
  T->>R: msg.text {text: "YES", source: "tap"}
  R-->>T: msg.ack
  R-->>S: msg.deliver (never compressed for source tap)
  S->>S: Thread shows reply, speechSynthesis speaks it
```

### Compression with fallback

```mermaid
flowchart TD
  A[POST /api/compress] --> B{zod valid?}
  B -- no --> E400[400 with every issue]
  B -- yes --> C{AI_PROVIDER=bedrock and credentials?}
  C -- no --> F[FallbackProvider: morse-core compress]
  C -- yes --> D{circuit open?}
  D -- yes --> F
  D -- no --> G[Bedrock Converse with AbortController timeout]
  G -- error or timeout --> F
  G -- output --> H{shorter, non-blank, encodable?}
  H -- no --> F
  H -- yes --> OK[200 data with provider bedrock]
  F --> OK2[200 data with provider fallback]
```

## Data models

From `packages/morse-core`:

```ts
type MorseSymbol = 'dot' | 'dash' | 'gap' | 'charGap' | 'wordGap';
interface EncodeResult { symbols: MorseSymbol[]; morse: string; normalized: string; dropped: string[] }
interface DecodeResult { text: string; unknown: string[]; erasures: number }
interface TimelineEntry { kind: 'on' | 'off'; ms: number; startMs: number; symbol: MorseSymbol }
interface CompressResult {
  text: string; original: string; savedChars: number;
  estimatedMs: number; originalEstimatedMs: number; applied: string[];
}
```

From `packages/protocol` (all strict, `v: 1`, optional `reqId`):

| Direction | Frames |
|-----------|--------|
| Client to server | `room.create`, `room.join`, `room.leave`, `msg.text`, `msg.tapping`, `settings.sync`, `ping` |
| Server to client | `room.created`, `room.joined`, `peer.joined`, `peer.left`, `peer.tapping`, `peer.settings`, `msg.deliver`, `msg.ack`, `msg.status`, `error`, `pong` |

REST bodies use `{ data }` on success and `{ errors: [{ code, message, field? }] }`
on failure. Settings are a zod schema with per-field `.catch` repair in
`apps/web/src/lib/settings.ts` (R8.2).

## Error handling

| Failure | Behaviour | Requirement |
|---------|-----------|-------------|
| Bedrock timeout, 4xx, 5xx, bad JSON, bad output | Fallback result, HTTP 200, `provider: "fallback"` | R5.4 |
| 3 consecutive Bedrock failures | Circuit open 30 s | R5.5 |
| Server unreachable from web | On-device compress after 3.5 s timeout | R5.6 |
| Invalid frame | Typed `error` frame, socket stays open | R10.1 |
| Flood | `RATE_LIMITED` at most once per second, close 1008 after 100 violations | R10.3 |
| No vibration API | Capability panel explains, tone and flash offered | R3.6 |
| Corrupt settings | Field-level repair to defaults | R8.2 |
| Render error | `ErrorBoundary` in `App.tsx` with a recover action | R11 |

## Security

- Validation at every boundary with the shared schemas (R10.1).
- Logs redact text and tokens (R10.2). Secrets only from env (R10.6).
- Bedrock prompt: user text is escaped and wrapped in `<message>` tags; the
  system prompt marks tag content as data. Output is validated before use, so
  a prompt-injected reply cannot reach the reader unless it is a shorter,
  encodable version of the input.
- Static hosting refuses traversal (R10.5). Security headers on every response
  (R10.4).

## Testing strategy

| Layer | Tool | Location | Covers |
|-------|------|----------|--------|
| Engine properties | fast-check, 250 runs | `packages/morse-core/tests/property/morse-core.property.test.ts` | R1.2, R2.3, R2.4, R4.2, R4.3, R5.2, R4.8 |
| Engine units | vitest | `packages/morse-core/tests/unit/*.test.ts` | R1, R2, R4.4, R4.5, R5 |
| Protocol properties | fast-check, 300 runs | `packages/protocol/tests/property/protocol.property.test.ts` | R10.1 |
| Server units | vitest | `apps/server/tests/unit/` (ai, sigv4, config, room-store, rate-limit-and-logger, static) | R5.3 to R5.5, R10 |
| Server integration | real HTTP and ws | `apps/server/tests/integration/http.test.ts`, `ws.test.ts` | R5.4, R5.7, R10.3, R11.2 |
| Relay properties | fast-check | `apps/server/tests/property/relay.property.test.ts` | R10.1, R10.3 |
| Web units | vitest with fake clock | `apps/web/tests/*.test.ts(x)` | R3.4, R4.6, R4.7, R8.2, R9.2, R9.3, R9.5 |
| Browser smoke | Playwright + axe-core | `apps/web/e2e/smoke.mjs` | R7, R9.1, R9.4, end to end pairing |

Property to requirement mapping (morse-core):

| Property (test name) | Requirement |
|----------------------|-------------|
| decode(encode(x)) equals the normalized input for any supported text | R1.2 |
| vibration patterns are non-empty, positive integers, alternating, and sum to the timing model | R2.1, R2.3 |
| vibration chunks respect limits and reassemble into the full pattern | R2.4 |
| recovers the original text from tap streams at 5-30 WPM with +-20% jitter | R4.2 |
| after one calibrated message, decodes any following message at the same speed | R4.3 |
| streamed letter events never disagree with the final text | R4.7 |
| never increases length / is idempotent / always produces Morse-encodable text | R5.2 |

## Well-Architected review

| Pillar | Finding | Severity | Remediation |
|--------|---------|----------|-------------|
| Operational excellence | Structured JSON logs, `/api/health`, graceful shutdown, IaC for Render and Fly. No dashboards yet. | low | Add log-based alerts on the host after launch. |
| Security | Strict validation, rate limits, CSP and headers, redacted logs, no accounts, secrets in env. Bedrock key is long-lived when used. | med | Prefer short-lived IAM credentials or rotate the Bedrock API key; scope to `bedrock:InvokeModel` on one model ARN. |
| Reliability | AI path has timeout, validation, circuit breaker and fallback. Rooms are in memory, single instance; a restart drops rooms (clients reconnect and see ROOM_NOT_FOUND). | med | Acceptable for the hackathon. A shared RoomStore (the interface is async already) would allow more instances. |
| Performance efficiency | Engine runs on-device; one scheduler clock; 137 kB gzip bundle; server bundle has no node_modules. | info | None. |
| Cost optimization | Free fallback by default; Bedrock only when enabled, with Nova Micro and 200 max tokens. | info | Keep `AI_PROVIDER=fallback` unless the account has credits. |
| Sustainability | Scale to one small machine (256 MB on Fly), Mumbai region near users, no heavy assets. | info | None. |

## Cost model (drivers times volume)

| Driver | Unit | Notes |
|--------|------|-------|
| Hosting | 1 small instance | Render free plan or Fly `shared-cpu-1x` 256 MB. |
| Bedrock input tokens | `COMPRESS_SYSTEM_PROMPT` plus one message of at most 500 characters | Only when `AI_PROVIDER=bedrock`. |
| Bedrock output tokens | at most 200 per compression | `maxTokens` cap in `BedrockProvider.ts`. |
| Compressions | 1 per speaker message | Fallback is free and on-device. |

Monthly cost = hosting + messages x (input tokens x input price + output tokens
x output price). Prices: [Amazon Bedrock pricing](https://aws.amazon.com/bedrock/pricing/).

## Decisions

| Decision | Chosen | Rejected | Why |
|----------|--------|----------|-----|
| Bedrock client | `fetch` + in-house SigV4 | AWS SDK | Smaller bundle, no SDK in the image; SigV4 checked against AWS test vectors. |
| HTTP server | Hono + ws | Fastify | Tiny, `app.request` testing without a socket. |
| Room state | In memory behind an async interface | Redis | Zero infrastructure for a single instance; swap later without touching the relay. |
| Compression | AI with deterministic fallback | AI only | The reader must never wait on, or be blocked by, a model. |
