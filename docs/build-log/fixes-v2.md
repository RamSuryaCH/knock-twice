# Review fixes v2

Response to `2026-11-19-235716-review.md` (verdict APPROVED, five non-blocking
issues). All five are fixed. Each behavioral fix has a test that fails when the
fix is reverted. This was checked by mutating each fix and rerunning its tests:
held ack, compression cache, negation equality, added-number check, expiry on
vacate, same-message replay, vacated settings reset and the expired-not-revived
guard (8 mutants, all killed). One extra mutant on the early exit inside
`sameNumbers` survives because the final count check catches the same input; it
is a redundant early return, not an untested path.

Verification: `pnpm -r --offline typecheck`, `pnpm --offline test` (290 tests in
23 files, up from 271), `pnpm -r --offline build`, `node scripts/check-prose.mjs`,
and a production start (`/api/health` 200, `/` 200).

| # | Issue | What was done | Tests |
|---|-------|---------------|-------|
| 1 | Grace expiry silently drops "Delivered" messages | Both suggested fixes, combined. When the other seat has no connection, the relay records the message as held and acks it with `pending: true`. `RoomStore` keeps per-seat notices: `markDelivered` queues `delivered` for held messages the recipient receives on rejoin, and `vacate` (explicit leave or grace expiry) queues `expired` for held messages it deletes. A held message pushed out of the 50 message buffer also expires. The relay drains notices into a new `msg.status { updates: [{ id, status }] }` frame after join, after each relayed message, after an explicit leave and on every sweep (30 s), so a sender who was offline gets them on rejoin. `recall` reports `pending` for duplicate acks. The client shows "Waiting for the reader", "Delivered" or "Not delivered: the reader left" (in the danger color), and a late duplicate ack cannot turn "Not delivered" back into "Delivered". | `room-store.test.ts` (4 new), `ws.test.ts` pending then delivered, expired on grace run-out, `room-client.test.ts` (2 new), `screens.test.tsx` labels, protocol round trip and rejection |
| 2 | Previews spend the delivery's model budget | `ResilientProvider` caches accepted model compressions by (normalized text, mode, qCodes) for 10 minutes, max 500 entries, oldest evicted first. Fallback answers are never cached. `compress` now takes `{ budget?: () => boolean }`, which is called only when the model would really run (primary configured, circuit closed, cache miss), so a cache hit costs nothing. The relay passes its per-IP budget this way. Since the Composer previews with the reader's settings, the send that follows reuses the previewed output: preview equals delivery and the delivery cannot be the call that falls back. `POST /api/compress` still charges its own request against the shared limiter as an endpoint rate limit. | `ai.test.ts` (3 new: reuse, TTL and no fallback caching, eviction), `ws.test.ts` preview takes the last token and the delivery is still the previewed model text with one model call |
| 3 | Replay and visible text track the wrong message | The reader screen no longer tracks `latest`. `readerFocus(playerView)` gives the message being felt ("Now feeling") or the last one felt ("Last felt"), and "Feel it again" replays that text. `Scheduler.play` compares the replay's normalized text with the queued message playing; when they match, the interrupted message is not re-queued, so it restarts once instead of being felt twice. A replay of a different message still re-queues the interrupted one. | `scheduler.test.ts` same-message replay, `screens.test.tsx` focus follows the scheduler with two messages queued behind |
| 4 | One-directional meaning check | `validateCompression` requires the negation count to be equal and the digit runs to be the same multiset in both directions (`sameNumbers`), so "I AM OK" to "NO OK" and "NEED TWO PILLS" to "NEED 3 PILLS" (or "2") fall back to the rules. CAN'T to CANNOT still passes. | `ai.test.ts` (2 new) |
| 5 | Stale reader settings after the reader leaves | Clearing `peerSettings` on every `peer.left` would be wrong during the 120 s grace, when the seat and its settings still apply on the relay. Instead `peer.left` gained `vacated: true`, sent when the seat is actually freed (at once on explicit leave, at the next sweep when grace runs out), and `RoomClient` clears `peerSettings` only then. A plain `peer.left` keeps them. The store drops a pending `vacated` notice if someone claims the seat before it is sent, so a rejoining speaker is not told a present reader left. | `room-client.test.ts` drop keeps settings, vacate clears them; `ws.test.ts` explicit leave sends `vacated`; `room-store.test.ts` vacated notice forgotten on re-seat |

Protocol changes (backward compatible, all optional or new): `msg.ack.pending`,
`peer.left.vacated`, new server frame `msg.status` (1 to 100 updates, status
`delivered` or `expired`), exported `MsgStatusSchema`, `DeliveryStatusSchema`,
`DELIVERY_STATUSES`, `MAX_STATUS_UPDATES`.

Docs kept consistent: README (compression validation, cache, honest receipts,
reader focus, test counts per project), `docs/devpost.md`, `docs/blog-post.md`,
`docs/social-posts.md`, `KIRO_USAGE.md` (test counts), `.kiro/specs/knock-twice-core`
(R5.8 strict both ways, new R5.10 cache, task 15, frame table and sequence),
`.kiro/specs/pairing-protocol` (R2.7 replay rule, new R2.11 receipts and R2.12
vacated, task 9, sequence diagram, data model).

Notes for later work:
- The Room screen wiring (`readerFocus` used for the text and the replay
  button) is not rendered in a test, because the web package has no DOM
  environment offline. The helper and its interaction with the scheduler are
  tested.
- Grace-expiry notices reach the speaker at the next sweep, so up to 30 s after
  the 120 s grace. Expiry is otherwise lazy in the store.
- The cache is per process, like the room store; a multi-instance deploy would
  need it in the shared store (post-hackathon task 16.1).
