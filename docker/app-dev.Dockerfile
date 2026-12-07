# The Next.js app under `next dev`, for `docker compose --profile emulators`.
#
# A development server on purpose: the app only talks to the Firebase emulators
# when NODE_ENV is not "production" (src/lib/config.ts), so the production image
# in ../Dockerfile can never be pointed at them by mistake.
FROM node:26.14.0-alpine
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
EXPOSE 3000
CMD ["npx", "next", "dev", "--hostname", "0.0.0.0", "--port", "3000"]
