# Requirements: Pairing protocol

## Introduction

Two devices, one held by the speaker and one by the reader, join the same room
with a 6 character code or a QR code. The relay server forwards messages,
typing state and settings between the two seats, survives flaky mobile
networks, and never stores conversations beyond a short in-memory buffer.

Schemas live in `packages/protocol/src`, the relay in
`apps/server/src/ws` and `apps/server/src/rooms`, and the client in
`apps/web/src/net/RoomClient.ts`.

## R1. Rooms and seats

**User story:** As a speaker, I want to start a room and let the reader join in
seconds, so that we can talk from different places.

1.1 WHEN a client sends `room.create` THE SYSTEM SHALL create a room, seat the
creator in it at once (there is no way to reserve an empty room), with a 6 character code from a 32 character alphabet that
excludes I, O, 0 and 1, generated with `crypto.randomInt`.
1.2 THE SYSTEM SHALL give each room exactly two seats, `speaker` and `tapper`.
1.3 WHEN a client sends `room.join` with a code and role THE SYSTEM SHALL seat
it and reply `room.joined` with the peers present, and notify the other seat
with `peer.joined`.
1.4 IF the requested seat is taken THEN THE SYSTEM SHALL reply `ROLE_TAKEN`;
IF both seats are held THEN THE SYSTEM SHALL reply `ROOM_FULL`.
1.5 IF the code does not exist THEN THE SYSTEM SHALL reply `ROOM_NOT_FOUND`.
1.6 WHEN a room has been unjoined for 10 minutes, or idle past
`ROOM_TTL_MINUTES` (default 60), THE SYSTEM SHALL delete it.
1.7 WHEN both participants leave THE SYSTEM SHALL delete the room at once.
1.8 IF `MAX_ROOMS` is reached THEN THE SYSTEM SHALL reply `UNAVAILABLE` to
`room.create`.
1.9 WHEN the web app shows a room THE SYSTEM SHALL display the code and a QR
code for `/join/CODE?role=<the other role>`.

## R2. Messages

**User story:** As either participant, I want every message to arrive once and
in order.

2.1 WHEN a seated client sends `msg.text` THE SYSTEM SHALL reply `msg.ack`
carrying the delivered `text` to the sender and send `msg.deliver` with `text`, exact `morse`, `from`, `source`
and `at` to the other seat.
2.2 WHERE the recipient's settings call for compression THE SYSTEM SHALL
compress the text and include `original` only when the text changed.
2.3 IF the same `from:id` is sent twice THEN THE SYSTEM SHALL ack again but
deliver only once, and SHALL detect the duplicate before compressing so a
resend never causes a second model call.
2.4 WHILE the other seat is empty THE SYSTEM SHALL keep up to 50 messages in a
ring buffer and deliver missed messages when that seat joins or resumes.
2.5 WHEN a client sends `msg.tapping` THE SYSTEM SHALL forward `peer.tapping`.
2.6 WHEN a client sends `settings.sync` THE SYSTEM SHALL store it for that seat
and forward `peer.settings`.
2.7 WHEN messages arrive on the reader's device THE web app SHALL play them in
arrival order with a 1.5 second pause between them, never letting one cancel
another, and SHALL show how many are waiting. THE reader's screen SHALL show,
and "Feel it again" SHALL replay, the message being felt (or the last one
felt), not the newest arrival. WHEN the reader asks to feel a different
message THE web app SHALL interrupt the current one and replay the interrupted
one in full afterwards; IF the replay is of the message being felt THEN THE
web app SHALL restart it once and not play it again afterwards.
2.8 IF the reader's page has not had a user gesture yet (vibration would be
ignored) THEN THE web app SHALL hold incoming messages and offer a control that
starts them.
2.9 WHILE the reader's room screen is open THE web app SHALL hold a screen wake
lock, request it again when the page becomes visible, and offer a keyboard
reachable "Leave room" control.
2.10 WHEN the speaker composes in a room THE web app SHALL preview compression
with the reader's shared delivery settings, which the relay applies.
2.11 IF the other seat has no connection when a message is relayed THEN THE
SYSTEM SHALL ack it with `pending: true`, and SHALL later send the sender
`msg.status` with `delivered` when that seat receives it, or `expired` when the
seat is freed (or the message leaves the 50 message buffer) before it is
received. THE web app SHALL label the message "Waiting for the reader",
"Delivered" or "Not delivered" accordingly, and a late duplicate ack SHALL NOT
change "Not delivered" back.
2.11a IF the sender's own seat is freed while it is away (so `room.joined`
arrives with `resumed` not true) THEN THE web app SHALL relabel its messages
still "Waiting for the reader" as "Delivery unknown", because the receipts owed
to the freed seat are deleted with it.
2.12 WHEN a seat is freed THE SYSTEM SHALL send the other seat `peer.left` with
`vacated: true` (at once for an explicit leave, at the next sweep, within 30
seconds, when the grace runs out), and THE web app SHALL then forget that
seat's shared settings. A plain `peer.left` (connection dropped, seat held)
SHALL keep them, because the relay still applies them.

## R3. Reconnect and resume

**User story:** As a reader on a weak mobile network, I want the conversation
to continue after a dropout.

3.1 WHEN a seat is created or joined THE SYSTEM SHALL return a resume token of
24 random bytes (base64url).
3.2 WHEN a client rejoins with a valid resume token THE SYSTEM SHALL restore
the seat, rotate the token, reply `room.joined` with `resumed: true`, and replay
missed messages.
3.3 WHILE a seat is away THE SYSTEM SHALL hold it for 120 seconds.
3.4 WHEN a resumed connection replaces an older socket THE SYSTEM SHALL send
`ROLE_TAKEN` to the old socket and close it with code 4001.
3.5 WHEN the web client loses the socket THE SYSTEM SHALL reconnect with
backoff of 400 ms times 2 to the n, capped at 15 s, with jitter, keep unsent
messages in an outbox, and flush them after rejoin.
3.6 IF the error is `ROOM_NOT_FOUND`, `ROOM_FULL`, `UNSUPPORTED_VERSION` or close
4001 THEN THE web client SHALL stop retrying and show a human message.

## R4. Validation and abuse resistance

4.1 THE SYSTEM SHALL parse every frame with `parseClientMessage`, which never
throws, and reply with a typed `error` for invalid JSON, unknown types, extra
fields, wrong `v`, or text over 500 characters, keeping the socket open.
4.2 IF a frame exceeds 4 KB THEN THE SYSTEM SHALL reply `PAYLOAD_TOO_LARGE`;
binary frames SHALL get `BAD_REQUEST`.
4.3 THE SYSTEM SHALL allow a burst of 20 frames refilled at 10 per second per
connection, send `RATE_LIMITED` at most once per second, and close with 1008
after 100 violations.
4.4 IF an upgrade request comes from a disallowed origin in production THEN THE
SYSTEM SHALL refuse it with 403.
4.5 IF one IP holds more than `MAX_CONNECTIONS_PER_IP` sockets THEN THE SYSTEM
SHALL refuse the upgrade with 429.
4.6 THE SYSTEM SHALL ping every 30 seconds and terminate dead sockets.
4.7 THE web client SHALL validate every server frame with `parseServerMessage`
and drop invalid ones.

## R5. Privacy

5.1 THE SYSTEM SHALL keep messages only in memory and only in the room buffer.
5.2 THE SYSTEM SHALL log room codes masked to 2 characters and never log text.
5.3 WHEN a seat is freed (explicit leave, or the 120 second grace running out)
THE SYSTEM SHALL forget every message addressed to that role, so the next
occupant of the seat starts with an empty history.
