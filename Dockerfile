# syntax=docker/dockerfile:1.7
#
# Knock Twice: one container serves the web app, the REST API and the
# WebSocket relay. The server is bundled into a single file by esbuild, so
# the runtime image has no node_modules at all.

ARG NODE_IMAGE=node:22.18.0-alpine

# ---- build ---------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV CI=true
RUN corepack enable && corepack prepare pnpm@10.33.2 --activate

# Download dependencies from the lockfile alone, for better layer caching.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN pnpm fetch

COPY . .
RUN pnpm install --offline --frozen-lockfile \
 && pnpm -r build \
 && mkdir -p apps/web/dist

# ---- runtime -------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    WEB_DIST_DIR=/app/web \
    AI_PROVIDER=fallback
WORKDIR /app

COPY --from=build --chown=node:node /repo/apps/server/dist/ ./server/
COPY --from=build --chown=node:node /repo/apps/web/dist/ ./web/
COPY --from=build --chown=node:node /repo/LICENSE ./LICENSE

# Unprivileged user that ships with the official Node image.
USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--enable-source-maps", "server/index.js"]
