# Knock Twice: Morse haptic conversation bridge, relay and PWA (v1)

Knock Twice is a pnpm monorepo. It has a pure Morse engine (`packages/morse-core`), zod wire schemas (`packages/protocol`), a single-container Hono + ws relay with an optional Bedrock compression step (`apps/server`), and a React 19 PWA styled as a seance telegraph (`apps/web`). A speaker types or talks. The relay optionally shortens the text and forwards it, and the reader's phone plays it as vibration, tone and flash. The reader taps replies, which an adaptive decoder turns back into text. The engineering is careful: inputs are validated at every boundary, static serving is traversal-safe, SigV4 is checked against AWS vectors, and the relay has property tests. Typecheck and all 250 tests pass on this pass, and the `.kiro/` artifacts, LICENSE and README are tracked. The gaps are in the paired reader experience and in the relay's trust assumptions.

Watch for: the reader's phone cancels a message mid-vibration whenever another one arrives, including the burst of missed messages on join (confirmed). A vacated seat replays the previous occupant's history to whoever claims it next (confirmed). On Render, any client can choose its own rate-limit key with a `Fly-Client-IP` header (confirmed). Each WebSocket `msg.text` triggers a model call, outside the REST compress limit (confirmed).

**Verdict**: NEEDS_CHANGES

## High-level view

The paired reader screen plays every incoming message as soon as it arrives, and the output scheduler is built so that a new message cancels the one playing. For a deafblind reader, vibration is the only channel. A second message, or the batch of missed messages delivered on join or resume, therefore wipes out what came before it. The paired reader screen also has no wake lock, while face-to-face mode does, so the reader's phone can sleep in the middle of a conversation.

Room privacy rests on the room code and per-seat resume tokens, and the token handling itself is sound. The message history is kept per room, though, and the high-water mark of delivered messages is stored on the seat. When a seat is freed (explicit leave, or the 120 s grace expiring), the next person to join that role with the code receives up to 50 messages the previous occupant already read.

Rate limiting is keyed by client IP. With `TRUST_PROXY=true`, which `render.yaml` and `fly.toml` both set, the server trusts `Fly-Client-IP` first and then the leftmost `X-Forwarded-For` entry. Both values can come from the client. Every HTTP limit and the per-IP socket cap can be bypassed this way, which exposes the 1000-room cap and, when Bedrock is on, the model budget.

Compression runs on the relay with the receiver's settings, while the speaker's preview runs through `/api/compress` with the speaker's own settings. The speaker's thread shows only the original text. What the speaker reviews and what the reader feels can differ, and the model output is accepted on length and encodability alone, with no check that negations and numbers survive.

Two documentation items a judge would notice: the Open Graph image URL is relative, and the Devpost text says the reader "never waits on a model" although the relay awaits compression for up to 2.5 s before delivering.

<details>
<summary>Issues (9)</summary>

1. **Incoming messages cancel each other** (confirmed): queue incoming `msg.deliver` playback on the reader side and play messages in order instead of calling `play()` immediately, and show a pending count. Missed-message replay on join should go through the same queue.
2. **No wake lock or leave control in the paired reader view** (confirmed): request `navigator.wakeLock` in `RoomSession` for the tapper role and re-acquire it on `visibilitychange`, as `FaceToFace.tsx` already does. Add a keyboard-reachable "Leave room" control to the tapper layout.
3. **Vacated seat replays prior history** (confirmed): when a seat is deleted (leave or grace expiry), drop or mark as delivered the history addressed to that role, so a new occupant starts empty. Add a relay test for leave, rejoin by a stranger, and an empty `missed` list.
4. **Spoofable client IP behind proxies** (confirmed for `Fly-Client-IP` on Render, likely for `X-Forwarded-For`): trust `Fly-Client-IP` only on Fly (for example a `TRUST_PROXY=fly|render` mode), and take the rightmost untrusted `X-Forwarded-For` hop instead of the first.
5. **Relay compression bypasses the compress budget** (confirmed): charge `msg.text` frames that reach `ai.compress` against a per-IP or per-room AI limiter shared with `/api/compress`, and run the de-duplication check before calling the model.
6. **Unused `/api/rooms` endpoint** (confirmed): the web app creates rooms over WebSocket, so this endpoint is only an extra way to fill the room cap with unjoined rooms. Remove it, or give it a much lower unjoined cap.
7. **Speaker cannot see what was delivered** (confirmed): include the delivered `text` in `msg.ack`, show it in the speaker's thread, and base the preview on the reader's shared compression settings.
8. **Model output may change meaning** (likely): reject a Bedrock compression that drops a negation (NOT, NO, DON'T, CAN'T) or a digit sequence present in the input, and fall back to the deterministic rules.
9. **Relative `og:image` and an inaccurate latency claim** (confirmed): set absolute `og:image` and `twitter:image` URLs at deploy time. Reword "never waits on a model" in `docs/devpost.md`, or deliver first and send the compressed form only when it is ready.

