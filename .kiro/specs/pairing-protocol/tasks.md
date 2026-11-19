# Implementation plan: Pairing protocol

- [x] 1. Frame schemas in `packages/protocol/src/client.ts` and `server.ts`
  - [x] 1.1 Strict frames with `v: 1` and optional `reqId`
  - [x] 1.2 Optional `resumeToken` and `resumed` fields (backward compatible)
  - [x] 1.3 Property tests: round trip, disjoint unions, never throws
  - _Requirements: R4.1, R4.7_

- [x] 2. Room store (`apps/server/src/rooms/RoomStore.ts`)
  - [x] 2.1 Codes from `crypto.randomInt`, two seats, ROLE_TAKEN and ROOM_FULL
  - [x] 2.2 Sliding TTL, 10 minute unjoined expiry, delete when empty
  - [x] 2.3 Resume tokens with `timingSafeEqual` and rotation; 120 s away grace
  - [x] 2.4 Ring buffer of 50 and per-seat `deliveredSeq`
  - _Requirements: R1.1, R1.2, R1.4, R1.6, R1.7, R2.4, R3.1, R3.2, R3.3_

- [x] 3. Relay hub (`apps/server/src/ws/handler.ts`)
  - [x] 3.1 Per-connection ordered queue and token bucket
  - [x] 3.2 msg.text to msg.deliver with morse and recipient-side compression
  - [x] 3.3 De-dup, ack always, tapping and settings forwarding
  - [x] 3.4 Resume replaces stale socket with close 4001
  - _Requirements: R2.1, R2.2, R2.3, R2.5, R2.6, R3.4, R4.2, R4.3_

- [x] 4. Socket adapter (`apps/server/src/ws/server.ts`)
  - [x] 4.1 `/ws` only, origin check, per-IP cap, 64 KB hard cap, heartbeat
  - _Requirements: R4.4, R4.5, R4.6_

- [x] 5. Web client (`apps/web/src/net/RoomClient.ts`, `useRoom.ts`)
  - [x] 5.1 Validation of server frames, backoff with jitter, outbox
  - [x] 5.2 Resume token in sessionStorage keyed by code and role
  - [x] 5.3 Terminal errors with human messages
  - [x] 5.4 Pair screen with QR (`apps/web/src/lib/qr.ts`)
  - _Requirements: R1.9, R3.5, R3.6, R4.7_

- [x] 6. Room capacity: `room.create` answers `UNAVAILABLE` at `MAX_ROOMS`
  (the `POST /api/rooms` reservation endpoint was removed in review fixes v1,
  because nothing used it and it could fill the cap with empty rooms)
  - _Requirements: R1.1, R1.8_

- [x] 7. Privacy: masked codes and redacted logs
  - _Requirements: R5.1, R5.2_

- [x] 8. Review fixes v1
  - [x] 8.1 Forget a freed seat's history (`RoomStore.vacate`)
  - [x] 8.2 `recall` de-duplicates before compression; ack carries delivered text
  - [x] 8.3 Reader playback queue (`Scheduler.enqueue`), pending count, gesture gate
  - [x] 8.4 Wake lock and Leave room on the reader screen; reader-settings preview
  - _Requirements: R2.1, R2.3, R2.7, R2.8, R2.9, R2.10, R5.3_

- [x] 9. Review fixes v2
  - [x] 9.1 Held messages: `msg.ack.pending`, `msg.status` delivered or expired, notices in `RoomStore`
  - [x] 9.2 `peer.left.vacated` on a freed seat; the speaker forgets the reader's settings
  - [x] 9.3 Reader screen and "Feel it again" follow the message being felt; no double replay
  - _Requirements: R2.7, R2.11, R2.12, R5.3_
