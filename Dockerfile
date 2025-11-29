# Use the official Node.js 20 Alpine image as base
FROM node:20-alpine AS base

# Install dependencies only when needed
FROM base AS deps
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./
# Install dependencies (including dev dependencies for build)
# Use BuildKit cache mount for npm cache to speed up installs
RUN --mount=type=cache,target=/root/.npm \
    npm ci

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Accept all NEXT_PUBLIC_* environment variables as build arguments
# These are needed at build time because Next.js replaces NEXT_PUBLIC_* variables
# in client-side code during the build process
ARG NEXT_PUBLIC_ENV
ARG NEXT_PUBLIC_PROJECT_ID
ARG NEXT_PUBLIC_LOCATION
ARG NEXT_PUBLIC_APP_NAME
ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_GA4_MEASUREMENT_ID
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID

# Expose them to the build process
ENV NEXT_PUBLIC_ENV=$NEXT_PUBLIC_ENV
ENV NEXT_PUBLIC_PROJECT_ID=$NEXT_PUBLIC_PROJECT_ID
ENV NEXT_PUBLIC_LOCATION=$NEXT_PUBLIC_LOCATION
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME
ENV NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_GA4_MEASUREMENT_ID=$NEXT_PUBLIC_GA4_MEASUREMENT_ID
ENV NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY
ENV NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ENV NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID
ENV NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ENV NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ENV NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID

# Debug: Print key environment variables for troubleshooting build issues
# This helps verify that build args are being passed correctly
RUN echo "🔍 Build Debug Info:" && \
    echo "  NEXT_PUBLIC_ENV=${NEXT_PUBLIC_ENV}" && \
    echo "  NEXT_PUBLIC_PROJECT_ID=${NEXT_PUBLIC_PROJECT_ID}" && \
    echo "  NEXT_PUBLIC_FIREBASE_PROJECT_ID=${NEXT_PUBLIC_FIREBASE_PROJECT_ID}" && \
    echo "  NEXT_PUBLIC_FIREBASE_API_KEY=${NEXT_PUBLIC_FIREBASE_API_KEY:0:20}..." || true

# Validate environment variables before building
# This will fail fast if any required NEXT_PUBLIC_* variables are missing
RUN node scripts/validate-env-vars.js

# Create a hash of environment variables to use as cache key
# This ensures the Next.js cache is invalidated when any env var changes
ARG CACHE_BUST_KEY
# Force rebuild timestamp: 2025-11-29-v2
RUN echo "Cache key: ${NEXT_PUBLIC_PROJECT_ID}-${NEXT_PUBLIC_ENV}-${NEXT_PUBLIC_FIREBASE_PROJECT_ID}-$(date +%s)" > /tmp/env-cache-key.txt

# Build the application
# NOTE: Temporarily disabled cache mount to force clean rebuild
# The previous cache contained bundles compiled without environment variables
# After this build succeeds, cache can be re-enabled with:
# RUN --mount=type=cache,target=/app/.next/cache,id=nextjs-${NEXT_PUBLIC_PROJECT_ID}-${NEXT_PUBLIC_ENV} npm run build
RUN npm run build

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV production
# Uncomment the following line in case you want to disable telemetry during runtime.
# ENV NEXT_TELEMETRY_DISABLED 1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy the built application
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Copy @google-cloud/tasks separately to ensure all JSON config files are included
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@google-cloud/tasks ./node_modules/@google-cloud/tasks

USER nextjs

EXPOSE 3000

ENV PORT 3000
# set hostname to localhost
ENV HOSTNAME "0.0.0.0"

# server.js is created by next build from the standalone output
# https://nextjs.org/docs/pages/api-reference/next-config-js/output
CMD ["node", "server.js"]