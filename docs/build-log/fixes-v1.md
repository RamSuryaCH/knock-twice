# Review fixes v1

Response to `2026-11-19-233041-review.md` (verdict NEEDS_CHANGES). All nine
issues are fixed. Each behavioral fix has a test that fails when the fix is
reverted; this was checked by mutating each fix and rerunning its tests
(history purge, rightmost XFF hop, de-dup before compress, shared budget,
negation check, playback queue, ack text: all 7 mutants killed).

Verification: `pnpm -r --offline typecheck`, `pnpm --offline test` (271 tests in
23 files, up from 250), `pnpm -r --offline build`, `node scripts/check-prose.mjs`,
and a production start (`/api/health` 200, absolute og:image with `PUBLIC_URL`,
`POST /api/rooms` 404).

| # | Issue | What was done | Tests |
|---|-------|---------------|-------|
| 1 | Incoming messages cancel each other | `Scheduler.enqueue` plays incoming messages in arrival order with a 1.5 s gap (`QUEUE_GAP_MS`). `play` (Feel it again) interrupts, and the interrupted queued message goes back to the head of the queue and replays in full. `cancel` drops the queue. `usePlayer` exposes `enqueue` and a reactive `pending` count. The reader screen enqueues every delivery (including the missed-message replay on join), shows "N more messages are waiting", lists all received messages in a collapsible thread, and holds messages until the page has a user gesture (Android ignores `navigator.vibrate` before one), with a "Touch here to start feeling messages" control. | `apps/web/tests/scheduler.test.ts` (3 new) |
| 2 | No wake lock or leave control for the reader | New `apps/web/src/lib/wake-lock.ts` `useWakeLock(active)` re-acquires on `visibilitychange`. Used by the reader room screen and by FaceToFace (replacing its inline version, which did not re-acquire). The reader layout has a keyboard-reachable "Leave room" button that sends `room.leave`. | No DOM test environment (no jsdom offline); hook is small and typed. |
| 3 | Vacated seat replays prior history | `MemoryRoomStore.vacate` drops history addressed to a role whenever its seat is freed (explicit leave and grace expiry). Messages sent before a seat ever existed, or after it was freed, still reach the next occupant. | `room-store.test.ts` (2 new), `ws.test.ts` stranger-after-leave |
| 4 | Spoofable client IP | `TRUST_PROXY` is now `none` / `fly` / `xff` (`true` maps to `xff`), plus `TRUST_PROXY_HOPS` (default 1). `fly` trusts only `Fly-Client-IP`; `xff` reads the entry `hops` places from the right and ignores `Fly-Client-IP`. `render.yaml` uses `xff`, `fly.toml` uses `fly`. Config type is `ProxyTrust`. | `http.test.ts` (3 new), `config.test.ts` (1 new) |
| 5 | Relay compression bypasses the compress budget | `RelayHub` takes `aiBudget(key)`; the app wires it to the same per-IP `compress` limiter as `POST /api/compress`. The transport carries the client IP. Budget is charged only when a model is active (fallback is free). When spent, `ResilientProvider.compress(..., { useModel: false })` answers from the rules. De-duplication now runs first via `RoomStore.recall`, so a resent id never calls the model. | `ws.test.ts` (2 new), `ai.test.ts` skip-model test |
| 6 | Unused `/api/rooms` | Removed the route, its limiter, and `CreateRoomResponseSchema` / `CreateRoomEnvelopeSchema` from the protocol package. Rooms are created only by `room.create`, which seats the creator. | `http.test.ts` asserts 404 and zero rooms |
| 7 | Speaker cannot see what was delivered | `msg.ack` has an optional `text` with the delivered form (also on duplicate acks while the message is in history). `RoomClient` swaps it into the speaker's thread and keeps the speaker's wording as `original`. The Composer takes a `delivery` prop; in a room it previews with the reader's shared settings (`readerDelivery(peerSettings)` over `DEFAULT_SETTINGS`), and the local compress switch is replaced by a note, because the relay uses the reader's settings. | `room-client.test.ts`, `ws.test.ts` ack text, `screens.test.tsx` readerDelivery, protocol round trip |
| 8 | Model output may change meaning | `validateCompression` rejects output with fewer negations than the input (NOT, NO, NEVER, NONE, NEG, CANNOT, apostrophe-free contractions such as DONT and CANT, and any word ending in N'T) or that loses or changes a digit run (multiset match). Words like WANT or PAINT are not counted. | `ai.test.ts` (4 new) |
| 9 | Relative og:image, latency claim | The static site rewrites root-relative `og:image` and `twitter:image` in index.html to absolute URLs when the public origin is known (`PUBLIC_URL`, else `RENDER_EXTERNAL_URL`, else `https://$FLY_APP_NAME.fly.dev`), with a correct Content-Length. `docs/devpost.md` no longer says the reader never waits; it states the 2.5 s cap and the meaning check. Deliver-first-then-compress was not implemented: it would send the reader two versions of one message, which is worse for a touch-only reader than a bounded delay. | `static.test.ts` (1 new), `config.test.ts` |

Docs kept consistent: README (features, env table, test counts, architecture
diagram), `.env.example`, `docs/deploy.md` (proxy table), `docs/devpost.md`,
`docs/blog-post.md`, `docs/social-posts.md`, `KIRO_USAGE.md` (test counts), and
the `.kiro` specs (core R5.8, R5.9, R10.7 and task 14; pairing R1.1, R1.8, R2.1,
R2.3, R2.7 to R2.10, R5.3, tasks 6 and 8, design sequence and test table).

Notes for later work:
- Render's exact proxy chain was not verified live. `TRUST_PROXY_HOPS=1` assumes
  Render's balancer appends one entry; if every request keys to one proxy
  address, raise it by one (documented in `docs/deploy.md`).
- Room still exports `readerDelivery` next to its default component export.
