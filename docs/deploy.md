# Deploying Knock Twice

One container serves everything: the built web app, `/api/*` and the `/ws`
WebSocket relay. Rooms are kept in memory, so run a single instance. Docker
was not available on the author's machine, so the image build itself has not
been run locally; the runtime layout (server bundle plus web build with no
`node_modules`) was tested by copying `apps/server/dist` to a clean folder.

## What the Dockerfile does

1. Build stage on `node:22.18.0-alpine` with pnpm 10.33.2 through corepack.
2. `pnpm fetch` from the lockfile, then `pnpm install --offline --frozen-lockfile`.
3. `pnpm -r build`: morse-core, protocol, server (esbuild single file), web.
4. Runtime stage copies only `apps/server/dist`, `apps/web/dist` and `LICENSE`,
   runs as the `node` user, exposes 8787, and health checks `/api/health`.

## Option A: Render (free plan)

1. Push the repository to GitHub as `RamSuryaCH/knock-twice` (public).
2. In Render: New, Blueprint, connect the repository. Render reads `render.yaml`
   and creates one Docker web service named `knock-twice`.
3. Wait for the first deploy, then open `https://<service>.onrender.com/api/health`.
   Expect `{"data":{"status":"ok",...,"ai":"fallback"}}`.
4. Optional Bedrock: in the service Environment tab set `AI_PROVIDER=bedrock`
   and `AWS_BEARER_TOKEN_BEDROCK` (a Bedrock API key with access to
   `amazon.nova-micro-v1:0` in `us-east-1`). Redeploy. Health shows `"ai":"bedrock"`.

The free plan sleeps when idle; the first request after a sleep is slow.

## Option B: Fly.io (Mumbai)

```bash
fly auth login
fly launch --copy-config --no-deploy   # keep app name or choose a free one
fly deploy
fly scale count 1                      # rooms are in memory
fly secrets set AI_PROVIDER=bedrock AWS_BEARER_TOKEN_BEDROCK=[your-key]   # optional
```

`fly.toml` keeps one machine running (`min_machines_running = 1`), forces HTTPS,
and checks `/api/health` every 30 seconds.

## Option C: any Docker host

```bash
docker build -t knock-twice .
docker run -d -p 8787:8787 -e NODE_ENV=production -e TRUST_PROXY=true knock-twice
```

Put it behind HTTPS. Browsers need a secure context for speech recognition,
wake lock and the service worker.

## Why not Vercel

Serverless functions cannot keep WebSocket connections open, and pairing needs
them. A static-only Vercel deploy of `apps/web/dist` would still run the tour,
tutorial and face to face mode, but pairing would fail. Use the container.

## Verify a deploy

1. `GET /api/health` returns 200.
2. `/tour` runs end to end. In a paired room, the Composer preview names the
   compression provider (`bedrock` or `fallback`).
3. Open `/pair` on a laptop, start a room as speaker, scan the QR with a phone,
   send "Are you okay?", feel it on the phone, tap a reply.
4. Optional: `BASE_URL=https://<your-host> node apps/web/e2e/smoke.mjs`.
