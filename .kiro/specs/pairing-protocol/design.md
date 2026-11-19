# Design: Pairing protocol

## Overview

The relay is split into a transport-independent hub
(`apps/server/src/ws/handler.ts`, `RelayHub`) and a thin socket adapter
(`apps/server/src/ws/server.ts`). State lives behind the async `RoomStore`
interface (`apps/server/src/rooms/RoomStore.ts`), implemented in memory by
`MemoryRoomStore`. The web client (`apps/web/src/net/RoomClient.ts`) is also
transport agnostic, so both ends are tested with fakes and with a real socket.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    RC[RoomClient] -->|WebSocket| WS
  end
  subgraph Server [apps/server]
    WS[ws/server.ts: upgrade, origin, per-IP cap, heartbeat] --> Hub[ws/handler.ts: RelayHub]
    Hub --> Parse[protocol parseClientMessage]
    Hub --> Bucket[KeyedRateLimiter]
    Hub --> Store[(MemoryRoomStore)]
    Hub --> AI[ResilientProvider]
    Hub --> Encode[morse-core encode]
  end
```

## Join and resume

```mermaid
sequenceDiagram
  participant Sp as Speaker
  participant R as RelayHub
  participant St as RoomStore
  participant Tp as Tapper
  Sp->>R: room.create {role: speaker}
  R->>St: create() code ABC234
  R-->>Sp: room.created {code, resumeToken}
  Tp->>R: room.join {code, role: tapper}
  R->>St: join(code, tapper)
  R-->>Tp: room.joined {peers: [speaker], resumeToken}
  R-->>Sp: peer.joined {role: tapper}
  Note over Tp: network drops, seat held 120 s
  Sp->>R: msg.text {id: m1}
  R->>St: recall(m1): new, so compress once
  R->>St: append to ring buffer
  R-->>Sp: msg.ack {id: m1, text: delivered form, pending: true}
  Tp->>R: room.join {code, role: tapper, resumeToken}
  R->>St: resume, rotate token
  R-->>Tp: room.joined {resumed: true, resumeToken}
  R-->>Tp: msg.deliver {id: m1}
  R->>St: markDelivered queues a notice for the speaker
  R-->>Sp: msg.status {updates: [{id: m1, status: delivered}]}
  Note over Tp,St: if the grace had run out first, vacate deletes m1,<br/>and the speaker gets msg.status expired and peer.left vacated
```

## Client state machine

```mermaid
stateDiagram-v2
  [*] --> connecting
  connecting --> joined: room.joined
  connecting --> backoff: close or error
  joined --> backoff: close
  backoff --> connecting: timer 400ms x 2^n, max 15s, jitter
  connecting --> failed: ROOM_NOT_FOUND, ROOM_FULL, UNSUPPORTED_VERSION, close 4001
  joined --> [*]: room.leave
  failed --> [*]
```

## Data model

| Entity | Fields |
|--------|--------|
| Room | `code`, `createdAt`, `expiresAt` (sliding), `seats.speaker`, `seats.tapper`, `buffer` (max 50; entries addressed to a role are dropped when that seat is freed), `seen` (from:id de-dup), `held` (seqs recorded while the recipient had no connection), `notices` (per seat: `status` delivered or expired, `vacated`; drained by the relay into `msg.status` and `peer.left`) |
| Seat | `role`, `connectionId`, `resumeToken`, `awaySince`, `deliveredSeq`, `settings` |
| Frame | `{ v: 1, type, reqId?, ...payload }`, strict |

## Error handling

All errors are `error { code, message }` frames with codes from `ERROR_CODES`
(`BAD_REQUEST`, `UNSUPPORTED_VERSION`, `PAYLOAD_TOO_LARGE`, `ROOM_NOT_FOUND`,
`ROOM_FULL`, `ROLE_TAKEN`, `NOT_IN_ROOM`, `RATE_LIMITED`, `NOT_FOUND`,
`UNAVAILABLE`, `INTERNAL`). Only terminal errors close the socket.

## Testing strategy

| Test | File | Requirements |
|------|------|--------------|
| Room store units (codes, seats, TTL, resume, buffer) | `apps/server/tests/unit/room-store.test.ts` | R1, R2.4, R3.1 to R3.3 |
| Freed seat starts empty; recall by id | `apps/server/tests/unit/room-store.test.ts`, `ws.test.ts` | R2.3, R5.3 |
| Reader queue: in order, replay re-queues, cancel drops | `apps/web/tests/scheduler.test.ts` | R2.7 |
| Ack text shown in the speaker's thread | `apps/web/tests/room-client.test.ts` | R2.1 |
| Real socket integration (pair, deliver exact morse, compression, ROOM_FULL, typed errors, rate limit, resume replay, origin 403) | `apps/server/tests/integration/ws.test.ts` | R1 to R4 |
| Random frame sequences never crash the hub; every msg.text acked once; in-order delivery | `apps/server/tests/property/relay.property.test.ts` | R2.1, R2.3, R4.1 |
| Client validation, de-dup, backoff, outbox, terminal errors | `apps/web/tests/room-client.test.ts` | R3.5, R3.6, R4.7 |
| Two browser pages pair and talk | `apps/web/e2e/smoke.mjs` | R1.3, R2.1, R2.2 |

## Security

Codes are short, so security does not rely on them alone: rooms expire, a seat
is held by its resume token, and both seats full means nobody else can join.
Resume tokens are compared in constant time and rotated on use.
