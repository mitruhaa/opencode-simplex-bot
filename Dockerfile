# Build stage
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Install only native build dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Copy package files first for better layer caching
COPY package.json package-lock.json ./

# Install ALL dependencies (including dev for build)
RUN npm ci

# Copy TypeScript config and source code
COPY tsconfig.json ./
COPY src/ ./src/

# Build the project
RUN npm run build

# Prune dev dependencies from the final image
RUN npm prune --omit=dev

# Download the SimpleX native libraries now, checked against the SHA-256 pins in the
# simplex-chat package, so the running container never fetches them (onion mode refuses to).
ENV XDG_CACHE_HOME=/opt/cache
RUN npx --no-install simplex-chat install


# Runtime stage
FROM node:22-bookworm-slim AS runtime

WORKDIR /app

# Install dumb-init and ca-certificates for proper signal handling and HTTPS
RUN apt-get update && apt-get install -y --no-install-recommends \
    dumb-init \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Set production environment
ENV NODE_ENV=production

# Set persistent home for the bot
ENV OPENCODE_SIMPLEX_HOME=/app/data

# Pre-installed SimpleX native libraries (see the build stage)
ENV XDG_CACHE_HOME=/opt/cache

# Create data directories with correct ownership for node user
RUN mkdir -p /app/data/logs /app/data/run && \
    chown -R node:node /app

# Copy built application and production dependencies from builder
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=root:root /opt/cache /opt/cache

# `opencode-simplex` on PATH, e.g. for `docker compose exec opencode-bot opencode-simplex pair`
RUN chmod +x /app/dist/cli.js && ln -s /app/dist/cli.js /usr/local/bin/opencode-simplex

# Run as non-root node user (uid 1000)
USER node

# Probe the loopback health endpoint (BOT_HEALTH_PORT, 3100 by default in a container)
HEALTHCHECK --interval=30s --timeout=10s --start-period=45s --retries=3 \
    CMD ["node", "dist/runtime/healthcheck.js"]

# Single dumb-init entrypoint
ENTRYPOINT ["dumb-init", "--"]
COPY docker/run-bot.sh /app/run-bot.sh
CMD ["sh", "/app/run-bot.sh"]