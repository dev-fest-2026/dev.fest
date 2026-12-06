# syntax=docker/dockerfile:1
# Build context: repository root.  e.g. docker build -f apps/api/Dockerfile .
# Follows the Turborepo Docker guide: prune the monorepo to just this app.

ARG NODE_VERSION=24-alpine

FROM node:${NODE_VERSION} AS base
RUN npm install -g pnpm@12.18.0 turbo@2.11.13
WORKDIR /app

# 1) Prune the workspace down to the api and its internal deps
FROM base AS pruner
COPY . .
RUN turbo prune api --docker

# 2) Install deps from the pruned lockfile (cached unless package.json/lockfile change)
FROM base AS installer
COPY --from=pruner /app/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Dev target: source is bind-mounted by docker-compose.dev.yml
FROM installer AS dev
COPY --from=pruner /app/out/full/ .
ENV NODE_ENV=development
EXPOSE 4000
# turbo builds @guidelens/shared first (dependsOn ^build)
CMD ["turbo", "run", "dev", "--filter=api"]

# Test target: runs migrations + unit + e2e tests against the test DB
FROM dev AS test
ENV NODE_ENV=test
CMD ["sh", "-c", "turbo run build --filter=api && pnpm --filter api db:migrate:prod && pnpm --filter api test && pnpm --filter api test:e2e"]

# 3) Build and keep only production deps
FROM installer AS builder
COPY --from=pruner /app/out/full/ .
RUN turbo run build --filter=api
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm --filter=api deploy --prod --legacy /prod/api \
 && cp -r apps/api/dist /prod/api/dist

# 4) Small runtime image
FROM node:${NODE_VERSION} AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S nodejs && adduser -S nestjs -G nodejs
COPY --from=builder --chown=nestjs:nodejs /prod/api .
USER nestjs
EXPOSE 4000
# DATABASE_MIGRATIONS_RUN=true applies pending migrations on boot
CMD ["node", "dist/main.js"]
