# syntax=docker/dockerfile:1

FROM node:24-alpine AS base

# Install pnpm
RUN corepack enable && corepack prepare pnpm@10.16.0 --activate

# Dependencies stage
FROM base AS deps
WORKDIR /app

COPY package.json pnpm-lock.yaml* ./
RUN pnpm install --frozen-lockfile

# Builder stage
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Set build-time environment variables
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_APP_VERSION=dev
ARG NEXT_PUBLIC_SHOP_URL=https://shop.openeos.de
ARG SENTRY_ORG
ARG SENTRY_PROJECT

ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION
ENV NEXT_PUBLIC_SHOP_URL=$NEXT_PUBLIC_SHOP_URL
ENV SENTRY_ORG=$SENTRY_ORG
ENV SENTRY_PROJECT=$SENTRY_PROJECT

# The Sentry auth token (source map upload) comes in as a BuildKit secret
# and exists only while this command runs: it never ends up in an image
# layer, the build cache or the image history. Optional; without it the
# build runs without upload.
#   docker build --secret id=SENTRY_AUTH_TOKEN,env=SENTRY_AUTH_TOKEN .
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN \
    if [ -s /run/secrets/SENTRY_AUTH_TOKEN ]; then \
      SENTRY_AUTH_TOKEN="$(cat /run/secrets/SENTRY_AUTH_TOKEN)"; export SENTRY_AUTH_TOKEN; \
    fi \
 && pnpm build

# Production stage: plain node image without the pnpm/corepack cache of
# the build stages
FROM node:24-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# Security updates of the base image; npm, npx, corepack and yarn are not
# needed at runtime (the server runs with plain node).
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v* /root/.npm /root/.cache

# Create non-root user
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy built application
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# License texts travel with the image (AGPL-3.0-or-later)
COPY --from=builder --chown=nextjs:nodejs /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md ./

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# /api/health antwortet, sobald der Server laeuft (ohne API, ohne Rendern).
# 127.0.0.1 statt localhost: localhost zeigt im Container zuerst auf ::1,
# der Server lauscht aber nur auf IPv4.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -q -T 3 -O /dev/null http://127.0.0.1:3000/api/health || exit 1

# SIGTERM (docker stop): Next.js nimmt keine neuen Verbindungen mehr an,
# laesst laufende Anfragen zu Ende laufen und beendet sich dann
# (next/dist/server/lib/start-server.js). Keine eigene Signalbehandlung noetig.
STOPSIGNAL SIGTERM
CMD ["node", "server.js"]
