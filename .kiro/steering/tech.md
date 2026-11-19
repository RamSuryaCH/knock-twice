---
inclusion: always
description: Technology stack, pinned versions, commands, and hard technical constraints for the Knock Twice monorepo.
---

# Tech stack

pnpm workspaces monorepo, TypeScript strict everywhere, ESM only.

| Layer | Choice | Pinned version |
|-------|--------|----------------|
| Runtime | Node | 22 (`.nvmrc`), Docker image `node:22.18.0-alpine` |
| Package manager | pnpm | 10.33.2 (`packageManager` field) |
| Language | TypeScript | 5.9.3 |
| Validation | zod | 4.6.7 |
| Server HTTP | hono + @hono/node-server | 4.13.19 + 2.1.9 |
| Server WebSocket | ws | 8.23.0 |
| Server bundler | esbuild | 0.28.2 |
| Web UI | react, react-dom | 19.3.1 |
| Web bundler | vite | 7.3.8 |
| Tests | vitest, fast-check | 3.2.7, 4.10.3 |
| Browser checks | playwright, axe-core | 1.65.1, 4.14.1 (e2e script only) |

Every dependency version is pinned exactly in `package.json`. `pnpm install`
from the npm registry with the committed `pnpm-lock.yaml` is the standard setup.

## Commands (run from the repo root)

```bash
pnpm install          # standard setup
pnpm -r build         # topological: morse-core, protocol, server, web
pnpm -r typecheck
pnpm test             # vitest projects: morse-core, protocol, server, web
pnpm exec vitest run --project morse-core   # one project
pnpm dev              # server on :8787 (tsx watch) and Vite on :5173 with proxy
```

## Constraints

- **Small dependency surface.** No router library, no PWA plugin, no QR
  library: `apps/web/src/lib/router.tsx`, the service worker plugin in
  `apps/web/vite.config.ts`, and `apps/web/src/lib/qr.ts` are written in-house.
  Add a dependency only when it removes real risk, and pin it exactly.
- **Bedrock without the SDK.** `apps/server/src/ai/BedrockProvider.ts` calls the
  Converse REST API with `fetch`, signed by `apps/server/src/ai/sigv4.ts` or a
  Bedrock API key (`AWS_BEARER_TOKEN_BEDROCK`). Every AI call goes through
  `ResilientProvider` (timeout, output validation, circuit breaker) and falls
  back to `FallbackProvider` built on morse-core. The AI path must never be the
  only path.
- **Packages are pure.** `packages/morse-core` has zero runtime dependencies
  and no DOM or Node APIs. `packages/protocol` depends only on zod.
- **Relative imports in Node packages use `.js` extensions** (NodeNext).
- **One container.** The server serves `apps/web/dist`, the REST API and `/ws`
  from one process. Rooms are in memory, so run exactly one instance.
- **No secrets in the repo.** Configuration is read and validated in
  `apps/server/src/config.ts`; `.env.example` documents every variable.
