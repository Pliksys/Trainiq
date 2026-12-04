# Imagen única de Trainiq: API + MCP (/mcp) + web compilada, en el puerto 8080.
FROM node:22-alpine AS build
WORKDIR /src
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/client/package.json packages/client/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @trainiq/web build && pnpm --filter @trainiq/api build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    TRAINIQ_WEB_DIR=/app/web \
    TRAINIQ_MIGRATIONS_DIR=/app/drizzle
COPY --from=build /src/apps/api/dist ./
COPY --from=build /src/apps/web/dist ./web
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "server.mjs"]
