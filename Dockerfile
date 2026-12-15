# ==========================================
# Amro Nazzal Executive Portfolio - Dockerfile
# Optimized for Oracle Cloud ARM64 & x86_64
# Target Port: 3300
# ==========================================

# Stage 1: Build Application
FROM node:20-alpine AS builder

WORKDIR /app

# Copy package descriptors & install dependencies with peer resolution flag
COPY package*.json ./
# Use the lock file when it exists (reproducible builds); otherwise resolve fresh
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi

# Copy full application code
COPY . .

# Build Vite static assets
RUN npm run build

# Stage 2: Production Execution Image
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3300

# Install tsx globally for lightweight TypeScript execution,
# and su-exec to drop root privileges at start-up (see docker-entrypoint.sh)
RUN npm install -g tsx && apk add --no-cache su-exec

# Copy package descriptors & install production dependencies
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --legacy-peer-deps; else npm install --omit=dev --legacy-peer-deps; fi

# Copy build artifacts and necessary source directories
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/src ./src
COPY --from=builder /app/public ./public

# Create directory for persistent user uploads and database
RUN mkdir -p /app/src/assets/images /app/data

# Runs as root only long enough to fix volume ownership, then as the unprivileged "node" user
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh
ENTRYPOINT ["docker-entrypoint.sh"]

# Expose Port 3300
EXPOSE 3300

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3300/ || exit 1

# Start Server
CMD ["tsx", "server.ts"]