</details>

<details>
<summary>Details</summary>

### One-at-a-time playback drops messages for the reader

`Scheduler.play()` starts with `this.cancel()` (`apps/web/src/output/Scheduler.ts:75`). The comment says "Starting a new message cancels the old one." That rule works for the tutorial and the tour, where one person triggers one playback. In the paired room, `onMessage` calls `void play(m.text)` for every delivery (`apps/web/src/screens/Room.tsx:120`), with no queue in between.

```
speaker sends A ──► relay ──► reader: play(A)  [vibrating A...]
speaker sends B ──► relay ──► reader: play(B)  → cancel(A), A is lost
reader joins late ─► room.joined + missed[1..N] ─► play(1) cancel, play(2) cancel ... only N plays
```

The missed-message loop in `ws/handler.ts:366` sends up to 50 frames back to back, so a reader who joins after the speaker has started, or who reconnects after a drop, feels only the last one. The "Last message" region shows only `latest.text`, and the reader has no thread view, so nothing tells them that earlier messages existed. This contradicts the README's claim that a conversation "survives a dropped connection and replays missed messages". It replays them, but the reader cannot feel them. On Android Chrome, `navigator.vibrate` also needs a user activation on the page (likely). After a reload, the replayed burst can arrive before the reader has touched the screen.

The paired reader view also never requests a wake lock. `wakeLock` appears only in `FaceToFace.tsx:33`, while the capability panel tells every user "The screen stays on while you tap." When the screen sleeps, timers are throttled, vibration stops and the socket eventually drops.

The tapper layout has no "Leave room" control either, so the reader's seat frees itself only through the 120 s away grace. That grace expiry is the trigger for the history replay described next.

### History outlives the seat that read it

`MemoryRoomStore.join` creates a fresh seat with `deliveredSeq: 0` (`RoomStore.ts:228`) and returns `room.history.filter((m) => m.to === role && m.seq > seat.deliveredSeq)` (`:245`). History is room-scoped and survives a seat being removed by `leave` (`:261`) or by grace expiry (`:177`). The room is deleted only when both seats are empty. In the common pattern where the reader closes the tab and the speaker stays, anyone who has the share link or code can join as reader after two minutes and receive the whole conversation addressed to the reader. The pairing spec and the store's own comment ("Conversations are private: once nobody holds a seat, forget everything") imply this should not happen. The resume token design protects a held seat well, but it does not cover the case where the seat is gone.

### Proxy headers decide the rate-limit key

`clientIp` (`apps/server/src/security/client-ip.ts:24-27`) reads `fly-client-ip` first whenever `trustProxy` is true, then the first comma-separated `x-forwarded-for` value. `render.yaml` sets `TRUST_PROXY: "true"`, and Render's proxy has no reason to strip a Fly-specific header, so a client on Render can send a different `Fly-Client-IP` per request. Proxies that append to `X-Forwarded-For` leave the client-supplied entries on the left, so taking the first value has the same weakness (likely). The key feeds the global, compress, predict and rooms limiters and the per-IP socket cap in `ws/server.ts`, and all of them become per-request choices for the client. The default deployment runs `AI_PROVIDER=fallback`, so the main exposure is the 1000-room cap. With Bedrock enabled it is also spend.

