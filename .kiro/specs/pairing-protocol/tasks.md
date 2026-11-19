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

- [x] 6. REST room creation `POST /api/rooms` with 503 at capacity
  - _Requirements: R1.1, R1.8_

- [x] 7. Privacy: masked codes and redacted logs
  - _Requirements: R5.1, R5.2_
