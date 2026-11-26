# Honest delivery receipts, cached previews, strict meaning check and replay focus (v3)

Commit 338b73e resolves all five non-blocking issues from the v2 review. The relay now tells the sender the truth about each message. A message sent while the other seat is empty is acked as pending, and a new `msg.status` frame reports it later as `delivered` or `expired`. A `vacated` flag on `peer.left` clears stale reader settings. `ResilientProvider` caches accepted model compressions, so the delivery reuses the previewed text without a second model call. The negation and number checks are now strict in both directions. The reader screen and "Feel it again" follow the scheduler instead of the newest arrival, and replaying the message currently playing no longer makes the reader feel it twice. Typecheck, 290 tests in 23 files, the build and `check-prose` all pass.

Watch for: notices queued for a speaker are discarded when the speaker's own seat is freed, which can leave a message stuck on "Waiting for the reader" (likely). "Not delivered: the reader left" also appears when a held message falls out of the 50-message buffer (confirmed). Both are low severity.

**Verdict**: APPROVED

## High-level view

Receipts are built from notices in the room store. `record(..., { held })` marks a seq as held. `markDelivered` turns held seqs into `delivered` notices for the sender. `vacate`, and eviction from the history buffer, turn them into `expired` notices. Freeing a seat also queues `vacated` for the other participant. The relay drains these notices through `flushNotices` after a join, after a send, after an explicit leave and on every sweep. The ordering works: the send-time ack goes out before the flush, and on rejoin the status frames arrive before the client's resends, so the client's rule that an expired message cannot become delivered again holds in practice. The one gap is that `vacate` drops every notice queued for the seat being freed, including receipts for that occupant's own messages.

The compression cache is keyed by mode, qCodes and the normalized, truncated input. It stores only validated model output. The per-IP budget callback now runs only when a real model call would happen, so a cache hit or an open circuit costs nothing. `POST /api/compress` still charges its endpoint limiter on every request, and the relay delivery that follows a preview is a free cache hit. A preview whose model output failed validation is not cached, so in that case the send makes a fresh model call and may deliver different text than the preview showed. The ack still reports the delivered form.

On the web side, `readerFocus(playerView)` replaces the `latest` state, and `Scheduler.play` skips re-queuing when the replay's normalized text matches the queued message being played. The tests cover the helper and the scheduler interaction, but not the Room screen wiring. The fixes notes call this out because the package has no offline DOM environment.

<details>
<summary>Issues (2)</summary>

1. **Speaker receipts lost on the speaker's own vacate** (likely, low): in `vacate`, `room.notices.delete(role)` (`apps/server/src/rooms/RoomStore.ts`, around lines 246-251) also discards `delivered`/`expired` notices about messages that occupant sent. If the speaker's grace runs out after the reader has received their held messages, the speaker's tab still shows "Waiting for the reader" for those messages after it reclaims the seat. Either keep status notices across a vacate, or have the client mark still-waiting messages as unknown when its resume token is rejected.
2. **Expired label names the wrong cause on buffer overflow** (confirmed, low): `record` expires held messages evicted past `HISTORY_LIMIT`, but `deliveryLabel` (`apps/web/src/components/Thread.tsx`) always renders "Not delivered: the reader left". Use a neutral "Not delivered" label, or add a reason to the status.

</details>

<details>
<summary>Details</summary>

### Held messages and the notice lifecycle

```
speaker --msg.text--> relay --peerOf? none--> record(held) --> ack{pending}
                                                     |
             reader rejoins: replay -> markDelivered -+-> notice(speaker, delivered)
             grace runs out / leave:  vacate --------+-> notice(speaker, expired)
                                                     +-> notice(reader's peer, vacated)
             flushNotices (join, send, leave, sweep) --> msg.status / peer.left{vacated}
```

`handler.ts` now decides `held` before calling `record`, not after. With `MemoryRoomStore` the push happens synchronously inside the call, so a join cannot slip in between the check and the push. A shared async store would reopen that window: a message could be recorded as held after the recipient has joined and read its backlog, so it would not be replayed until the next reconnect. The `RoomStore` interface comment promises a drop-in Redis or DynamoDB store, so post-hackathon task 16.1 should do the check and the insert atomically.

Lazy expiry in `live()` can free a seat during the speaker's own `record` call. Because `flushNotices` runs after every send, the resulting `vacated` and `expired` notices still reach the speaker immediately and do not wait for the next sweep.

The receipt-loss gap in Issue 1 comes from `vacate` doing two jobs. When it frees seat X, it should drop notices addressed to X's occupant about the other seat, such as a stale `vacated`. It also drops status notices about X's own sent messages. Those messages are still held for the other seat, so when the original sender reclaims the seat (the client keeps its thread in memory across a rejoin), no notice explains them.

### Strict meaning check

`sameNumbers` and the exact negation count give up some legitimate compressions (a model writing "2" for "TWO") in exchange for safety, and the deterministic rules answer instead.

### Test coverage

There are new unit and integration tests for pending then delivered, expiry on grace run-out, eviction, the vacated notice being dropped on re-seat, cache reuse, TTL and eviction, both new meaning checks, same-message replay and the client label states. Not tested: the Room screen's use of `readerFocus` for the heading, text and replay button; loss of the speaker's notices when the speaker's own seat is vacated; and the label shown for buffer-overflow expiry.

</details>

<details>
<summary>File map</summary>

- `apps/server/src/rooms/RoomStore.ts`: held set, per-seat notices, `takeNotices`, expiry on vacate and eviction, `recall` returns pending.
- `apps/server/src/ws/handler.ts`: held decision, pending ack, `flushNotices` at join, send, leave and sweep, budget passed as a callback.
- `apps/server/src/ai/Provider.ts`: `sameNumbers`, exact negation count, compression cache, `CompressCall.budget`.
- `packages/protocol/src/server.ts`, `index.ts`: `msg.ack.pending`, `peer.left.vacated`, `msg.status`, delivery status exports.
- `apps/web/src/net/RoomClient.ts`: delivery state, `msg.status` handling, guard against an expired message reviving, settings cleared on vacated.
- `apps/web/src/components/Thread.tsx`, `styles/app.css`: `deliveryLabel`, failed styling.
- `apps/web/src/output/Scheduler.ts`: same-message replay does not re-queue.
- `apps/web/src/screens/Room.tsx`: `readerFocus` replaces `latest`.
- Tests: `room-store`, `ws`, `ai`, `room-client`, `scheduler`, `screens`, protocol unit and property tests.
- Docs and specs: README, KIRO_USAGE, devpost, blog and social posts, `.kiro/specs/knock-twice-core`, `.kiro/specs/pairing-protocol`.

Full diff: `git show 338b73e`.

</details>
