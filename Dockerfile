# Pinned to a patch release so a Node upgrade is a reviewed change. Node 26 is the
# Active LTS line (since 2026-10-28); 26.14.0 (2026-11-30) keeps the fixes of the
# 26.13.1 security release (HTTP/2 and TLS CVEs) and of 26.12.1 (Brotli,
# CVE-2026-111497). Bump it on each Node security release.
FROM node:26.14.0-alpine AS base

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

ARG NEXT_PUBLIC_ENV
ARG NEXT_PUBLIC_PROJECT_ID
ARG NEXT_PUBLIC_LOCATION
ARG NEXT_PUBLIC_APP_NAME
ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_SKIP_PAYMENT_STEP
ARG NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID
ARG NEXT_PUBLIC_GOOGLE_PICKER_API_KEY
# Firebase web config (src/lib/config.ts). Empty keeps Antwork's own for its projects.
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID
# Server-side build settings: read by next.config.mjs while building, not inlined.
ARG API_V1_BROWSER_ORIGIN

# Expose them to the build process
ENV NEXT_PUBLIC_ENV=$NEXT_PUBLIC_ENV
ENV NEXT_PUBLIC_PROJECT_ID=$NEXT_PUBLIC_PROJECT_ID
ENV NEXT_PUBLIC_LOCATION=$NEXT_PUBLIC_LOCATION
ENV NEXT_PUBLIC_APP_NAME=$NEXT_PUBLIC_APP_NAME
ENV NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY
ENV NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST
ENV NEXT_PUBLIC_SKIP_PAYMENT_STEP=$NEXT_PUBLIC_SKIP_PAYMENT_STEP
ENV NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_ONE_TAP_CLIENT_ID
ENV NEXT_PUBLIC_GOOGLE_PICKER_API_KEY=$NEXT_PUBLIC_GOOGLE_PICKER_API_KEY
ENV NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY
ENV NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ENV NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ENV NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ENV NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID

# PostHog source map upload. Not NEXT_PUBLIC_ — these are build-time only and the
# API key is a real secret, so it arrives as a BuildKit secret rather than an ARG:
# an ARG is readable forever in `docker history`.
ARG POSTHOG_CLI_PROJECT_ID
ARG POSTHOG_CLI_HOST
ARG COMMIT_SHA
ENV POSTHOG_CLI_PROJECT_ID=$POSTHOG_CLI_PROJECT_ID
ENV POSTHOG_CLI_HOST=$POSTHOG_CLI_HOST
# next.config.mjs stamps this as the release version. Without it the plugin falls
# back to the current git commit, and there is no .git in the build context.
ENV COMMIT_SHA=$COMMIT_SHA
# The same value, but reachable from browser code. Next inlines `NEXT_PUBLIC_*`
# at build time, so this has to exist before `npm run build` below — the plain
# COMMIT_SHA above never reaches the client bundle, which is why browser
# `$exception`s carried no `$release` at all. Derived rather than passed as a
# second build-arg so the two can never disagree.
ENV NEXT_PUBLIC_COMMIT_SHA=$COMMIT_SHA

# The secret is mounted only for this layer, so the key never lands in the image.
# When it is absent — local builds, and any environment without the secret —
# next.config.mjs skips the plugin entirely and this is an ordinary build.
RUN --mount=type=secret,id=posthog_cli_api_key \
    if [ -f /run/secrets/posthog_cli_api_key ]; then \
      export POSTHOG_CLI_API_KEY="$(cat /run/secrets/posthog_cli_api_key)"; \
    fi; \
    npm run build

# Production image, copy all the files and run next
FROM base AS runner
WORKDIR /app

ENV NODE_ENV production
# Uncomment the following line in case you want to disable telemetry during runtime.
# ENV NEXT_TELEMETRY_DISABLED 1

# Re-declared here on purpose. An ARG/ENV dies with the stage that declared it,
# so the builder's copy above does not survive into the running server, and
# `process.env.COMMIT_SHA` was undefined at runtime — meaning no server-side
# `$exception` carried the commit that produced it, while browser exceptions
# did (the source-map release is stamped at build time). Both halves now agree.
ARG COMMIT_SHA
ENV COMMIT_SHA=$COMMIT_SHA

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

# Webhook-only mode's entry point (docker/webhook-only-server.cjs): a deployment
# started with `node webhook-only-server.cjs` and WEBHOOK_ONLY=1 serves only the
# Stripe webhook. The default command below does not use it.
COPY --from=builder --chown=nextjs:nodejs /app/docker/webhook-only-server.cjs ./webhook-only-server.cjs

# Copy @google-cloud/tasks separately to ensure all JSON config files are included
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@google-cloud/tasks ./node_modules/@google-cloud/tasks

USER nextjs

EXPOSE 3000

ENV PORT 3000

ENV HOSTNAME "0.0.0.0"

CMD ["node", "server.js"]