### Model calls through the relay

`composeDelivery` (`ws/handler.ts:377-390`) calls `ai.compress` for every non-tap `msg.text` whenever the receiver's compression is not `off`. A seat that has never synced settings resolves to `DEFAULT_SETTINGS`, whose compression is `standard`. The only limit is the per-socket bucket of 20 burst and 10 per second, multiplied by 20 sockets per IP. That is about 200 model calls per second from one address, while `/api/compress` allows 0.5 per second. The de-duplication in `store.record` runs after `composeDelivery` (`:419-420`), so resending the same message id still costs a model call. The circuit breaker opens only on failures, so successful calls are never throttled.

### Preview, delivery and meaning

The Composer preview (`components/Composer.tsx:52-72`) uses the speaker's local `compression` and `qCodes` and a separate `/api/compress` call. The room sends the uncompressed `m.text` (`Room.tsx:179`), and the relay compresses it again with the reader's settings. With Bedrock, the two calls can also return different text. `msg.ack` carries no text, so the speaker's thread keeps showing the original. The "what will actually be keyed" estimate is therefore not what the reader feels, and the speaker never sees the delivered form. `validateCompression` (`ai/Provider.ts`) accepts any model output that is non-blank, Morse-encodable and no longer than the input. "I am NOT ok" shortened to "I M OK" passes. The system prompt asks the model to keep negations and numbers, but nothing in code checks it, and for this audience a dropped NOT is the worst failure.

### Submission polish

`index.html:26,32` uses `/og-image.png`. Most link-preview crawlers need an absolute URL, so the Devpost and social links will likely show no image. `docs/devpost.md` says the deterministic fallback means "the reader never waits on a model". In paired mode, delivery waits for `ai.compress` up to `AI_TIMEOUT_MS` (2500 ms) on every speaker message.

</details>

<details>
<summary>File map</summary>

- `packages/morse-core/src/*`: alphabet with shortcut table, codec, PARIS/Farnsworth timing and vibration chunking, adaptive decoder, prediction, compression.
- `packages/protocol/src/*`: zod schemas for WS frames and REST bodies, never-throwing parsers, room code alphabet.
- `apps/server/src/app.ts`, `index.ts`, `config.ts`: Hono app, middleware, limits, lifecycle, zod env parsing.
- `apps/server/src/ws/{server,handler}.ts`: upgrade, origin check, per-IP cap, heartbeat, and the RelayHub (rooms, resume, replay, compression).
- `apps/server/src/rooms/RoomStore.ts`: in-memory rooms, seats, history, de-duplication, sweep.
- `apps/server/src/ai/*`: resilient provider with circuit breaker, Bedrock Converse via fetch, SigV4 signer, fallback.
- `apps/server/src/http/*`, `security/*`, `logger.ts`: REST routes, static SPA serving, headers/CSP, token buckets, client IP, redacting logger.
- `apps/web/src/net/*`: RoomClient (backoff, resume, outbox), React binding, REST helpers.
- `apps/web/src/output/*`: one-clock scheduler, haptic/audio/flash channels with flash limiter, capability detection.
- `apps/web/src/input/*`, `screens/*`, `visuals/*`, `components/*`: tap pad and controller, speech, screens, seance visuals, in-house QR and router.
- `apps/web/vite.config.ts`, `src/sw/sw-template.js`: build-time precache service worker.
- `Dockerfile`, `render.yaml`, `fly.toml`: single-instance container deploys.
- `.kiro/**`, `README.md`, `KIRO_USAGE.md`, `docs/**`, `LICENSE`: specs, steering, hooks, agents, MCP, power, and hackathon write-ups.

Full diff: `git -C knock-twice diff 4b825dc642cb6eb9a060e51de8d1d1e4ad86a1f0 HEAD`.

</details>

**Verdict**: NEEDS_CHANGES
