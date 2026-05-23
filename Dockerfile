# Use the official Playwright image — includes Chromium and all system dependencies
FROM mcr.microsoft.com/playwright:v1.52.0-noble

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# Remove dev dependencies to slim the image
RUN npm prune --omit=dev

EXPOSE 3000

ENV NODE_ENV=production \
    PORT=3000 \
    SESSION_TIMEOUT_MINUTES=30 \
    DEFAULT_VIEWPORT_WIDTH=1280 \
    DEFAULT_VIEWPORT_HEIGHT=720

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

CMD ["node", "dist/index.js"]
