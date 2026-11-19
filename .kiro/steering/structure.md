---
inclusion: always
description: Repository layout, module boundaries, naming, and where tests live.
---

# Structure

```
packages/
  morse-core/     Pure TS: alphabet, codec, timing, adaptive decoder, predict, compress
  protocol/       zod schemas for every WebSocket frame and REST body, wire helpers
apps/
  server/         Hono HTTP + ws relay, rooms, AI providers, security, static hosting
  web/            React 19 + Vite PWA: screens, input, output, net, visuals
docs/             Devpost, video script, blog, social posts, credits, screenshots
scripts/          Repo maintenance (check-prose.mjs)
.kiro/            Specs, steering, hooks, agents, MCP settings, the morse-haptics power
```

## Boundaries

- `morse-core` and `protocol` never import from `apps/*`.
- The server and the web app share types only through `@knock-twice/protocol`.
  Never hand-write a message shape in an app; add it to the schema first.
- In `apps/web/src`, folders are split by responsibility:
  `input/` (taps, speech in), `output/` (scheduler, haptic, audio, flash
  channels), `net/` (RoomClient, REST), `visuals/` (decorative art, always
  `aria-hidden`), `screens/` (routes), `components/` (shared UI), `lib/`.
- `apps/server/src/ws/handler.ts` (RelayHub) is transport independent so it can
  be tested without sockets; `ws/server.ts` is the thin socket adapter.

## Naming

- React components and their files: PascalCase (`TapPad.tsx`).
- Classes: PascalCase files (`RoomClient.ts`, `TapController.ts`).
- Other modules: kebab-case (`adaptive-decoder.ts`, `rate-limit.ts`).
- Tests: `tests/unit`, `tests/integration`, `tests/property` per workspace,
  named `<subject>.test.ts` or `<subject>.property.test.ts`.

## Generated files

`dist/` is ignored. `pnpm-lock.yaml` and `docs/screenshots/*.png` are checked
in. Icons and the social card are rendered by `apps/web/scripts/render-assets.mjs`.
