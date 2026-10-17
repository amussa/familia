# ---- build ----
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci
COPY . .
RUN npm run build

# ---- typst (paginação do livro da família em PDF) ----
FROM alpine:3.20 AS typst
ARG TYPST_VERSION=0.15.1
RUN apk add --no-cache curl xz \
 && A="$(uname -m)" \
 && curl -fsSL "https://github.com/typst/typst/releases/download/v${TYPST_VERSION}/typst-${A}-unknown-linux-musl.tar.xz" | tar -xJ -C /tmp \
 && mv "/tmp/typst-${A}-unknown-linux-musl/typst" /usr/local/bin/typst

# ---- runtime ----
FROM node:22-bookworm-slim
WORKDIR /app
# binário estático (musl): corre tal e qual na imagem Debian
COPY --from=typst /usr/local/bin/typst /usr/local/bin/typst
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev -w @familia/api && npm cache clean --force
COPY --from=build /src/apps/api/dist apps/api/dist
COPY --from=build /src/apps/api/drizzle apps/api/drizzle
COPY --from=build /src/apps/web/dist web

WORKDIR /app/apps/api
ENV PORT=3000 \
    WEB_DIR=/app/web \
    UPLOAD_DIR=/data/uploads \
    MIGRATE_ON_START=true \
    MIGRATIONS_DIR=/app/apps/api/drizzle
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
