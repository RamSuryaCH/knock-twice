# Knock Twice: reader playback queue, seat-scoped history and relay trust fixes (v2)

Commit `c1cff91` addresses all nine v1 issues. The reader now queues incoming messages instead of cancelling them, holds a wake lock, and has a Leave control. A freed seat forgets the history addressed to it. The client IP comes from a named proxy mode (`none`, `fly`, `xff` with rightmost-hop selection). Relay model calls draw from the same per-IP budget as `/api/compress`, and de-duplication runs before the model is called. `/api/rooms` is gone. `msg.ack` carries the delivered text. Model compressions that lose a negation or a number are rejected. The og:image is made absolute at serve time. Each fix has a test, and `pnpm -r --offline typecheck`, `pnpm --offline test` (271 tests in 23 files) and `pnpm -r --offline build` all pass on this pass. What remains are smaller regressions introduced by the fixes.

Watch for: grace-expiry purging now deletes messages the speaker's thread already shows as "Delivered" (confirmed). Composer previews spend the shared model budget before the delivery can use it (likely). "Feel it again" replays the newest arrival, not the message being felt, while the queue is non-empty (confirmed). The meaning check accepts output that adds a negation or a number (confirmed).

**Verdict**: APPROVED

## High-level view

The reader's playback model is now right for a touch-only user. Messages play in arrival order with a 1.5 s gap, missed messages on join go through the same queue, and vibration waits for the first user gesture. The remaining rough edge is that the reader screen still tracks "latest received" while the scheduler is playing something older, so the visible text and the replay button point at a different message than the one on the reader's skin.

Seat-scoped history closes the privacy hole, at a cost the speaker never sees. When the reader's 120 s grace expires, the messages that were waiting for them are deleted. The speaker's thread already marked those messages "Delivered" when the relay acked them, and nothing updates that label.

Sharing one budget between `/api/compress` and relay delivery caps model spend per IP, which is what v1 asked for. The Composer, though, calls `/api/compress` 280 ms after every typing pause. With Bedrock on, previews drain the 20-token bucket faster than sends do, so the delivery, the call that matters, is the one most likely to fall back to rules. Preview and delivery then disagree. The ack text makes that visible afterwards, but the speaker still reviewed text the reader did not get.

The negation and number checks only look in one direction. Fewer negations or a lost digit run is rejected. An added NO or an invented number passes.

None of these blocks a hackathon submission. They are follow-ups to tighten the v1 fixes.

<details>
<summary>Issues (5)</summary>

1. **Grace expiry silently drops "Delivered" messages** (confirmed): either ack as "relayed, waiting for reader" when the peer seat is away (and as "Delivered" only after `markDelivered`), or send the speaker a frame listing the message ids purged by `vacate`, so the thread does not claim delivery for messages that were deleted.
2. **Previews spend the delivery's model budget** (likely, Bedrock only): cache the server's compress result keyed by (text, mode, qCodes) for a short TTL, so the send that follows a preview reuses the previewed output at no cost and preview equals delivery. Or give previews their own bucket.
3. **Replay and visible text track the wrong message** (confirmed): make "Feel it again" and the "Last message" text follow the message the scheduler is playing (or last finished), not `latest`. Do not re-queue an interrupted message when the replay is of that same message, because it is then felt twice.
4. **One-directional meaning check** (confirmed): require the negation count to be equal, not just no lower, and reject output whose digit runs are not all present in the input, falling back to the rules.
5. **Stale reader settings in the speaker preview after the reader leaves** (confirmed, low): clear `peerSettings` on `peer.left` in `RoomClient`, because the relay falls back to `DEFAULT_SETTINGS` once the seat is gone.

</details>

<details>
<summary>Details</summary>

### Purged history versus the speaker's "Delivered" label

`MemoryRoomStore.vacate` (`apps/server/src/rooms/RoomStore.ts:193-196`) now runs on grace expiry as well as on explicit leave, and it removes every history entry addressed to the freed role. In `handleText` (`apps/server/src/ws/handler.ts:455-465`) the ack goes to the sender whether or not the peer is connected, and `Thread.tsx:39` renders an acked message as "Delivered". The sequence that loses messages is ordinary:

```
reader's phone drops (tunnel, tab killed)  -> seat marked away
speaker sends A, B                         -> recorded, acked, thread: "Delivered"
120 s pass                                 -> expireStaleSeats -> vacate(tapper): A, B deleted
reader reopens the link, joins fresh       -> missed = []
```

Before this commit, the reader would have received A and B on rejoin (along with the privacy problem v1 flagged). Now they are gone, and the speaker has been told otherwise. Keeping the purge is right, because the server cannot tell the returning reader from a stranger holding the link, so the fix belongs on the speaker side: the speaker needs to learn which messages were never felt. The wake lock makes the drop less frequent, but it does not cover a killed tab or a lost network.

