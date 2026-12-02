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

## AWS (live): EC2 behind CloudFront

This is how the live app runs. `infra/cloudformation/knock-twice.yaml` creates one
small EC2 instance (Graviton `t4g.micro`, Amazon Linux 2023) that runs the production
server, and a CloudFront distribution in front of it. CloudFront gives the app a stable
`https://*.cloudfront.net` address, free TLS and WebSocket pass-through, so phones get the
secure context they need for the service worker, wake lock and speech.

```bash
aws login                      # or any way you sign in to AWS
scripts/deploy-aws.sh          # build, upload, create or update, then wait for /api/health
scripts/deploy-aws.sh          # run it again to ship a new release (rolls via SSM, no downtime beyond a restart)
scripts/deploy-aws.sh --destroy
```

The region comes from `AWS_REGION` (default `ap-southeast-2`; an organisation policy can
block other regions). The script prints the live URL at the end.

What it builds, and why:

| Piece | Why |
|-------|-----|
| One EC2 instance, no container | Rooms live in memory, so exactly one instance. The server is a single bundled file and needs only Node 22, which is pinned and checksum-verified at boot. |
| Elastic IP on a network interface | A stable origin address for CloudFront across instance recovery. |
| Security group open only to the CloudFront origin-facing prefix list | The app port cannot be reached directly from the internet. |
| IAM role with Session Manager and read access to one S3 object | No SSH, no port 22, no long-lived keys. |
| Private S3 bucket for the release tarball | Encrypted, public access blocked. |
| CloudFront, caching off except `/assets/*` and `/fonts/*` | WebSockets and the API must never be cached. The viewer's Host and Origin reach the server so its same-origin check passes. |
| CloudWatch alarm with the EC2 recover action | Moves the instance to healthy hardware if the host fails. |

Well-Architected notes:

- **Reliability.** One instance means a restart or host failure drops open rooms (clients
  reconnect and rejoin by resume token while the room still exists, but a new process starts
  empty). Recovery is automatic; there is no standby. That matches the in-memory room design.
- **Security.** TLS ends at CloudFront. The hop from CloudFront to the instance is plain
  HTTP, limited by the security group to CloudFront's own addresses. To encrypt that hop too,
  put an ALB with an ACM certificate in front (needs a domain) or use a CloudFront VPC origin.
- **Cost.** Roughly one `t4g.micro` instance plus its Elastic IP, a few GB of CloudFront
  traffic (the free tier covers 1 TB a month) and S3 pennies. Check current prices on the
  [EC2](https://aws.amazon.com/ec2/pricing/on-demand/) and
  [CloudFront](https://aws.amazon.com/cloudfront/pricing/) pages. `--destroy` removes everything.
- **Operations.** Read logs with `aws ssm start-session --target <instance id>`, then
  `journalctl -u knock-twice`. The first-boot log is `/var/log/knock-twice-bootstrap.log`.
- **AI.** `AI_PROVIDER=fallback` (deterministic, free). To use Bedrock, set the variables from
  `.env.example` in `/etc/knock-twice.env` and restart the service.

See [ADR 0001](adr/0001-aws-ec2-cloudfront.md) for the options considered.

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
docker run -d -p 8787:8787 -e NODE_ENV=production knock-twice
```

Behind your own reverse proxy (nginx, Caddy) that appends to
`X-Forwarded-For`, add `-e TRUST_PROXY=xff`, plus `TRUST_PROXY_HOPS` when more
than one proxy appends. Set `PUBLIC_URL=https://your.host` so link previews get
an absolute image URL.

### Client IPs and proxies

The rate limits and the per-IP socket cap are keyed by client IP, so the server
believes exactly one proxy header, chosen per platform:

| Platform | `TRUST_PROXY` | Header trusted |
|----------|---------------|----------------|
| Fly.io | `fly` | `Fly-Client-IP` (overwritten by Fly's edge) |
| Render, Railway, nginx | `xff` | `X-Forwarded-For`, the entry `TRUST_PROXY_HOPS` places from the right |
| Direct or plain Docker | `none` | none, the socket address |

Entries further left in `X-Forwarded-For` were written by the client and are
never used. If every request ends up keyed to one proxy address, raise
`TRUST_PROXY_HOPS` by one.

Put it behind HTTPS. Browsers need a secure context for speech recognition,
wake lock and the service worker.

## Option D: Vercel (static, no pairing)

`vercel.json` deploys `apps/web/dist` as a static site with the same security
headers and cache rules as the container, and sends client routes to
`index.html`. Run `vercel deploy --prod` from the repo root.

Serverless functions cannot keep WebSocket connections open, so this deploy
has no relay: the tour, tutorial, face to face mode, Ghost hunt, haunted
telegrams and settings all work (compression falls back to the on-device
engine), but pairing two phones does not. The pairing screen says so plainly
instead of waiting on a relay that is not there. For pairing, use the container.

To keep the Vercel site as the front door and run the relay elsewhere
(Render, Fly or any Docker host from the options above):

1. Deploy the container and note its origin, for example `https://knock-relay.onrender.com`.
2. On the relay, set `ALLOWED_ORIGINS` to the Vercel site's origin(s), comma separated.
3. In Vercel, set `VITE_RELAY_ORIGIN` to the relay origin and redeploy. The web app then opens
   its WebSocket and calls `/api` there, and the QR code still carries the site's own address.
4. In `vercel.json`, add the relay's `https://` and `wss://` origins to `connect-src` in the
   Content-Security-Policy. The policy is deliberately strict, so nothing is allowed by default.

Phones need HTTPS for the service worker, wake lock and speech, so test on the real
https address, not a LAN IP.

## Verify a deploy

1. `GET /api/health` returns 200.
2. `/tour` runs end to end. In a paired room, the Composer preview names the
   compression provider (`bedrock` or `fallback`).
3. Open `/pair` on a laptop, start a room as speaker, scan the QR with a phone,
   send "Are you okay?", feel it on the phone, tap a reply.
4. Optional: `BASE_URL=https://<your-host> node apps/web/e2e/smoke.mjs`.
