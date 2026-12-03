# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
# La URL interna de la API se fija al compilar (reescrituras de Next)
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @erp/web... --filter @erp/shared
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @erp/shared build && pnpm --filter @erp/web build

FROM base AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
# DEF-007: punto de entrada que fija la IP real del cliente (Next escucha solo en 127.0.0.1)
COPY --from=build /app/apps/web/servidor-seguro.mjs ./apps/web/servidor-seguro.mjs
USER node
EXPOSE 3000
CMD ["node", "apps/web/servidor-seguro.mjs", "node", "apps/web/server.js"]
