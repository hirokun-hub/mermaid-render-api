# Builder stage compiles TypeScript and installs dependencies
FROM node:24-trixie-slim AS builder
WORKDIR /app

ENV PUPPETEER_SKIP_DOWNLOAD=true

COPY package*.json ./
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
  && rm -rf /var/lib/apt/lists/*
RUN npm ci
COPY . .
RUN npm run build

# Runtime stage
FROM node:24-trixie-slim
WORKDIR /app

ENV PUPPETEER_SKIP_DOWNLOAD=true

# chromium-headless-shell keeps the "old headless" mode used so far.
# Libraries Chromium needs come in as its package dependencies.
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    chromium-headless-shell \
    chromium-sandbox \
    tini \
    fontconfig \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    fonts-liberation \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package*.json ./
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/puppeteer.config.json ./puppeteer.config.json

RUN npm ci --omit=dev

ENV NODE_ENV=production
ENV TZ=UTC
ENV NODE_OPTIONS="--disable-proto=delete"
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-headless-shell
ENV PUPPETEER_CONFIG_PATH=/app/puppeteer.config.json
ENV MERMAID_CONFIG_PATH=/app/mermaid.config.json
ENV HOME=/tmp
ENV XDG_CACHE_HOME=/home/node/.cache
ENV TMPDIR=/tmp/mermaid-render-api

RUN mkdir -p /tmp/mermaid-render-api \
    /home/node/.cache \
  && chown -R node:node /app /tmp/mermaid-render-api /home/node/.cache

EXPOSE 3000
USER node
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/server/server.js"]
