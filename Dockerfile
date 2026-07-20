# ===================================================
# Stage 1: Builder
# Install dependencies only (leverages Docker cache)
# ===================================================
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependency manifests first for better layer caching
COPY package.json package-lock.json ./

# Install production dependencies only
RUN npm ci --omit=dev

# ===================================================
# Stage 2: Runner
# Copy built artifacts into a clean, minimal image
# ===================================================
FROM node:20-alpine AS runner

# Set NODE_ENV to production
ENV NODE_ENV=production

WORKDIR /app

# Copy installed node_modules from builder stage
COPY --from=builder /app/node_modules ./node_modules

# Copy application source code
COPY index.js ./
COPY package.json ./

# Northflank will inject PORT via environment variable.
# The app already reads process.env.PORT with fallback to 3000.
EXPOSE 3000

# Run as non-root user for security
USER node

# Start the application
CMD ["node", "index.js"]
