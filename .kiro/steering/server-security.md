---
inclusion: fileMatch
fileMatchPattern: ["apps/server/src/**/*.ts", "packages/protocol/src/**/*.ts", "Dockerfile", "render.yaml", "fly.toml"]
description: Security and reliability rules for the relay server, the protocol, and deployment config.
---

# Server security and reliability

- **Validate at the boundary.** Every WebSocket frame goes through
  `parseClientMessage` (never throws). Every REST body goes through a zod schema
  from `packages/protocol/src/rest.ts`. Unknown fields are rejected (strict).
- **Bounded everything.** Relay frames 4 KB (`WS_MAX_FRAME_BYTES`), ws hard cap
  64 KB, HTTP body 16 KB, text 500 characters (`MAX_TEXT_LENGTH`), 50 messages
  per room ring buffer, `MAX_ROOMS`, `MAX_CONNECTIONS_PER_IP`.
- **Rate limits** are token buckets (`security/rate-limit.ts`): per connection
  on the socket, per IP on each REST route, and globally on `/api/*` except
  health. 429 responses carry `Retry-After` and `RateLimit-*` headers.
- **Never log message text.** `logger.ts` redacts `text`, `original`, `prefix`,
  `context`, `token` and `authorization` keys recursively and masks room codes.
- **Resume tokens** are 24 random bytes, compared with `timingSafeEqual`, and
  rotated on every resume.
- **Origin checks** on WebSocket upgrade: production requires the same host or
  an entry in `ALLOWED_ORIGINS`.
- **Headers** (`security/headers.ts`): CSP, nosniff, frame DENY,
  `X-XSS-Protection: 0`, Referrer-Policy, COOP, CORP, Permissions-Policy, HSTS
  in production only.
- **Static files** reject dotfiles, `..`, encoded traversal, NUL, backslashes
  and symlinks that escape the web root.
- **AI output is untrusted.** `ResilientProvider` checks the model output is
  shorter, non-blank and fully Morse encodable before it is used, and user text
  is placed inside `<message>` tags that the system prompt marks as data.
- **Errors** use the envelope `{ "errors": [{ "code", "message", "field?" }] }`
  with codes from `ERROR_CODES` in `packages/protocol/src/common.ts`.
- **Protocol changes are backward compatible** or bump `v`. Add fields as
  optional and update both `apps/server/src/ws/handler.ts` and
  `apps/web/src/net/RoomClient.ts` in the same change.
