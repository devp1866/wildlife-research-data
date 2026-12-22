# Multi-stage non-root Dockerfile for apps/api (API Gateway)
# Build from repository root: docker build -f apps/api/Dockerfile .
FROM node:26-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=@wildlife/api --include-workspace-root=false

COPY apps/api/tsconfig.json ./apps/api/
COPY apps/api/src ./apps/api/src
RUN npm run build --workspace=@wildlife/api

FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache ffmpeg

# Install only production deps for @wildlife/api using the root workspace lockfile
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --workspace=@wildlife/api --omit=dev --include-workspace-root=false && npm cache clean --force

COPY --from=builder /app/apps/api/dist ./apps/api/dist

# Non-root user
RUN chown -R node:node /app
USER node

WORKDIR /app/apps/api
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/health || exit 1

CMD ["node", "dist/server.js"]
