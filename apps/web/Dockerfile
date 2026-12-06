# syntax=docker/dockerfile:1
# Build context: repository root.  e.g. docker build -f apps/web/Dockerfile .
# Follows the Turborepo + Next.js (output: "standalone") Docker guides.

ARG NODE_VERSION=24-alpine

FROM node:${NODE_VERSION} AS base
RUN npm install -g pnpm@12.18.0 turbo@2.11.13
WORKDIR /app

FROM base AS pruner
COPY . .
RUN turbo prune web --docker

FROM base AS installer
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Dev target: source is bind-mounted by docker-compose.dev.yml
FROM installer AS dev
COPY --from=pruner /app/out/full/ .
ENV NODE_ENV=development
EXPOSE 3000
CMD ["turbo", "run", "dev", "--filter=web", "--", "--hostname", "0.0.0.0"]

FROM installer AS builder
COPY --from=pruner /app/out/full/ .
# NEXT_PUBLIC_* values are inlined into the browser bundle at build time
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_TELEMETRY_DISABLED=1
RUN turbo run build --filter=web

FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
USER nextjs
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