### Preview traffic and the shared budget

`Composer.tsx:68-88` debounces 280 ms and posts to `/api/compress`, which charges `limits.compress` on every call (`routes.ts:88`). The relay charges the same bucket per delivery only when a model is active (`handler.ts:404`). The bucket holds 20 tokens and refills at 0.5 per second. A speaker who pauses three to six times while typing a sentence spends that many tokens on previews and one on the send. A few quick messages empty the bucket, and the preview usually takes the last token, so the delivery is the call that falls back to rules. The default `AI_PROVIDER=fallback` deployment is unaffected, because both paths are deterministic there. With Bedrock on, preview and delivery are two separate model calls, so they can differ even with budget left. A short-lived server-side cache of compress results would fix the cost and the mismatch together.

### Reader screen after queuing

`RoomSession` sets `latest` on every arrival (`Room.tsx:166`), while `Scheduler.enqueue` may still be playing an earlier message. The "Last message" paragraph shows `latest.text`, and "Feel it again" calls `play(latest.text)` (`Room.tsx:238`). With A playing and B, C queued, the button plays C, re-queues A at the head, and the reader then feels A, B, C, so C twice. Many deafblind readers have some residual vision, and the screen shows C while A is vibrating. The same re-queue rule (`Scheduler.ts:185-189`) also means that replaying the message currently playing makes it play twice in a row. `PlayerView.text` already carries the text that is playing, which is the natural source for both controls.

### Meaning check

`validateCompression` (`apps/server/src/ai/Provider.ts:139-147`) rejects `countNegations(output) < countNegations(input)` and runs `keepsNumbers(original, output)`, which only checks that each input digit run survives. "I AM OK" turned into "NO OK" passes, and so does "NEED TWO PILLS" turned into "NEED 3 PILLS", since the input has no digits. Turning number words into digits is a normal telegraph shortening, so a model is likely to try it. When the check is unsure, the deterministic fallback is the safer answer for this audience, so the comparisons should be strict in both directions.

### Not tested

`useWakeLock`, the gesture gate (`hasUserActivation` and the held queue) and the reader's Leave control have no tests, because the web package has no DOM environment offline. The author states this. Nothing tests the purge-on-expiry case from the speaker's point of view, that is, what the speaker's thread shows for messages deleted by `vacate`. `TRUST_PROXY_HOPS=1` for Render has not been checked against a live request. `docs/deploy.md` documents how to adjust it.

</details>

<details>
<summary>File map</summary>

- `apps/web/src/output/Scheduler.ts`, `player.ts`: `enqueue` with gap timer, pending count and subscribe; `play` preempts and re-queues the interrupted queued message.
- `apps/web/src/screens/Room.tsx`: reader queue, gesture gate, pending notice, message history, Leave control, wake lock, `readerDelivery`.
- `apps/web/src/lib/wake-lock.ts`, `screens/FaceToFace.tsx`: shared wake-lock hook with re-acquire on `visibilitychange`.
- `apps/web/src/components/Composer.tsx`: `delivery` prop for reader-settings preview; compress switch replaced by a note in rooms.
- `apps/web/src/net/RoomClient.ts`: ack text replaces thread text, original kept.
- `apps/server/src/rooms/RoomStore.ts`: `vacate` purges role history; `recall` for de-duplication before compression.
- `apps/server/src/ws/handler.ts`, `ws/server.ts`: budget key per session, `aiBudget`, recall-first, ack with text.
- `apps/server/src/security/client-ip.ts`, `config.ts`: `ProxyTrust` modes and hops, `PUBLIC_URL` / `RENDER_EXTERNAL_URL` / `FLY_APP_NAME`.
- `apps/server/src/ai/Provider.ts`: negation and digit-run checks, `useModel` switch.
- `apps/server/src/http/routes.ts`, `static.ts`, `app.ts`: `/api/rooms` removed, og:image absolutized, shared compress limiter.
- `packages/protocol/src/*`: `msg.ack.text`, room REST schemas removed.
- `render.yaml`, `fly.toml`, `.env.example`, `docs/**`, `README.md`, `KIRO_USAGE.md`, `.kiro/specs/**`: proxy modes, counts, wording.
- Tests: scheduler, room-client, screens, ws, http, config, static, ai, room-store.

Full diff: `git -C knock-twice diff 4b825dc642cb6eb9a060e51de8d1d1e4ad86a1f0 HEAD`; fixes only: `git -C knock-twice show c1cff91`.

</details>

**Verdict**: APPROVED
